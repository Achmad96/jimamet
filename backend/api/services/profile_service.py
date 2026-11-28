"""
Business logic for user profile management.
Profile data is cached for 5 minutes per user.
"""

import logging
from datetime import datetime, timedelta, timezone
from api.models import UserModel
from api import cache as app_cache

logger = logging.getLogger(__name__)
WIB = timezone(timedelta(hours=7))


class ProfileService:
    """User profile business logic with caching."""

    @classmethod
    def get_profile(cls, user) -> dict:
        """Fetch the user's profile from cache or Supabase."""
        cache_key = app_cache.key_profile(user.id)
        cached = app_cache.get(cache_key)
        if cached is not None:
            return cached

        row = UserModel.find_by_id(user.id)
        if row:
            result = {
                "user_id": user.id,
                "full_name": row.get("full_name"),
                "email": row.get("email"),
                "username": user.username,
                "age": row.get("age"),
                "weight": row.get("weight"),
                "height": row.get("height"),
                "gender": row.get("gender"),
                "activity_level": row.get("activity_level", "moderate"),
                "goal": row.get("goal"),
                "daily_calorie_target": row.get("daily_calorie_target") or cls.calculate_tdee(row) or 2000,
            }
        else:
            result = {
                "user_id": user.id,
                "full_name": user.get_full_name(),
                "email": user.email,
                "username": user.username,
                "age": None,
                "weight": None,
                "height": None,
                "gender": None,
                "activity_level": "moderate",
                "goal": None,
                "daily_calorie_target": 2000,
            }

        app_cache.set(cache_key, result, app_cache.TTL_PROFILE)
        return result

    @classmethod
    def update_profile(cls, user, data: dict) -> dict:
        """
        Update the user's profile. Invalidates cache on success.
        Automatically recalculates daily_calorie_target (TDEE).
        Raises ValueError if no valid fields provided.
        """
        allowed_fields = [
            "full_name", "age", "weight", "height",
            "gender", "activity_level", "goal",
        ]
        bounds = {
            "age": (1, 150, int),
            "weight": (10.0, 500.0, float),
            "height": (40.0, 300.0, float),
        }
        enums = {
            "gender": {"male", "female"},
            "activity_level": {"sedentary", "light", "moderate", "active", "veryActive"},
            "goal": {"lose", "maintain", "gain"},
        }

        normalized = {}
        for k, v in data.items():
            if k not in allowed_fields or v is None or v == "":
                continue
            if k in bounds:
                lo, hi, caster = bounds[k]
                try:
                    num = caster(v)
                except (TypeError, ValueError):
                    raise ValueError(f"Nilai {k} harus berupa angka.")
                if not (lo <= num <= hi):
                    raise ValueError(f"Nilai {k} di luar batas wajar ({lo}-{hi}).")
                normalized[k] = num
            elif k in enums:
                if v not in enums[k]:
                    raise ValueError(f"Nilai {k} tidak valid.")
                normalized[k] = v
            else:
                normalized[k] = str(v).strip()[:120]

        if not normalized:
            raise ValueError("No valid fields to update.")

        logger.info("update_profile: user_id=%s, fields=%s", user.id, list(normalized.keys()))

        # Merge with existing data to calculate TDEE
        existing = UserModel.find_by_id(user.id)
        merged = {**(existing or {}), **normalized}

        # Recalculate daily_calorie_target (TDEE)
        tdee = cls.calculate_tdee(merged)
        if tdee:
            normalized["daily_calorie_target"] = tdee

        if existing:
            result = UserModel.update(user.id, normalized)
        else:
            normalized["email"] = user.email
            normalized["id"] = user.id
            if "full_name" not in normalized:
                normalized["full_name"] = user.get_full_name()
            result = UserModel.create(normalized)

        # Never leak credential hashes or session tokens in profile responses
        if isinstance(result, dict):
            result = {k: v for k, v in result.items() if k not in ("password", "token")}

        # Invalidate profile and today's dashboard summary caches
        app_cache.delete(app_cache.key_profile(user.id))
        today_wib = datetime.now(WIB).strftime("%Y-%m-%d")
        app_cache.delete(app_cache.key_dashboard(user.id, today_wib))

        return {"message": "Profil berhasil diperbarui.", "data": result}

    @staticmethod
    def calculate_tdee(profile: dict) -> int | None:
        """Single source of truth for TDEE (Mifflin-St Jeor) across the backend."""
        try:
            w = float(profile.get("weight") or 0)
            h = float(profile.get("height") or 0)
            a = float(profile.get("age") or 0)
            if not (w and h and a):
                return None

            gender = profile.get("gender", "male")
            bmr = (10 * w + 6.25 * h - 5 * a + 5) if gender == "male" else (10 * w + 6.25 * h - 5 * a - 161)

            factors = {
                "sedentary": 1.2,
                "light": 1.375,
                "moderate": 1.55,
                "active": 1.725,
                "veryActive": 1.9,
            }
            tdee = bmr * factors.get(profile.get("activity_level", "moderate"), 1.55)

            goal = profile.get("goal", "maintain")
            if goal == "lose":
                tdee -= 400
            elif goal == "gain":
                tdee += 400

            return round(tdee)
        except (TypeError, ValueError):
            return None
