"""
Business logic for food analysis and dashboard.
Dashboard summary is cached for 60 seconds per user+date.
"""

import base64
import io
import logging
import math
import re
import uuid
from datetime import date, datetime, timedelta, timezone

from PIL import Image, ImageOps

# Cap decoded image size at 16 MP (~48 MB RGB) to prevent decompression-bomb OOM
Image.MAX_IMAGE_PIXELS = 16_000_000
_MAX_IMAGE_DATA_URI_CHARS = 14_000_000

from api.models import FoodRecordModel, ImageModel
from api.services.profile_service import ProfileService
from api.supabase_client import supabase
from api import cache as app_cache

logger = logging.getLogger(__name__)
WIB = timezone(timedelta(hours=7))

_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$")
_DATA_URI_RE = re.compile(r"^data:image/(jpeg|jpg|png|webp);base64,(.+)$", re.IGNORECASE | re.DOTALL)
_FOOD_IMAGES_BUCKET = "food-images"
_MAX_INLINE_DATA_URI_BYTES = 150 * 1024  # 150 KB hard cap if Storage bucket isn't configured yet
_SAFE_STORAGE_SEGMENT_RE = re.compile(r"\A[A-Za-z0-9][A-Za-z0-9._-]{0,127}\Z")


def _validate_nutrition_number(val, field_name: str, max_val: float) -> float:
    """Ensure nutrition metric is a finite non-negative number within sane bounds."""
    if isinstance(val, bool):
        raise ValueError(f"Nilai '{field_name}' harus berupa angka.")
    try:
        num = float(val)
    except (TypeError, ValueError):
        raise ValueError(f"Nilai '{field_name}' harus berupa angka.")
    if not math.isfinite(num) or num < 0 or num > max_val:
        raise ValueError(f"Nilai '{field_name}' harus di antara 0 dan {int(max_val)}.")
    return round(num, 2)


def _validate_iso_date_param(value: str, param_name: str) -> str:
    """Validate ISO-8601 date/datetime query parameter to prevent PostgREST filter injection."""
    clean = (value or "").strip()
    if not _ISO_DATE_RE.match(clean):
        raise ValueError(f"Parameter '{param_name}' harus berformat ISO-8601 (YYYY-MM-DD).")
    try:
        datetime.fromisoformat(clean.replace("Z", "+00:00"))
    except ValueError:
        raise ValueError(f"Tanggal '{param_name}' tidak valid.")
    return clean


def _to_wib_utc_bound(iso_value: str, is_end: bool) -> tuple[str, str]:
    """Convert YYYY-MM-DD date filters to exact WIB day boundaries in UTC; pass full timestamps through."""
    if len(iso_value) == 10:
        d = date.fromisoformat(iso_value)
        wib_dt = datetime(d.year, d.month, d.day, tzinfo=WIB)
        if is_end:
            wib_dt += timedelta(days=1)
        utc_str = wib_dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
        return ("lt" if is_end else "gte"), utc_str
    return ("lte" if is_end else "gte"), iso_value


def _storage_public_prefix() -> str:
    base = (supabase.base_url or "").rstrip("/")
    return f"{base}/storage/v1/object/public/{_FOOD_IMAGES_BUCKET}/" if base else ""


def _extract_owned_storage_object_path(user_id, raw_url: str) -> str | None:
    """Return validated '{user_id}/{filename}' object path iff raw_url belongs strictly to user_id."""
    uid = str(user_id or "").strip()
    prefix = _storage_public_prefix()
    if not uid or not prefix or not isinstance(raw_url, str) or len(raw_url) > 2048:
        return None
    if not _SAFE_STORAGE_SEGMENT_RE.fullmatch(uid) or not raw_url.startswith(prefix):
        return None
    rel = raw_url[len(prefix):]
    if not rel or any(ch in rel for ch in ("?", "#", "\\", "%")):
        return None
    parts = rel.split("/")
    if len(parts) != 2 or parts[0] != uid or not _SAFE_STORAGE_SEGMENT_RE.fullmatch(parts[1]):
        return None
    return rel


