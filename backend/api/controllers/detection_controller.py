"""Detection controller: image, real-time frame, and video food detection."""

import logging
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from api.services.detection_service import DetectionService
from api.throttles import (
    DetectFoodRateThrottle,
    DetectFrameRateThrottle,
    DetectVideoRateThrottle,
)

logger = logging.getLogger(__name__)

MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_VIDEO_BYTES = 25 * 1024 * 1024  # 25 MB
_DETECT_ERROR = {"status": "error", "message": "Terjadi kesalahan saat memproses deteksi."}


def _clamp_int(val, lo: int, hi: int, default: int) -> int:
    try:
        return max(lo, min(hi, int(val)))
    except (TypeError, ValueError):
        return default


def _clamp_float(val, lo: float, hi: float, default: float) -> float:
    try:
        return max(lo, min(hi, float(val)))
    except (TypeError, ValueError):
        return default


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([DetectFoodRateThrottle])
def detect_food_api(request):
    """Unggah gambar dan deteksi makanan menggunakan YOLOv8."""
    image_input = None
    fast_mode = request.query_params.get("fast", "1").lower() in ("1", "true", "yes")

    if "image" in request.FILES:
        upload = request.FILES["image"]
        if upload.size > MAX_IMAGE_BYTES:
            return Response(
                {"status": "error", "message": "Ukuran gambar maksimal 10MB"},
                status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            )
        image_input = upload
    else:
        body = request.data if isinstance(request.data, dict) else {}
        image_input = body.get("image") or body.get("frame")
        if isinstance(image_input, str) and len(image_input) > int(MAX_IMAGE_BYTES * 1.4):
            return Response(
                {"status": "error", "message": "Ukuran gambar maksimal 10MB"},
                status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            )
        if "fast" in body:
            fast_mode = bool(body.get("fast"))

    if not image_input:
        return Response(
            {"status": "error", "message": "Tidak ada gambar yang diunggah"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        predictions = DetectionService.detect_food(image_input, fast_mode=fast_mode)
        return Response(
            {
                "status": "success",
                "message": "Deteksi berhasil",
                "data": predictions,
            },
            status=status.HTTP_200_OK,
        )
    except ValueError as e:
        return Response({"status": "error", "message": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("Detection API error")
        return Response(_DETECT_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([DetectFrameRateThrottle])
def detect_frame_api(request):
    """Endpoint ultra low-latency untuk frame tunggal dari video atau kamera streaming."""
    try:
        image_input = None
        if "image" in request.FILES or "frame" in request.FILES:
            upload = request.FILES.get("image") or request.FILES.get("frame")
            if upload.size > MAX_IMAGE_BYTES:
                return Response(
                    {"status": "error", "message": "Ukuran frame maksimal 10MB"},
                    status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                )
            image_input = upload
            conf_threshold = _clamp_float(request.data.get("conf", 0.35), 0.05, 0.95, 0.35)
            imgsz = _clamp_int(request.data.get("imgsz", 384), 160, 640, 384)
            fast_mode = str(request.data.get("fast", "true")).lower() in ("1", "true", "yes")
        else:
            body = request.data if isinstance(request.data, dict) else {}
            image_input = body.get("frame") or body.get("image")
            if isinstance(image_input, str) and len(image_input) > int(MAX_IMAGE_BYTES * 1.4):
                return Response(
                    {"status": "error", "message": "Payload frame terlalu besar"},
                    status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                )
            conf_threshold = _clamp_float(body.get("conf", 0.35), 0.05, 0.95, 0.35)
            imgsz = _clamp_int(body.get("imgsz", 384), 160, 640, 384)
            fast_mode = bool(body.get("fast", True))

        if not image_input:
            return Response(
                {"status": "error", "message": "Frame gambar tidak ditemukan"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        result = DetectionService.detect_frame(
            image_input,
            imgsz=imgsz,
            conf_threshold=conf_threshold,
            fast_mode=fast_mode,
        )
        return Response(result, status=status.HTTP_200_OK)
    except ValueError as e:
        return Response({"status": "error", "message": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("detect_frame_api error")
        return Response(_DETECT_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([DetectVideoRateThrottle])
def detect_video_api(request):
    """Unggah file video (.mp4, .webm, .mov) untuk analisis deteksi makanan berbasis sampling."""
    if "video" not in request.FILES:
        return Response(
            {"status": "error", "message": "Tidak ada file video yang diunggah"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    video_file = request.FILES["video"]
    if video_file.size > MAX_VIDEO_BYTES:
        return Response(
            {"status": "error", "message": "Ukuran video maksimal 25MB"},
            status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        )

    try:
        sample_fps = _clamp_float(request.data.get("sample_fps", 2.0), 0.5, 3.0, 2.0)
        conf_threshold = _clamp_float(request.data.get("conf", 0.35), 0.05, 0.95, 0.35)
        imgsz = _clamp_int(request.data.get("imgsz", 384), 160, 640, 384)

        result = DetectionService.process_video(
            video_file,
            sample_fps=sample_fps,
            conf_threshold=conf_threshold,
            imgsz=imgsz,
            max_duration_sec=60.0,
        )
        return Response(result, status=status.HTTP_200_OK)
    except ValueError as e:
        return Response({"status": "error", "message": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("detect_video_api error")
        return Response(_DETECT_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
