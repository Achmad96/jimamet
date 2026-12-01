"""
YOLO food detection, human false-positive suppression, and video sampling.
Nutrition lookup / AI fallback lives in detection_nutrition.py.
"""

import base64
from concurrent.futures import ThreadPoolExecutor
import io
import logging
import math
import os
import threading
import time
from typing import Any, Dict, Tuple

import numpy as np
from PIL import Image, ImageOps

# Cap decoded image size at 16 MP (~48 MB RGB) to prevent decompression-bomb OOM
Image.MAX_IMAGE_PIXELS = 16_000_000
MAX_IMAGE_BASE64_CHARS = 14_000_000

# Restrict bundled FFmpeg inside OpenCV strictly to local files (never http/https/tcp/rtp/concat)
os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "protocol_whitelist;file")

from api.services import detection_nutrition

logger = logging.getLogger(__name__)

# shortcut: cap synchronous video analysis at 60 sampled frames; move to Celery/RQ queue when video volume grows
MAX_SYNC_VIDEO_FRAMES = 60
MAX_AI_NUTRITION_LABELS_PER_FRAME = 4
MAX_VIDEO_BYTES = 25 * 1024 * 1024
MAX_VIDEO_PIXELS = 8_294_400  # 3840x2160 (4K UHD)
MIN_VIDEO_FPS = 1.0
MAX_VIDEO_FPS = 120.0
MAX_VIDEO_DECODE_FRAMES = 3600
MAX_VIDEO_WALL_CLOCK_SEC = 45.0
ALLOWED_VIDEO_EXTENSIONS = frozenset({".mp4", ".mov", ".webm"})
_ISO_BMFF_ATOMS = (b"ftyp", b"moov", b"mdat", b"wide", b"free", b"skip")


def _validate_video_header(ext: str, header: bytes) -> None:
    """Verify container magic bytes match the allowlisted video extension before handing to OpenCV/FFmpeg."""
    if ext in (".mp4", ".mov"):
        if len(header) < 8 or header[4:8] not in _ISO_BMFF_ATOMS:
            raise ValueError("Header file video MP4/MOV tidak valid.")
        return
    if ext == ".webm":
        if len(header) < 4 or not header.startswith(b"\x1a\x45\xdf\xa3"):
            raise ValueError("Header file video WebM tidak valid.")
        return
    raise ValueError("Format video tidak didukung. Gunakan .mp4, .webm, atau .mov.")


