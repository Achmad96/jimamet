"""
Business logic for authentication: register, login, logout, webhook.
Supports simultaneous multi-device sessions via signed, individually revocable tokens.
"""

import hmac
import logging
import re

from django.core.exceptions import ValidationError
from django.core.validators import validate_email

from api.models import UserModel
from api.supabase_client import supabase
from api.supabase_auth import (
    hash_password,
    verify_password,
    sign_user_token,
    sign_nutritionist_token,
    USER_TOKEN_MAX_AGE,
    NUTRITIONIST_TOKEN_MAX_AGE,
)
from api.services.profile_service import ProfileService
from api import cache as app_cache

logger = logging.getLogger(__name__)

_USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")
_VALID_ACTIVITY_LEVELS = {"sedentary", "light", "moderate", "active", "veryActive"}


class AuthService:
    """Authentication business logic."""

    @classmethod
    def register(cls, username: str, email: str, password: str, full_name: str = "", extra_data: dict = None) -> dict:
        """
        Register a new user with server-side credential, collision, and profile validation.

        Returns dict with keys: token, user_id, username, email, full_name.
        Raises ValueError on validation failure.
        """
        username = (username or "").strip().lower()
        email = (email or "").strip().lower()
        password = password or ""
        full_name = (full_name or "").strip()[:120]

        if not username or not email or not password:
            raise ValueError("Username, email, dan password wajib diisi.")

        if not _USERNAME_RE.match(username):
            raise ValueError("Username harus 3-32 karakter (huruf, angka, _, ., atau -).")

        try:
            validate_email(email)
        except ValidationError:
            raise ValueError("Format email tidak valid.")

        if len(password) < 8 or len(password) > 128:
            raise ValueError("Password harus terdiri dari 8 hingga 128 karakter.")
        if password.isdigit():
            raise ValueError("Password tidak boleh hanya berupa angka.")

        # Check duplicates across BOTH users and nutritionists tables
        if UserModel.find_by_username(username):
            raise ValueError("Username sudah digunakan.")

        try:
            if supabase.select("nutritionists", {"username": f"eq.{username}"}):
                raise ValueError("Username sudah digunakan.")
        except ValueError:
            raise
        except Exception:
            logger.warning("Failed to check nutritionist username collision for '%s'", username, exc_info=True)

        if UserModel.find_by_email(email):
            raise ValueError("Email sudah terdaftar.")

        password_hash = hash_password(password)

        user_data = {
            "username": username,
            "full_name": full_name,
            "email": email,
            "password": password_hash,
        }

        if extra_data:
            bounds = {
                "age": (1, 150, int),
                "weight": (10.0, 500.0, float),
                "height": (40.0, 300.0, float),
            }
            for key, (lo, hi, caster) in bounds.items():
                val = extra_data.get(key)
                if val is not None and val != "":
                    try:
                        num = caster(val)
                    except (TypeError, ValueError):
                        raise ValueError(f"Nilai {key} harus berupa angka.")
                    if not (lo <= num <= hi):
                        raise ValueError(f"Nilai {key} di luar batas wajar ({lo}-{hi}).")
                    user_data[key] = num

            act = extra_data.get("activity_level")
            if act is not None and act != "":
                if act not in _VALID_ACTIVITY_LEVELS:
                    raise ValueError("activity_level tidak valid.")
                user_data["activity_level"] = act

        tdee = ProfileService.calculate_tdee(user_data)
        if tdee:
            user_data["daily_calorie_target"] = tdee

        result = UserModel.create(user_data)
        user_id = result.get("id") if isinstance(result, dict) else None
        token = sign_user_token(str(user_id)) if user_id else ""

        return {
            "token": token,
            "user_id": user_id,
            "username": username,
            "email": email,
            "full_name": full_name,
        }

    @classmethod
    def login(cls, username: str, password: str) -> dict:
        """
        Authenticate a user (nutritionist or regular user).
        Issues a per-device signed token so Web and Mobile stay logged in simultaneously.
        """
        raw_username = (username or "").strip()
        lower_username = raw_username.lower()

        if not raw_username or not password:
            raise ValueError("Username dan password wajib diisi.")

        # 1. Check nutritionists table first (PBKDF2 only — no plaintext fallback)
        try:
            ahli_rows = supabase.select("nutritionists", {"username": f"eq.{raw_username}"})
            if not ahli_rows and lower_username != raw_username:
                ahli_rows = supabase.select("nutritionists", {"username": f"eq.{lower_username}"})
            if ahli_rows:
                ag = ahli_rows[0]
                stored_pass = ag.get("password", "")
                if stored_pass and verify_password(password, stored_pass):
                    return {
                        "message": "Login berhasil.",
                        "token": sign_nutritionist_token(ag["id"]),
                        "role": "ahli_gizi",
                        "user": {
                            "id": ag["id"],
                            "username": ag["username"],
                            "email": ag.get("email", ""),
                            "full_name": ag.get("full_name", ""),
                            "specialization": ag.get("specialization", ""),
                            "license_number": ag.get("license_number", ""),
                        },
                    }
        except Exception:
            logger.warning("Nutritionist lookup failed during login for '%s'", raw_username, exc_info=True)

        # 2. Check regular users table (exact first for legacy mixed-case accounts, then lowercase)
        user_row = UserModel.find_by_username(raw_username)
        if not user_row and lower_username != raw_username:
            user_row = UserModel.find_by_username(lower_username)
        if not user_row:
            raise ValueError("Username atau password salah.")

        if not verify_password(password, user_row.get("password", "")):
            raise ValueError("Username atau password salah.")

        # Issue a per-device signed token without clobbering sessions on other devices
        new_token = sign_user_token(str(user_row["id"]))

        return {
            "message": "Login berhasil.",
            "token": new_token,
            "user": {
                "id": user_row.get("id"),
                "username": user_row.get("username"),
                "email": user_row.get("email", ""),
                "full_name": user_row.get("full_name", ""),
            },
        }

    @classmethod
    def logout(cls, user, token: str = "") -> None:
        """Revoke the active device token immediately without logging out other devices."""
        if token:
            app_cache.delete(app_cache.key_auth_token(token))
        if getattr(user, "role", "") == "nutritionist" or token.startswith("ag_"):
            if token:
                app_cache.set(app_cache.key_revoked_token(token), True, NUTRITIONIST_TOKEN_MAX_AGE)
            return
        if token.startswith("usr_"):
            app_cache.set(app_cache.key_revoked_token(token), True, USER_TOKEN_MAX_AGE)
            return
        # Legacy single-token fallback
        try:
            UserModel.update(user.id, {"token": None})
        except Exception:
            logger.warning("Failed to clear token in Supabase during logout for user_id=%s", user.id, exc_info=True)

    @classmethod
    def get_current_user(cls, user) -> dict:
        """Return current user info."""
        return {
            "id": user.id,
            "username": user.username,
            "email": user.email,
            "full_name": user.get_full_name(),
            "role": getattr(user, "role", "user"),
            "specialization": getattr(user, "specialization", ""),
            "spesialisasi": getattr(user, "specialization", ""),
        }

    @classmethod
    def handle_webhook(cls, payload: dict, webhook_secret: str = "", incoming_secret: str = "") -> dict:
        """
        Process Supabase webhook events.
        Fails closed when webhook_secret is not configured or mismatched.
        """
        if not webhook_secret or not hmac.compare_digest(incoming_secret, webhook_secret):
            raise PermissionError("Unauthorized.")

        if payload.get("type") == "DELETE" and payload.get("table") == "users":
            id_user = payload.get("old_record", {}).get("id")
            return {"message": f"User {id_user} telah dihapus dari Supabase."}

        return {"message": "Event diabaikan."}