def _store_food_image(user_id, image_url: str) -> str | None:
    """
    Persist a food photo cleanly:
    - If http(s) URL: allow only URLs inside the caller's own '{user_id}/' namespace in food-images.
    - If base64 data URI: compress to <=800px JPEG, upload to Supabase Storage,
      and fall back to compact inline data URI only when <=150 KB.
    """
    if not isinstance(image_url, str) or not image_url.strip():
        return None
    raw = image_url.strip()

    if raw.lower().startswith(("http://", "https://")):
        if _extract_owned_storage_object_path(user_id, raw):
            return raw
        raise ValueError("URL gambar eksternal atau lintas akun tidak diizinkan.")

    match = _DATA_URI_RE.match(raw)
    if not match:
        logger.warning("Ignoring unsupported image_url format for user_id=%s", user_id)
        return None
    if len(raw) > _MAX_IMAGE_DATA_URI_CHARS:
        raise ValueError("Ukuran gambar terlalu besar (maksimal 10MB).")

    try:
        decoded = base64.b64decode(match.group(2), validate=True)
        img = Image.open(io.BytesIO(decoded))
        img = ImageOps.exif_transpose(img).convert("RGB")
        img.thumbnail((800, 800))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=75, optimize=True)
        jpeg_bytes = buf.getvalue()
    except Image.DecompressionBombError as exc:
        raise ValueError("Resolusi gambar terlalu besar (maksimal 16 megapiksel).") from exc
    except Exception as e:
        logger.warning("Failed to compress food image: %s", e)
        return None

    object_path = f"{user_id}/{uuid.uuid4().hex}.jpg"
    public_url = supabase.upload_storage(_FOOD_IMAGES_BUCKET, object_path, jpeg_bytes, "image/jpeg")
    if public_url:
        return public_url

    # shortcut: inline compressed JPEG fallback if 'food-images' Supabase Storage bucket isn't created yet
    fallback_uri = "data:image/jpeg;base64," + base64.b64encode(jpeg_bytes).decode("ascii")
    if len(fallback_uri) <= _MAX_INLINE_DATA_URI_BYTES:
        return fallback_uri

    logger.warning(
        "Food image exceeded %d bytes without Supabase Storage bucket '%s'; skipping DB storage.",
        _MAX_INLINE_DATA_URI_BYTES,
        _FOOD_IMAGES_BUCKET,
    )
    return None


