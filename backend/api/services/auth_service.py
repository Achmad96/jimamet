"""
Business logic for authentication: register, login, logout.
Supports simultaneous multi-device sessions via signed, individually revocable tokens.
"""

import logging
import re
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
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
# Valid 1,200,000-iteration PBKDF2 dummy hash so unknown usernames take the same CPU time as real accounts
_DUMMY_PASSWORD_HASH = "pbkdf2_sha256$1200000$jimametTimingGuard01$ZpKu+UgNF89wGlW4LVrAmtRRWuaLSyEAXTaOgHQKN0Y="


class AuthService:
    """Authentication business logic."""

    @classmethod
    def register(cls, username: str, email: str, password: str, full_name: str = "", extra_data: dict = None) -> dict:
        """
        Register a new user with server-side credential, collision, and profile validation.

        Returns dict with keys: token, user_id, username, email, full_name.
        Raises ValueError on validation failure.
        """
        for field in (username, email, password, full_name):
            if field is not None and not isinstance(field, str):
                raise ValueError("Input teks registrasi tidak valid.")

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
        try:
            validate_password(
                password,
                user=User(username=username, email=email, first_name=full_name, last_name=""),
            )
        except ValidationError as exc:
            raise ValueError(exc.messages[0] if exc.messages else "Password terlalu lemah.")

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
            extra_normalized, _ = ProfileService.validate_profile_fields(
                extra_data,
                allow_clear=False,
                allowed_fields={"age", "weight", "height", "activity_level"},
            )
            user_data.update(extra_normalized)

        tdee = ProfileService.calculate_tdee(user_data)
        if tdee:
            user_data["daily_calorie_target"] = tdee

        result = UserModel.create(user_data)
        user_id = result.get("id") if isinstance(result, dict) else None
        if not user_id:
            created_row = UserModel.find_by_username(username)
            if isinstance(created_row, dict):
                user_id = created_row.get("id")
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
        if (username is not None and not isinstance(username, str)) or (
            password is not None and not isinstance(password, str)
        ):
            raise ValueError("Username atau password salah.")

        raw_username = (username or "").strip()
        lower_username = raw_username.lower()

        if not raw_username or not password:
            raise ValueError("Username dan password wajib diisi.")

        # 1. Check nutritionists table first (PBKDF2 only - no plaintext fallback)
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
            raise ValueError("Username atau password salah.")

        # 2. Check regular users table (exact first for legacy mixed-case accounts, then lowercase)
        user_row = UserModel.find_by_username(raw_username)
        if not user_row and lower_username != raw_username:
            user_row = UserModel.find_by_username(lower_username)
        if not user_row:
            verify_password(password, _DUMMY_PASSWORD_HASH)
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
        """Revoke the active device token immediately and close WebSockets bound to that session."""
        if not token:
            return
        app_cache.delete(app_cache.key_auth_token(token))
        if getattr(user, "role", "") == "nutritionist" or token.startswith("ag_"):
            app_cache.revocation_set(app_cache.key_revoked_token(token), True, NUTRITIONIST_TOKEN_MAX_AGE)
        elif token.startswith("usr_"):
            app_cache.revocation_set(app_cache.key_revoked_token(token), True, USER_TOKEN_MAX_AGE)

        try:
            from asgiref.sync import async_to_sync
            from channels.layers import get_channel_layer

            channel_layer = get_channel_layer()
            if channel_layer:
                async_to_sync(channel_layer.group_send)(
                    f"ws_session_{app_cache.token_digest(token)}",
                    {"type": "session_revoked"},
                )
        except Exception:
            logger.warning("Failed to broadcast WebSocket session_revoked event", exc_info=True)

    @classmethod
    def get_current_user(cls, user) -> dict:
        """Return current user info including role and nutritionist metadata."""
        role = getattr(user, "role", "user")
        raw = getattr(user, "raw_data", {}) or {}
        specialization = getattr(user, "specialization", "") or raw.get("specialization", "")
        result = {
            "id": user.id,
            "username": user.username,
            "email": user.email,
            "full_name": user.get_full_name(),
            "role": role,
            "specialization": specialization,
        }
        if role == "nutritionist":
            result["spesialisasi"] = specialization
            result["license_number"] = raw.get("license_number", "")
        return result