class DetectionService:
    BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    MODEL_PATH = os.path.join(BASE_DIR, "ml_models", "JIMAMET_MODEL.pt")
    model = None
    person_model = None
    _fast_nutrition_cache: Dict[str, Tuple[float, dict]] = {}
    _fast_cache_lock = threading.Lock()
    _MAX_FAST_CACHE_ENTRIES = 512
    _FAST_CACHE_TTL_SEC = 60.0
    _model_lock = threading.Lock()
    _person_model_lock = threading.Lock()
    _food_infer_lock = threading.Lock()
    _person_infer_lock = threading.Lock()
    _torch_configured = False

    @classmethod
    def _configure_torch_threads(cls) -> None:
        """Cap PyTorch CPU threads once so YOLO inference does not starve web/WS workers on small VPS."""
        if cls._torch_configured:
            return
        try:
            import torch

            threads = max(1, int(os.getenv("TORCH_NUM_THREADS", "2")))
            torch.set_num_threads(threads)
        except Exception:
            pass
        cls._torch_configured = True

    @classmethod
    def get_model(cls):
        if cls.model is None:
            with cls._model_lock:
                if cls.model is None:
                    cls._configure_torch_threads()
                    candidates = [
                        os.path.join(cls.BASE_DIR, "ml_models", "JIMAMET_MODEL.onnx"),
                        cls.MODEL_PATH,
                        os.path.join(cls.BASE_DIR, "ml_models", "best.pt"),
                    ]
                    active_path = next((p for p in candidates if os.path.exists(p)), None)
                    if not active_path:
                        logger.error("Model file not found in candidates: %s", candidates)
                        return None
                    try:
                        from ultralytics import YOLO

                        cls.model = YOLO(active_path)
                        logger.info("YOLO food model loaded successfully from %s", active_path)
                    except ImportError:
                        logger.error("ultralytics library is not installed.")
                        return None
                    except Exception as exception:
                        logger.error("Error loading YOLO model: %s", exception)
                        return None
        return cls.model

    @classmethod
    def get_person_model(cls):
        """Load lightweight YOLO model to suppress human/face false positives."""
        if cls.person_model is None:
            with cls._person_model_lock:
                if cls.person_model is None:
                    candidates = [
                        os.path.join(cls.BASE_DIR, "ml_models", "yolov8n.onnx"),
                        os.path.join(cls.BASE_DIR, "ml_models", "yolov8n.pt"),
                        os.path.join(cls.BASE_DIR, "yolov8n.pt"),
                        os.path.join(os.path.dirname(cls.BASE_DIR), "yolov8n.pt"),
                        "yolov8n.pt",
                    ]
                    active_path = next((p for p in candidates if os.path.exists(p)), "yolov8n.pt")
                    try:
                        from ultralytics import YOLO

                        cls.person_model = YOLO(active_path)
                        logger.info("YOLO person detection model loaded from %s", active_path)
                    except Exception as exception:
                        logger.error("Error loading YOLO person model: %s", exception)
                        return None
        return cls.person_model

    @staticmethod
    def _is_human_false_positive(food_box: list, person_boxes: list) -> bool:
        """Check whether a candidate food box overlaps a detected person or face."""
        if not person_boxes:
            return False

        fx1, fy1, fx2, fy2 = food_box
        f_area = max(1.0, (fx2 - fx1) * (fy2 - fy1))

        for px1, py1, px2, py2 in person_boxes:
            p_area = max(1.0, (px2 - px1) * (py2 - py1))
            ix1 = max(fx1, px1)
            iy1 = max(fy1, py1)
            ix2 = min(fx2, px2)
            iy2 = min(fy2, py2)
            inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
            union = f_area + p_area - inter
            iou = inter / union if union > 0 else 0

            if iou > 0.30:
                return True
            if (inter / f_area > 0.65) and (f_area / p_area > 0.15):
                return True

            hx1, hy1, hx2, hy2 = px1, py1, px2, py1 + 0.45 * (py2 - py1)
            h_inter = max(0.0, min(fx2, hx2) - max(fx1, hx1)) * max(0.0, min(fy2, hy2) - max(fy1, hy1))
            if h_inter / f_area > 0.40:
                return True

        return False

    @classmethod
    def clear_fast_cache(cls) -> None:
        with cls._fast_cache_lock:
            cls._fast_nutrition_cache.clear()

    @classmethod
    def _set_fast_cache(cls, food_name: str, result: dict) -> None:
        with cls._fast_cache_lock:
            if len(cls._fast_nutrition_cache) >= cls._MAX_FAST_CACHE_ENTRIES:
                cls._fast_nutrition_cache.clear()
            cls._fast_nutrition_cache[food_name] = (time.monotonic(), result)

    @classmethod
    def get_fast_nutrition(cls, food_name: str) -> dict:
        """Sub-millisecond cached catalog + TF-IDF CSV nutrition lookup (60s TTL for multi-worker freshness)."""
        now = time.monotonic()
        with cls._fast_cache_lock:
            cached_entry = cls._fast_nutrition_cache.get(food_name)
            if cached_entry is not None:
                cached_ts, cached_val = cached_entry
                if (now - cached_ts) < cls._FAST_CACHE_TTL_SEC:
                    return dict(cached_val)
                cls._fast_nutrition_cache.pop(food_name, None)

        try:
            from api.services.food_catalog_service import FoodCatalogService

            validated = FoodCatalogService.find_approved_match(food_name)
            if validated:
                serving = float(validated.get("serving_grams") or 100)
                scale = serving / 100.0
                result = {
                    "calories": round(validated["calories_100g"] * scale, 1),
                    "protein": round(validated["protein_100g"] * scale, 1),
                    "carbs": round(validated["carbs_100g"] * scale, 1),
                    "fat": round(validated["fat_100g"] * scale, 1),
                    "fiber": round(validated["fiber_100g"] * scale, 1),
                    "sugar": round(validated["sugar_100g"] * scale, 1),
                    "serving_size": round(serving),
                    "serving_unit": "g",
                    "source": "nutritionist",
                    "matched_food_name": validated["food_name"],
                }
                cls._set_fast_cache(food_name, result)
                return dict(result)
        except Exception as e:
            logger.warning("Fast validated catalog lookup skipped for '%s': %s", food_name, e)

        try:
            from api.services.nutrition_retrieval_service import NutritionRetrievalService

            match = NutritionRetrievalService.retrieve(food_name, threshold=0.35)
            if match:
                matched_name = match.get("food_name", food_name.replace("_", " "))
                result = {
                    "calories": round(match.get("energy_100g", 0.0), 1),
                    "protein": round(match.get("protein_100g", 0.0), 1),
                    "carbs": round(match.get("carbs_100g", 0.0), 1),
                    "fat": round(match.get("fat_100g", 0.0), 1),
                    "fiber": round(match.get("fiber_100g", 0.0), 1) if "fiber_100g" in match else 0.0,
                    "sugar": round(match.get("sugar_100g", 0.0), 1) if "sugar_100g" in match else 0.0,
                    "serving_size": 100,
                    "serving_unit": "g",
                    "source": "csv",
                    "matched_food_name": matched_name,
                }
                cls._set_fast_cache(food_name, result)
                return dict(result)
        except Exception as e:
            logger.error("Error during fast nutrition lookup for '%s': %s", food_name, e)

        clean_name = food_name.replace("_", " ")
        result = {
            "calories": 0.0,
            "protein": 0.0,
            "carbs": 0.0,
            "fat": 0.0,
            "fiber": 0.0,
            "sugar": 0.0,
            "serving_size": 100,
            "serving_unit": "g",
            "source": "unmatched",
            "matched_food_name": clean_name,
        }
        cls._set_fast_cache(food_name, result)
        return dict(result)

    @classmethod
    def load_image(cls, image_input: Any, max_pixels: int | None = None) -> Tuple[Image.Image, int, int]:
        """Accept PIL Image, numpy array (cv2), bytes, base64 data string, or file-like object."""
        import cv2

        pixel_limit = max_pixels if max_pixels is not None else Image.MAX_IMAGE_PIXELS

        def _check_pixels(w: int, h: int) -> None:
            if pixel_limit and (w * h) > pixel_limit:
                raise ValueError(f"Resolusi gambar terlalu besar (maksimal {pixel_limit:,} piksel).")

        if isinstance(image_input, Image.Image):
            _check_pixels(image_input.width, image_input.height)
            img = image_input.convert("RGB")
            return img, img.width, img.height

        if isinstance(image_input, np.ndarray):
            h, w = image_input.shape[:2]
            _check_pixels(w, h)
            if len(image_input.shape) == 2:
                img = Image.fromarray(image_input).convert("RGB")
            elif image_input.shape[2] == 4:
                img = Image.fromarray(cv2.cvtColor(image_input, cv2.COLOR_BGRA2RGB))
            else:
                img = Image.fromarray(cv2.cvtColor(image_input, cv2.COLOR_BGR2RGB))
            return img, img.width, img.height

        if isinstance(image_input, (bytes, bytearray)):
            try:
                raw_img = Image.open(io.BytesIO(image_input))
                _check_pixels(raw_img.width, raw_img.height)
                img = ImageOps.exif_transpose(raw_img).convert("RGB")
            except Image.DecompressionBombError as exc:
                raise ValueError("Resolusi gambar terlalu besar (maksimal 16 megapiksel).") from exc
            except ValueError:
                raise
            except Exception as exc:
                raise ValueError("Format gambar tidak valid atau rusak.") from exc
            return img, img.width, img.height

        if isinstance(image_input, str):
            if len(image_input) > MAX_IMAGE_BASE64_CHARS:
                raise ValueError("Ukuran gambar terlalu besar (maksimal 10MB).")
            if image_input.startswith("data:image"):
                if "," not in image_input:
                    raise ValueError("Format data URL gambar tidak valid.")
                _, base64_str = image_input.split(",", 1)
                try:
                    img_bytes = base64.b64decode(base64_str.strip(), validate=True)
                except Exception as exc:
                    raise ValueError("Input gambar base64 tidak valid.") from exc
                return cls.load_image(img_bytes, max_pixels=max_pixels)
            try:
                img_bytes = base64.b64decode(image_input, validate=True)
            except Exception as exc:
                raise ValueError("Input gambar string harus berupa base64 yang valid.") from exc
            return cls.load_image(img_bytes, max_pixels=max_pixels)

        try:
            raw_img = Image.open(image_input)
            _check_pixels(raw_img.width, raw_img.height)
            img = ImageOps.exif_transpose(raw_img).convert("RGB")
        except Image.DecompressionBombError as exc:
            raise ValueError("Resolusi gambar terlalu besar (maksimal 16 megapiksel).") from exc
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError("Format gambar tidak valid atau rusak.") from exc
        return img, img.width, img.height

    @classmethod
    def detect_frame(
        cls,
        image_input: Any,
        imgsz: int = 384,
        conf_threshold: float = 0.35,
        iou_threshold: float = 0.45,
        fast_mode: bool = True,
        max_pixels: int | None = None,
    ) -> dict:
        """Thread-safe frame detection with human false-positive suppression."""
        model = cls.get_model()
        if not model:
            raise RuntimeError("Model deteksi makanan belum siap atau file model tidak ditemukan.")

        img, width, height = cls.load_image(image_input, max_pixels=max_pixels)

        t0 = time.perf_counter()
        with cls._food_infer_lock:
            results = model(img, imgsz=imgsz, conf=conf_threshold, iou=iou_threshold, verbose=False)

        raw_candidates = []
        for result in results:
            for box in result.boxes:
                confidence = float(box.conf[0].item())
                if confidence >= conf_threshold:
                    class_id = int(box.cls[0].item())
                    raw_candidates.append(
                        {
                            "class_id": class_id,
                            "raw_label": result.names[class_id],
                            "confidence": confidence,
                            "xyxy": box.xyxy[0].tolist(),
                        }
                    )

        person_detected = False
        person_boxes = []
        if raw_candidates:
            p_model = cls.get_person_model()
            if p_model:
                try:
                    with cls._person_infer_lock:
                        p_results = p_model(img, imgsz=256, conf=0.25, classes=[0], verbose=False)
                    for pr in p_results:
                        for pb in pr.boxes:
                            person_boxes.append(pb.xyxy[0].tolist())
                    if person_boxes:
                        person_detected = True
                except Exception as pe:
                    logger.warning("Person detection filter error: %s", pe)

        valid_candidates = [
            cand for cand in raw_candidates
            if not cls._is_human_false_positive(cand["xyxy"], person_boxes)
        ]

        # Deduplicate labels ranked by highest confidence and cap AI lookups per frame
        nutrition_by_label: Dict[str, dict] = {}
        best_conf_by_label: Dict[str, float] = {}
        for cand in valid_candidates:
            lbl = cand["raw_label"]
            if cand["confidence"] > best_conf_by_label.get(lbl, -1.0):
                best_conf_by_label[lbl] = cand["confidence"]
        unique_labels = sorted(best_conf_by_label.keys(), key=lambda l: best_conf_by_label[l], reverse=True)

        if fast_mode:
            for label in unique_labels:
                nutrition_by_label[label] = cls.get_fast_nutrition(label)
        else:
            ai_labels = unique_labels[:MAX_AI_NUTRITION_LABELS_PER_FRAME]
            overflow_labels = unique_labels[MAX_AI_NUTRITION_LABELS_PER_FRAME:]
            if len(ai_labels) <= 1:
                for label in ai_labels:
                    nutrition_by_label[label] = detection_nutrition.get_nutrition_data(label, pil_image=img)
            else:
                with ThreadPoolExecutor(max_workers=min(4, len(ai_labels))) as pool:
                    futures = {pool.submit(detection_nutrition.get_nutrition_data, lbl, img): lbl for lbl in ai_labels}
                    for fut, lbl in futures.items():
                        nutrition_by_label[lbl] = fut.result()
            for label in overflow_labels:
                nutrition_by_label[label] = cls.get_fast_nutrition(label)

        detected_foods = []
        for cand in valid_candidates:
            x1, y1, x2, y2 = cand["xyxy"]
            yolo_label = cand["raw_label"]
            nutrition = nutrition_by_label[yolo_label]
            food_name = nutrition.get("matched_food_name") or nutrition.get("ai_food_name") or yolo_label.replace("_", " ")

            detected_foods.append(
                {
                    "class_id": cand["class_id"],
                    "raw_label": yolo_label,
                    "food_name": food_name,
                    "confidence": round(cand["confidence"] * 100, 1),
                    "bbox": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                    "bbox_normalized": [
                        round(max(0.0, min(1.0, x1 / width)), 4),
                        round(max(0.0, min(1.0, y1 / height)), 4),
                        round(max(0.0, min(1.0, x2 / width)), 4),
                        round(max(0.0, min(1.0, y2 / height)), 4),
                    ],
                    "nutrition": nutrition,
                }
            )

        inference_ms = round((time.perf_counter() - t0) * 1000, 1)
        return {
            "status": "success",
            "detections": detected_foods,
            "count": len(detected_foods),
            "inference_ms": inference_ms,
            "person_detected": person_detected,
            "width": width,
            "height": height,
        }

    @classmethod
    def process_video(
        cls,
        video_source: Any,
        sample_fps: float = 2.0,
        conf_threshold: float = 0.35,
        imgsz: int = 384,
        max_duration_sec: float = 60.0,
        max_wall_clock_sec: float = MAX_VIDEO_WALL_CLOCK_SEC,
    ) -> dict:
        """Process a validated video file with strict container, pixel, frame, and wall-clock bounds."""
        import tempfile
        import cv2

        os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "protocol_whitelist;file")
        started_at = time.monotonic()
        temp_path = None
        cap = None

        try:
            if hasattr(video_source, "read"):
                raw_name = os.path.basename(str(getattr(video_source, "name", "") or ""))
                suffix = os.path.splitext(raw_name)[1].lower()
                if suffix not in ALLOWED_VIDEO_EXTENSIONS:
                    raise ValueError("Format video tidak didukung. Gunakan .mp4, .webm, atau .mov.")

                chunks_iter = video_source.chunks() if hasattr(video_source, "chunks") else [video_source.read()]
                header = bytearray()
                header_validated = False
                total_bytes = 0
                with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                    temp_path = tmp.name
                    for chunk in chunks_iter:
                        if not chunk:
                            continue
                        total_bytes += len(chunk)
                        if total_bytes > MAX_VIDEO_BYTES:
                            raise ValueError("Ukuran video maksimal 25MB.")
                        if len(header) < 32:
                            header.extend(chunk[: 32 - len(header)])
                        if not header_validated and len(header) >= 8:
                            _validate_video_header(suffix, bytes(header))
                            header_validated = True
                        tmp.write(chunk)
                if not header_validated:
                    _validate_video_header(suffix, bytes(header))
                video_path = temp_path
            else:
                video_path = str(video_source)
                suffix = os.path.splitext(os.path.basename(video_path))[1].lower()
                if suffix not in ALLOWED_VIDEO_EXTENSIONS:
                    raise ValueError("Format video tidak didukung. Gunakan .mp4, .webm, atau .mov.")
                with open(video_path, "rb") as fh:
                    _validate_video_header(suffix, fh.read(32))

            cap = cv2.VideoCapture(video_path)
            if not cap.isOpened():
                raise ValueError("Gagal membuka file video. Format mungkin tidak didukung.")

            def _safe_nonneg_int(val: Any) -> int:
                try:
                    num = float(val or 0)
                except (TypeError, ValueError):
                    return 0
                return max(0, int(num)) if math.isfinite(num) else 0

            raw_fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
            fps = (
                max(MIN_VIDEO_FPS, min(MAX_VIDEO_FPS, raw_fps))
                if math.isfinite(raw_fps) and raw_fps > 0
                else 25.0
            )
            total_frames = _safe_nonneg_int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            width = _safe_nonneg_int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
            height = _safe_nonneg_int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
            if width > 0 and height > 0 and (width * height) > MAX_VIDEO_PIXELS:
                raise ValueError("Resolusi video terlalu besar (maksimal 4K / 8.3 megapiksel).")

            duration_sec = total_frames / fps if total_frames > 0 and fps > 0 else 0.0
            if duration_sec > max_duration_sec:
                raise ValueError(f"Durasi video terlalu panjang (maksimal {int(max_duration_sec)} detik).")

            sample_step = max(1, int(round(fps / max(0.5, sample_fps))))
            max_sampled_frames = min(int(max_duration_sec * sample_fps), MAX_SYNC_VIDEO_FRAMES)
            max_decoded_frames = min(int(math.ceil(max_duration_sec * fps)) + 1, MAX_VIDEO_DECODE_FRAMES)

            unique_foods: Dict[str, dict] = {}
            frame_idx = 0
            sampled_count = 0

            while (
                cap.isOpened()
                and sampled_count < max_sampled_frames
                and frame_idx < max_decoded_frames
                and (time.monotonic() - started_at) < max_wall_clock_sec
            ):
                ret, frame = cap.read()
                if not ret:
                    break

                if frame_idx % sample_step == 0:
                    timestamp_sec = round(frame_idx / fps, 2)
                    frame_res = cls.detect_frame(
                        frame,
                        imgsz=imgsz,
                        conf_threshold=conf_threshold,
                        fast_mode=True,
                        max_pixels=MAX_VIDEO_PIXELS,
                    )
                    detections = frame_res.get("detections", [])
                    for det in detections:
                        key = det["food_name"]
                        if key not in unique_foods:
                            unique_foods[key] = {
                                "food_name": key,
                                "raw_label": det["raw_label"],
                                "max_confidence": det["confidence"],
                                "first_seen": timestamp_sec,
                                "last_seen": timestamp_sec,
                                "appearances": 1,
                                "nutrition": det["nutrition"],
                            }
                        else:
                            unique_foods[key]["appearances"] += 1
                            unique_foods[key]["last_seen"] = timestamp_sec
                            if det["confidence"] > unique_foods[key]["max_confidence"]:
                                unique_foods[key]["max_confidence"] = det["confidence"]

                    sampled_count += 1
                frame_idx += 1

            summary_list = list(unique_foods.values())
            return {
                "status": "success",
                "video_info": {
                    "fps": round(fps, 1),
                    "total_frames": total_frames,
                    "duration_sec": round(duration_sec, 2),
                    "sampled_frames": sampled_count,
                    "width": width,
                    "height": height,
                },
                "summary": summary_list,
                "total_nutrition": {
                    "calories": round(sum(item["nutrition"].get("calories", 0) for item in summary_list), 1),
                    "protein": round(sum(item["nutrition"].get("protein", 0) for item in summary_list), 1),
                    "carbs": round(sum(item["nutrition"].get("carbs", 0) for item in summary_list), 1),
                    "fat": round(sum(item["nutrition"].get("fat", 0) for item in summary_list), 1),
                },
            }
        finally:
            # Release OpenCV handle before unlinking so Windows does not fail with PermissionError
            if cap is not None:
                cap.release()
            if temp_path and os.path.exists(temp_path):
                try:
                    os.remove(temp_path)
                except OSError as e:
                    logger.warning("Failed to remove temp video %s: %s", temp_path, e)
