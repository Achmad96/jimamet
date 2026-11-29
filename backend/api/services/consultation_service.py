"""
Business logic for consultations (referral) management.
"""

import logging

from api.models import ConsultationModel
from api.services.profile_service import ProfileService
from api import cache as app_cache

logger = logging.getLogger(__name__)
MAX_COACH_MESSAGE_LENGTH = 2000
MAX_NOTES_LENGTH = 5000


def _is_nutritionist(user) -> bool:
    return getattr(user, "role", "") == "nutritionist"


def _format_consultation_row(r: dict) -> dict:
    user_info = r.get("users") or {}
    return {
        "id": r.get("id"),
        "user_id": r.get("user_id"),
        "full_name": user_info.get("full_name", "Unknown"),
        "email": user_info.get("email", ""),
        "coach_message": r.get("coach_message"),
        "status": r.get("status"),
        "nutritionist_notes": r.get("nutritionist_notes", ""),
        "handled_by": r.get("handled_by", ""),
        "created_at": r.get("created_at"),
    }


class ConsultationService:
    """Consultations management business logic."""

    @classmethod
    def create_consultation(cls, user_id, coach_message: str) -> dict:
        """
        Create a new consultation request.

        Raises ValueError if coach_message is empty or exceeds MAX_COACH_MESSAGE_LENGTH.
        """
        coach_message = (coach_message or "").strip()
        if not coach_message:
            raise ValueError("coach_message is required.")
        if len(coach_message) > MAX_COACH_MESSAGE_LENGTH:
            raise ValueError(f"Pesan rujukan terlalu panjang (maks {MAX_COACH_MESSAGE_LENGTH} karakter).")

        created = ConsultationModel.create(
            {
                "user_id": user_id,
                "coach_message": coach_message,
                "status": "pending",
                "nutritionist_notes": "",
            }
        )
        app_cache.delete(app_cache.key_consultations_list())
        app_cache.delete(app_cache.key_user_consultations(user_id))
        return created

    @classmethod
    def list_consultations(cls, user) -> list:
        """List consultations: all for nutritionists, only own consultations for patients."""
        if _is_nutritionist(user):
            cache_key = app_cache.key_consultations_list()
            cached = app_cache.get(cache_key)
            if cached is not None:
                return cached
            rows = ConsultationModel.find_all()
        else:
            cache_key = app_cache.key_user_consultations(user.id)
            cached = app_cache.get(cache_key)
            if cached is not None:
                return cached
            rows = ConsultationModel.find_by_user(user.id)

        result = [_format_consultation_row(r) for r in rows]
        app_cache.set(cache_key, result, 30)
        return result

    @classmethod
    def update_consultation(cls, consultation_id, data: dict, user) -> dict:
        """
        Update consultation status and/or notes (nutritionist only).

        Raises PermissionError for non-nutritionists and ValueError if invalid.
        """
        if not _is_nutritionist(user):
            raise PermissionError("Hanya ahli gizi yang dapat mengubah status konsultasi.")

        consultation = ConsultationModel.find_by_id(consultation_id)
        if not consultation:
            raise ValueError("Consultation not found.")

        update_data = {}
        if "status" in data:
            if data["status"] not in ("pending", "completed", "cancelled"):
                raise ValueError("Invalid consultation status.")
            update_data["status"] = data["status"]
        if "nutritionist_notes" in data:
            notes = data["nutritionist_notes"]
            if not isinstance(notes, str):
                raise ValueError("nutritionist_notes harus berupa teks.")
            if len(notes) > MAX_NOTES_LENGTH:
                raise ValueError(f"Catatan ahli gizi terlalu panjang (maks {MAX_NOTES_LENGTH} karakter).")
            update_data["nutritionist_notes"] = notes
        if "handled_by" in data:
            # Always derive handler identity from the authenticated nutritionist rather than client text
            update_data["handled_by"] = user.get_full_name() or user.username or ""
        if not update_data:
            raise ValueError("No fields to update.")

        updated = ConsultationModel.update(consultation_id, update_data)
        app_cache.delete(app_cache.key_consultations_list())
        app_cache.delete(app_cache.key_user_consultations(consultation["user_id"]))
        return updated

    @classmethod
    def delete_consultation(cls, consultation_id, user) -> bool:
        """Delete a consultation record (nutritionist or owning patient)."""
        consultation = ConsultationModel.find_by_id(consultation_id)
        if not consultation:
            raise ValueError("Consultation not found.")
        if not _is_nutritionist(user) and str(consultation.get("user_id")) != str(user.id):
            raise PermissionError("Anda tidak memiliki akses untuk menghapus konsultasi ini.")

        deleted = ConsultationModel.delete(consultation_id)
        app_cache.delete(app_cache.key_consultations_list())
        app_cache.delete(app_cache.key_user_consultations(consultation["user_id"]))
        return deleted

    @classmethod
    def get_patient_details(cls, consultation_id: str, user) -> dict:
        """Get patient profile and recent food history for a consultation (authorized users only)."""
        from api.supabase_client import supabase

        consultation = ConsultationModel.find_by_id(consultation_id)
        if not consultation:
            raise ValueError("Consultation not found.")

        user_id = consultation["user_id"]
        if not _is_nutritionist(user) and str(user_id) != str(user.id):
            raise PermissionError("Anda tidak memiliki akses ke data pasien ini.")

        # Get normalized, cached user profile (never exposes password/token)
        user_row = ProfileService.get_profile_by_id(user_id) or {}

        # Get recent food records (last 50, newest first)
        try:
            food_history = supabase.select("food_records", {
                "user_id": f"eq.{user_id}",
                "order": "recorded_at.desc",
                "limit": "50",
            })
        except Exception:
            logger.warning("Failed to load recent food history for user_id=%s", user_id, exc_info=True)
            food_history = []

        return {
            "consultation": {
                **consultation,
                "handled_by": consultation.get("handled_by", "")
            },
            "profile": user_row,
            "food_history": food_history,
        }