class AnalysisService:
    """Food analysis and dashboard business logic with caching."""

    @classmethod
    def list_food_records(
        cls,
        user_id,
        date_from: str = None,
        date_to: str = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list:
        """List paginated food records for a user with validated ISO date filters."""
        is_default_query = not date_from and not date_to and limit == 100 and offset == 0
        if is_default_query:
            cache_key = app_cache.key_food_records(user_id)
            cached = app_cache.get(cache_key)
            if cached is not None:
                return cached

        safe_from = _validate_iso_date_param(date_from, "date_from") if date_from else None
        safe_to = _validate_iso_date_param(date_to, "date_to") if date_to else None

        extra_params = {}
        if safe_from and safe_to:
            from_op, from_val = _to_wib_utc_bound(safe_from, is_end=False)
            to_op, to_val = _to_wib_utc_bound(safe_to, is_end=True)
            extra_params["and"] = f"(recorded_at.{from_op}.{from_val},recorded_at.{to_op}.{to_val})"
        elif safe_from:
            from_op, from_val = _to_wib_utc_bound(safe_from, is_end=False)
            extra_params["recorded_at"] = f"{from_op}.{from_val}"
        elif safe_to:
            to_op, to_val = _to_wib_utc_bound(safe_to, is_end=True)
            extra_params["recorded_at"] = f"{to_op}.{to_val}"

        result = FoodRecordModel.find_by_user(
            user_id,
            extra_params=extra_params,
            limit=limit,
            offset=offset,
        )

        if is_default_query:
            app_cache.set(app_cache.key_food_records(user_id), result, app_cache.TTL_FOOD_RECORDS)

        return result

    @classmethod
    def create_food_record(cls, user_id, data: dict) -> dict:
        """
        Create a new food consumption record.
        Compresses and uploads base64 photos to Supabase Storage before linking.
        Invalidates dashboard and food record caches.
        """
        if not isinstance(data, dict):
            raise ValueError("Payload JSON tidak valid.")
        raw_food_name = data.get("food_name")
        if raw_food_name is not None and not isinstance(raw_food_name, str):
            raise ValueError("food_name harus berupa teks.")
        food_name = (raw_food_name or "").strip()[:200]
        raw_calories = data.get("calories")
        if not food_name:
            raise ValueError("food_name is required.")
        if raw_calories is None:
            raise ValueError("calories is required.")

        calories = _validate_nutrition_number(raw_calories, "calories", 20000.0)
        protein = _validate_nutrition_number(data.get("protein") if data.get("protein") is not None else 0, "protein", 5000.0)
        fat = _validate_nutrition_number(data.get("fat") if data.get("fat") is not None else 0, "fat", 5000.0)
        carbs = _validate_nutrition_number(data.get("carbs") if data.get("carbs") is not None else 0, "carbs", 5000.0)
        fiber = _validate_nutrition_number(data.get("fiber") if data.get("fiber") is not None else 0, "fiber", 5000.0)
        sugar = _validate_nutrition_number(data.get("sugar") if data.get("sugar") is not None else 0, "sugar", 5000.0)

        stored_path = None
        image_url = data.get("image_url")
        if image_url:
            stored_path = _store_food_image(user_id, image_url)

        raw_recorded_at = data.get("recorded_at") if data.get("recorded_at") not in (None, "") else data.get("consumed_at")
        if raw_recorded_at not in (None, ""):
            if not isinstance(raw_recorded_at, str):
                raise ValueError("Parameter 'recorded_at' harus berformat ISO-8601 (YYYY-MM-DD).")
            recorded_at = _validate_iso_date_param(raw_recorded_at, "recorded_at")
        else:
            recorded_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        record = {
            "user_id": user_id,
            "food_name": food_name,
            "calories": calories,
            "protein": protein,
            "fat": fat,
            "carbs": carbs,
            "fiber": fiber,
            "sugar": sugar,
            "recorded_at": recorded_at,
        }

        # Keep image + food_record inserts atomic (Storage upload already finished outside the DB transaction)
        with supabase.transaction():
            image_id = None
            if stored_path:
                try:
                    with supabase.transaction():
                        image_record = ImageModel.create(
                            {
                                "user_id": user_id,
                                "file_path": stored_path,
                            }
                        )
                        image_id = image_record.get("id")
                except Exception as e:
                    logger.error("Failed to save image record: %s", e)

            if image_id:
                record["image_id"] = image_id

            try:
                with supabase.transaction():
                    result = FoodRecordModel.create(record)
            except RuntimeError as e:
                # Backward compatibility if live DB has not run harden_and_index.sql (fiber column) yet
                if "fiber" in str(e).lower():
                    logger.warning("food_records.fiber column missing on live DB; retrying without fiber.")
                    record.pop("fiber", None)
                    result = FoodRecordModel.create(record)
                else:
                    raise

        # Invalidate caches for today and the recorded meal's WIB date
        app_cache.delete(app_cache.key_food_records(user_id))
        today = datetime.now(WIB).strftime("%Y-%m-%d")
        app_cache.delete(app_cache.key_dashboard(user_id, today))
        meal_date = cls._get_local_date_str(recorded_at)
        if meal_date and meal_date != today:
            app_cache.delete(app_cache.key_dashboard(user_id, meal_date))

        return result

    @classmethod
    def update_food_record(cls, user_id, record_id, data: dict) -> dict:
        """
        Update an existing food consumption record owned by user_id.
        Validates editable fields and invalidates food record & dashboard caches.
        """
        if not isinstance(data, dict):
            raise ValueError("Payload JSON tidak valid.")

        existing = FoodRecordModel.find_by_id_and_user(record_id, user_id)
        if not existing:
            raise LookupError("Record not found.")

        updates: dict = {}

        if "food_name" in data:
            raw_food_name = data.get("food_name")
            if raw_food_name is not None and not isinstance(raw_food_name, str):
                raise ValueError("food_name harus berupa teks.")
            food_name = (raw_food_name or "").strip()[:200]
            if not food_name:
                raise ValueError("Nama makanan tidak boleh kosong.")
            updates["food_name"] = food_name

        numeric_fields = (
            ("calories", 20000.0),
            ("protein", 5000.0),
            ("fat", 5000.0),
            ("carbs", 5000.0),
            ("fiber", 5000.0),
            ("sugar", 5000.0),
        )
        for field_name, max_val in numeric_fields:
            if field_name in data and data.get(field_name) is not None:
                updates[field_name] = _validate_nutrition_number(
                    data.get(field_name), field_name, max_val
                )

        raw_recorded_at = (
            data.get("recorded_at")
            if "recorded_at" in data
            else data.get("consumed_at")
            if "consumed_at" in data
            else None
        )
        if raw_recorded_at not in (None, ""):
            if not isinstance(raw_recorded_at, str):
                raise ValueError("Parameter 'recorded_at' harus berformat ISO-8601 (YYYY-MM-DD).")
            updates["recorded_at"] = _validate_iso_date_param(raw_recorded_at, "recorded_at")

        if not updates:
            raise ValueError("Tidak ada data yang diubah.")

        try:
            with supabase.transaction():
                result = FoodRecordModel.update(record_id, user_id, updates)
        except RuntimeError as e:
            if "fiber" in str(e).lower() and "fiber" in updates:
                logger.warning("food_records.fiber column missing on live DB; retrying update without fiber.")
                updates.pop("fiber", None)
                if not updates:
                    raise ValueError("Tidak ada data yang diubah.")
                result = FoodRecordModel.update(record_id, user_id, updates)
            else:
                raise

        if not result:
            raise LookupError("Record not found.")

        app_cache.delete(app_cache.key_food_records(user_id))
        today = datetime.now(WIB).strftime("%Y-%m-%d")
        app_cache.delete(app_cache.key_dashboard(user_id, today))
        for ts in (existing.get("recorded_at", ""), result.get("recorded_at", "")):
            meal_date = cls._get_local_date_str(ts)
            if meal_date and meal_date != today:
                app_cache.delete(app_cache.key_dashboard(user_id, meal_date))

        return result

    @classmethod
    def delete_food_record(cls, user_id, record_id) -> bool:
        """Delete a food record and clean up its linked image row if present."""
        existing = FoodRecordModel.find_by_id_and_user(record_id, user_id)
        if not existing:
            raise ValueError("Record not found.")

        image_id = existing.get("image_id")
        img_row = None
        with supabase.transaction():
            result = FoodRecordModel.delete(record_id, user_id)
            if image_id:
                try:
                    with supabase.transaction():
                        img_row = ImageModel.find_by_id_and_user(image_id, user_id)
                except Exception as e:
                    logger.warning("Failed to inspect image %s for user %s: %s", image_id, user_id, e)
                try:
                    with supabase.transaction():
                        ImageModel.delete(image_id, user_id)
                except Exception as e:
                    logger.warning("Failed to delete orphan image %s for user %s: %s", image_id, user_id, e)

        if image_id:
            try:
                file_path = (img_row or {}).get("file_path") or ""
                owned_object_path = _extract_owned_storage_object_path(user_id, file_path)
                if owned_object_path and not ImageModel.has_path_for_user(user_id, file_path):
                    supabase.delete_storage(_FOOD_IMAGES_BUCKET, owned_object_path)
            except Exception as e:
                logger.warning("Failed to delete orphan storage object %s for user %s: %s", image_id, user_id, e)

        app_cache.delete(app_cache.key_food_records(user_id))
        today = datetime.now(WIB).strftime("%Y-%m-%d")
        app_cache.delete(app_cache.key_dashboard(user_id, today))
        meal_date = cls._get_local_date_str(existing.get("recorded_at", ""))
        if meal_date and meal_date != today:
            app_cache.delete(app_cache.key_dashboard(user_id, meal_date))

        return result

    @classmethod
    def get_dashboard_summary(cls, user_id, target_date: str) -> dict:
        """
        Calculate daily nutrition summary and 7-day trend in WIB (UTC+7).
        Cached for 60 seconds per user+date. Does not join heavy image rows.
        """
        try:
            d = date.fromisoformat(target_date)
        except ValueError:
            raise ValueError("Parameter 'date' harus berformat YYYY-MM-DD.")

        cache_key = app_cache.key_dashboard(user_id, target_date)
        cached = app_cache.get(cache_key)
        if cached is not None:
            return cached

        # Exact 7-day WIB window converted to UTC so 00:00-06:59 WIB meals are never dropped
        start_wib = datetime(d.year, d.month, d.day, tzinfo=WIB) - timedelta(days=6)
        end_wib = datetime(d.year, d.month, d.day, tzinfo=WIB) + timedelta(days=1)
        start_utc = start_wib.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
        end_utc = end_wib.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")

        food_rows = FoodRecordModel.find_by_user(
            user_id,
            order="recorded_at.desc",
            extra_params={"and": f"(recorded_at.gte.{start_utc},recorded_at.lt.{end_utc})"},
            limit=200,
            include_images=False,
        )

        today_rows = [r for r in food_rows if cls._get_local_date_str(r.get("recorded_at", "")) == target_date]

        weekly_cals = {(d - timedelta(days=i)).isoformat(): 0.0 for i in range(7)}
        for r in food_rows:
            date_str = cls._get_local_date_str(r.get("recorded_at", ""))
            if date_str in weekly_cals:
                weekly_cals[date_str] += float(r.get("calories") or 0)

        weekly_data = []
        for i in range(6, -1, -1):
            dt = (d - timedelta(days=i)).isoformat()
            weekly_data.append({"date": dt, "calories": round(weekly_cals[dt], 1)})

        total_cal = round(sum(float(r.get("calories", 0) or 0) for r in today_rows), 1)
        total_protein = round(sum(float(r.get("protein", 0) or 0) for r in today_rows), 1)
        total_fat = round(sum(float(r.get("fat", 0) or 0) for r in today_rows), 1)
        total_carbs = round(sum(float(r.get("carbs", 0) or 0) for r in today_rows), 1)
        total_fiber = round(sum(float(r.get("fiber", 0) or 0) for r in today_rows), 1)

        user_profile = ProfileService.get_profile_by_id(user_id)
        target_calories = int(user_profile.get("daily_calorie_target") or 2000) if user_profile else 2000

        # Balanced macro targets proportional to daily calorie target (20% P / 50% C / 30% F, 14g fiber/1000kcal)
        target_protein = round((target_calories * 0.20) / 4)
        target_carbs = round((target_calories * 0.50) / 4)
        target_fat = round((target_calories * 0.30) / 9)
        target_fiber = max(20, min(45, round((target_calories / 1000) * 14)))

        result = {
            "date": target_date,
            "total_meals": len(today_rows),
            "total_calories": total_cal,
            "target_calories": target_calories,
            "target_protein": target_protein,
            "target_carbs": target_carbs,
            "target_fat": target_fat,
            "target_fiber": target_fiber,
            "total_protein": total_protein,
            "total_carbs": total_carbs,
            "total_fat": total_fat,
            "total_fiber": total_fiber,
            "meals": today_rows,
            "weekly_data": weekly_data,
        }

        app_cache.set(cache_key, result, app_cache.TTL_DASHBOARD)
        return result

    @staticmethod
    def _get_local_date_str(iso_str: str) -> str:
        """Convert any ISO-8601 timestamp (UTC, offset, or naive) to WIB (UTC+7) YYYY-MM-DD."""
        if not iso_str:
            return ""
        try:
            dt = datetime.fromisoformat(iso_str.strip().replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(WIB).strftime("%Y-%m-%d")
        except Exception:
            return iso_str[:10]
