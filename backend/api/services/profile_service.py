"""
Business logic for user profile management.
Profile data is cached for 5 minutes per user.
"""

import logging
import math
from collections.abc import Mapping
from datetime import datetime, timedelta, timezone
from api.models import UserModel
from api import cache as app_cache

logger = logging.getLogger(__name__)
WIB = timezone(timedelta(hours=7))
MIN_SAFE_CALORIES = 1200


def _normalize_positive(val):
    """Treat DB sentinel <= 0 as unset (None) so forms do not prefill '0'."""
    if val is None:
        return None
    try:
        return val if float(val) > 0 else None
    except (TypeError, ValueError):
        return None


class ProfileService:
    """User profile business logic with caching."""

    METRIC_BOUNDS = {
        "age": (1, 150, int),
        "weight": (10.0, 500.0, float),
        "height": (40.0, 300.0, float),
    }
    PROFILE_ENUMS = {
        "gender": {"male", "female"},
        "activity_level": {"sedentary", "light", "moderate", "active", "veryActive"},
        "goal": {"lose", "maintain", "gain"},
    }
    ALLOWED_FIELDS = {"full_name", *METRIC_BOUNDS.keys(), *PROFILE_ENUMS.keys()}

    @classmethod
    def _format_profile_row(cls, row: dict, fallback_user=None, fallback_user_id=None) -> dict:
        """Canonical 11-field profile payload (whitelisted, never leaks password/token)."""
        metrics = {
            "age": _normalize_positive(row.get("age")),
            "weight": _normalize_positive(row.get("weight")),
            "height": _normalize_positive(row.get("height")),
            "gender": row.get("gender"),
            "activity_level": row.get("activity_level") or "moderate",
            "goal": row.get("goal"),
        }
        return {
            "user_id": row.get("id") or fallback_user_id or (fallback_user.id if fallback_user else None),
            "full_name": row.get("full_name"),
            "email": row.get("email") or (fallback_user.email if fallback_user else None),
            "username": row.get("username") or (fallback_user.username if fallback_user else None),
            **metrics,
            "daily_calorie_target": row.get("daily_calorie_target") or cls.calculate_tdee(metrics) or 2000,
        }

    @classmethod
    def validate_profile_fields(
        cls,
        data: Mapping,
        *,
        allow_clear: bool = True,
        allowed_fields: set[str] | None = None,
    ) -> tuple[dict, bool]:
        """Validate and normalize profile fields. Shared by update_profile and register."""
        if not isinstance(data, Mapping):
            raise ValueError("Format data profil tidak valid.")

        allowed = allowed_fields if allowed_fields is not None else cls.ALLOWED_FIELDS
        normalized = {}
        cleared_metric = False

        for k, v in data.items():
            if k not in allowed:
                continue
            if k == "full_name":
                if v is None:
                    continue
                cleaned = str(v).strip()[:120]
                if not cleaned:
                    raise ValueError("Nama lengkap tidak boleh kosong.")
                normalized[k] = cleaned
            elif k in cls.METRIC_BOUNDS:
                if v is None or v == "":
                    if allow_clear:
                        normalized[k] = None
                        cleared_metric = True
                    continue
                if isinstance(v, bool):
                    raise ValueError(f"Nilai {k} harus berupa angka.")
                lo, hi, caster = cls.METRIC_BOUNDS[k]
                try:
                    raw_val = v.strip().replace(",", ".") if isinstance(v, str) else v
                    raw_num = float(raw_val)
                except (TypeError, ValueError):
                    raise ValueError(f"Nilai {k} harus berupa angka.")
                if not math.isfinite(raw_num):
                    raise ValueError(f"Nilai {k} harus berupa angka yang valid.")
                if caster is int:
                    if not raw_num.is_integer():
                        raise ValueError(f"Nilai {k} harus berupa bilangan bulat.")
                    num = int(raw_num)
                else:
                    num = round(raw_num, 1)
                if not (lo <= num <= hi):
                    raise ValueError(f"Nilai {k} di luar batas wajar ({lo}-{hi}).")
                normalized[k] = num
            elif k in cls.PROFILE_ENUMS:
                if v is None or v == "":
                    continue
                if not isinstance(v, str) or v not in cls.PROFILE_ENUMS[k]:
                    raise ValueError(f"Nilai {k} tidak valid.")
                normalized[k] = v

        return normalized, cleared_metric

    @classmethod
    def get_profile_by_id(cls, user_id, fallback_user=None) -> dict | None:
        """Fetch normalized user profile from cache or Supabase."""
        if not user_id:
            return None

        cache_key = app_cache.key_profile(user_id)
        cached = app_cache.get(cache_key)
        if cached is not None:
            return cached

        row = UserModel.find_by_id(user_id)
        if row:
            result = cls._format_profile_row(row, fallback_user=fallback_user, fallback_user_id=user_id)
            app_cache.set(cache_key, result, app_cache.TTL_PROFILE)
            return result

        if fallback_user is None:
            return None

        return cls._format_profile_row(
            {"full_name": fallback_user.get_full_name()},
            fallback_user=fallback_user,
        )

    @classmethod
    def get_profile(cls, user) -> dict:
        """Fetch the user's profile from cache or Supabase."""
        return cls.get_profile_by_id(user.id, fallback_user=user)

    @classmethod
    def update_profile(cls, user, data: dict, auth_token: str | None = None) -> dict:
        """
        Update the user's profile. Invalidates profile, dashboard, and auth caches on success.
        Automatically recalculates daily_calorie_target (TDEE).
        Raises ValueError on invalid input or missing user record.
        """
        normalized, cleared_metric = cls.validate_profile_fields(data, allow_clear=True)
        if not normalized:
            raise ValueError("Tidak ada data valid untuk diperbarui.")

        logger.info("update_profile: user_id=%s, fields=%s", user.id, list(normalized.keys()))

        existing = UserModel.find_by_id(user.id)
        if not existing:
            raise ValueError("Profil pengguna tidak ditemukan.")

        merged = {**existing, **normalized}
        tdee = cls.calculate_tdee(merged)
        if tdee:
            normalized["daily_calorie_target"] = tdee
        elif cleared_metric:
            normalized["daily_calorie_target"] = None

        result = UserModel.update(user.id, normalized)
        formatted = cls._format_profile_row(result, fallback_user=user) if isinstance(result, dict) else result

        # Invalidate profile, today's dashboard summary, and auth token caches
        app_cache.delete(app_cache.key_profile(user.id))
        today_wib = datetime.now(WIB).strftime("%Y-%m-%d")
        app_cache.delete(app_cache.key_dashboard(user.id, today_wib))
        if auth_token:
            app_cache.delete(app_cache.key_auth_token(auth_token))

        return {"message": "Profil berhasil diperbarui.", "data": formatted}

    @staticmethod
    def calculate_tdee(profile: dict) -> int | None:
        """Single source of truth for TDEE (Mifflin-St Jeor) across the backend."""
        try:
            w = float(profile.get("weight") or 0)
            h = float(profile.get("height") or 0)
            a = float(profile.get("age") or 0)
            if not (math.isfinite(w) and math.isfinite(h) and math.isfinite(a)):
                return None
            if w <= 0 or h <= 0 or a <= 0:
                return None

            gender = profile.get("gender") or "male"
            bmr = (10 * w + 6.25 * h - 5 * a + 5) if gender == "male" else (10 * w + 6.25 * h - 5 * a - 161)

            factors = {
                "sedentary": 1.2,
                "light": 1.375,
                "moderate": 1.55,
                "active": 1.725,
                "veryActive": 1.9,
            }
            activity = profile.get("activity_level") or "moderate"
            tdee = bmr * factors.get(activity, 1.55)

            goal = profile.get("goal") or "maintain"
            if goal == "lose":
                tdee -= 400
            elif goal == "gain":
                tdee += 400

            return max(MIN_SAFE_CALORIES, round(tdee))
        except (TypeError, ValueError):
            return None
