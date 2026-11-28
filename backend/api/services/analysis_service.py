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

from api.models import FoodRecordModel, UserModel, ImageModel
from api.supabase_client import supabase
from api import cache as app_cache

logger = logging.getLogger(__name__)
WIB = timezone(timedelta(hours=7))

_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$")
_DATA_URI_RE = re.compile(r"^data:image/(jpeg|jpg|png|webp);base64,(.+)$", re.IGNORECASE | re.DOTALL)
_FOOD_IMAGES_BUCKET = "food-images"
_MAX_INLINE_DATA_URI_BYTES = 150 * 1024  # 150 KB hard cap if Storage bucket isn't configured yet


def _first_present(data: dict, *keys, default=None):
    """Return the first key whose value is not None (preserves 0 / 0.0)."""
    for k in keys:
        if k in data and data[k] is not None:
            return data[k]
    return default


def _validate_nutrition_number(val, field_name: str, max_val: float) -> float:
    """Ensure nutrition metric is a finite non-negative number within sane bounds."""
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


def _store_food_image(user_id, image_url: str) -> str | None:
    """
    Persist a food photo cleanly:
    - If http(s) URL: keep URL directly (bounded to 2048 chars).
    - If base64 data URI: compress to <=800px JPEG, upload to Supabase Storage,
      and fall back to compact inline data URI only when <=150 KB.
    """
    if not isinstance(image_url, str) or not image_url.strip():
        return None
    raw = image_url.strip()

    if raw.startswith(("http://", "https://")):
        return raw[:2048]

    match = _DATA_URI_RE.match(raw)
    if not match:
        logger.warning("Ignoring unsupported image_url format for user_id=%s", user_id)
        return None

    try:
        decoded = base64.b64decode(match.group(2), validate=True)
        img = Image.open(io.BytesIO(decoded))
        img = ImageOps.exif_transpose(img).convert("RGB")
        img.thumbnail((800, 800))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=75, optimize=True)
        jpeg_bytes = buf.getvalue()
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
            extra_params["and"] = f"(recorded_at.gte.{safe_from},recorded_at.lte.{safe_to})"
        elif safe_from:
            extra_params["recorded_at"] = f"gte.{safe_from}"
        elif safe_to:
            extra_params["recorded_at"] = f"lte.{safe_to}"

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
        food_name = (data.get("food_name") or data.get("nama_makanan") or "").strip()[:200]
        raw_calories = _first_present(data, "calories", "kalori")
        if not food_name:
            raise ValueError("food_name / nama_makanan is required.")
        if raw_calories is None:
            raise ValueError("calories / kalori is required.")

        calories = _validate_nutrition_number(raw_calories, "calories", 20000.0)
        protein = _validate_nutrition_number(_first_present(data, "protein", default=0), "protein", 5000.0)
        fat = _validate_nutrition_number(_first_present(data, "fat", "lemak", default=0), "fat", 5000.0)
        carbs = _validate_nutrition_number(_first_present(data, "carbs", "karbohidrat", default=0), "carbs", 5000.0)
        fiber = _validate_nutrition_number(_first_present(data, "fiber", "serat", default=0), "fiber", 5000.0)
        sugar = _validate_nutrition_number(_first_present(data, "sugar", "gula", default=0), "sugar", 5000.0)

        image_id = None
        image_url = data.get("image_url")
        if image_url:
            stored_path = _store_food_image(user_id, image_url)
            if stored_path:
                try:
                    image_record = ImageModel.create({
                        "user_id": user_id,
                        "file_path": stored_path,
                    })
                    image_id = image_record.get("id")
                except Exception as e:
                    logger.error("Failed to save image record: %s", e)

        recorded_at = (
            data.get("recorded_at")
            or data.get("consumed_at")
            or data.get("tanggal")
            or datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        )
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

        if image_id:
            record["image_id"] = image_id

        try:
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
    def get_food_record(cls, user_id, record_id) -> dict:
        """Get a single food record. Raises ValueError if not found."""
        row = FoodRecordModel.find_by_id_and_user(record_id, user_id)
        if not row:
            raise ValueError("Record not found.")
        return row

    @classmethod
    def delete_food_record(cls, user_id, record_id) -> bool:
        """Delete a food record. Invalidates caches."""
        existing = FoodRecordModel.find_by_id_and_user(record_id, user_id)
        result = FoodRecordModel.delete(record_id, user_id)

        app_cache.delete(app_cache.key_food_records(user_id))
        today = datetime.now(WIB).strftime("%Y-%m-%d")
        app_cache.delete(app_cache.key_dashboard(user_id, today))
        if existing:
            meal_date = cls._get_local_date_str(existing.get("recorded_at", ""))
            if meal_date and meal_date != today:
                app_cache.delete(app_cache.key_dashboard(user_id, meal_date))

        return result

    @classmethod
    def get_dashboard_summary(cls, user_id, target_date: str) -> dict:
        """
        Calculate daily nutrition summary and 7-day trend.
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

        seven_days_ago = (d - timedelta(days=6)).isoformat()

        food_rows = FoodRecordModel.find_by_user(
            user_id,
            order="recorded_at.desc",
            extra_params={"recorded_at": f"gte.{seven_days_ago}T00:00:00"},
            limit=200,
            include_images=False,
        )

        today_rows = [r for r in food_rows if cls._get_local_date_str(r.get("recorded_at", "")) == target_date]

        weekly_cals = {(d - timedelta(days=i)).isoformat(): 0 for i in range(7)}
        for r in food_rows:
            date_str = cls._get_local_date_str(r.get("recorded_at", ""))
            if date_str in weekly_cals:
                weekly_cals[date_str] += float(r.get("calories") or 0)

        weekly_data = []
        for i in range(6, -1, -1):
            dt = (d - timedelta(days=i)).isoformat()
            weekly_data.append({"date": dt, "calories": weekly_cals[dt]})

        total_cal = sum(float(r.get("calories", 0) or 0) for r in today_rows)
        total_protein = sum(float(r.get("protein", 0) or 0) for r in today_rows)
        total_fat = sum(float(r.get("fat", 0) or 0) for r in today_rows)
        total_carbs = sum(float(r.get("carbs", 0) or 0) for r in today_rows)
        total_fiber = sum(float(r.get("fiber", 0) or 0) for r in today_rows)

        user_profile = UserModel.find_by_id(user_id)
        target_calories = user_profile.get("daily_calorie_target") if user_profile else 2000

        result = {
            "date": target_date,
            "total_meals": len(today_rows),
            "total_calories": total_cal,
            "target_calories": target_calories,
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
