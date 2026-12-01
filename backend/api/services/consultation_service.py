"""
Business logic for consultations (referral) management.
"""

import logging

from api.models import ConsultationMessageModel, ConsultationModel, FoodRecordModel
from api.services.coach_chat_service import broadcast_consultation_event
from api.services.profile_service import ProfileService
from api import cache as app_cache

logger = logging.getLogger(__name__)
MAX_COACH_MESSAGE_LENGTH = 2000
MAX_NOTES_LENGTH = 5000
PATIENT_FOOD_HISTORY_LIMIT = 50
WELCOME_CHAT_TEMPLATE = (
    "Halo! Saya {doctor_name} yang akan membantu Anda hari ini. "
    "Ada keluhan atau pertanyaan apa yang bisa saya bantu?"
)
CLOSING_CHAT_MESSAGE = (
    "Konsultasi ini telah diselesaikan oleh Ahli Gizi. "
    "Terima kasih telah menggunakan layanan NutriCoach. Jaga kesehatan selalu."
)


def _is_nutritionist(user) -> bool:
    return getattr(user, "role", "") == "nutritionist"


def _doctor_identity(user) -> str:
    return (user.get_full_name() or user.username or "").strip()


def is_consultation_owned_by_other(consultation: dict, user) -> bool:
    """Check consultation handler ownership by nutritionist UUID first, falling back to legacy name."""
    existing_id = str(consultation.get("handled_by_id") or "").strip()
    if existing_id:
        return existing_id != str(getattr(user, "id", "") or "").strip()
    existing_handler = (consultation.get("handled_by") or "").strip()
    if not existing_handler:
        return False
    return existing_handler != _doctor_identity(user)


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
        "handled_by_id": r.get("handled_by_id") or "",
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
        Update consultation status, handler, and/or notes (owning nutritionist only).
        Atomically claims open sessions, emits welcome/closing messages once server-side,
        and broadcasts updates to live WebSocket listeners.
        """
        if not _is_nutritionist(user):
            raise PermissionError("Hanya ahli gizi yang dapat mengubah status konsultasi.")

        consultation = ConsultationModel.find_by_id(consultation_id)
        if not consultation:
            raise ValueError("Consultation not found.")

        doctor_name = _doctor_identity(user)
        existing_handler = (consultation.get("handled_by") or "").strip()
        existing_handler_id = str(consultation.get("handled_by_id") or "").strip()
        has_handler = bool(existing_handler or existing_handler_id)
        old_status = consultation.get("status") or "pending"

        if is_consultation_owned_by_other(consultation, user):
            raise PermissionError(f"Konsultasi ini sedang ditangani oleh {existing_handler or 'Ahli Gizi lain'}.")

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
            # Always derive handler identity & UUID from authenticated nutritionist
            update_data["handled_by"] = doctor_name
            if getattr(user, "id", None):
                update_data["handled_by_id"] = str(user.id)

        # Record closing nutritionist automatically if completing an unclaimed consultation
        if update_data.get("status") == "completed" and not has_handler and "handled_by" not in update_data:
            update_data["handled_by"] = doctor_name
            if getattr(user, "id", None):
                update_data["handled_by_id"] = str(user.id)

        if not update_data:
            raise ValueError("No fields to update.")

        is_claiming = (
            not has_handler
            and "handled_by" in update_data
            and old_status == "pending"
            and update_data.get("status") not in ("completed", "cancelled")
        )

        def _persist_update(payload: dict) -> dict:
            if is_claiming:
                return ConsultationModel.claim_if_unclaimed(consultation_id, payload)
            return ConsultationModel.update(consultation_id, payload)

        try:
            updated = _persist_update(update_data)
        except RuntimeError as exc:
            # Backward compatibility if live DB has not added consultations.handled_by_id yet
            if "handled_by_id" in str(exc).lower() and "handled_by_id" in update_data:
                logger.warning("consultations.handled_by_id missing on live DB; retrying without handled_by_id.")
                fallback_data = {k: v for k, v in update_data.items() if k != "handled_by_id"}
                updated = _persist_update(fallback_data)
            else:
                raise

        if is_claiming and not updated:
            raise PermissionError("Konsultasi ini baru saja diambil alih oleh Ahli Gizi lain.")

        app_cache.delete(app_cache.key_consultations_list())
        app_cache.delete(app_cache.key_user_consultations(consultation["user_id"]))

        if is_claiming:
            welcome_text = WELCOME_CHAT_TEMPLATE.format(doctor_name=doctor_name or "Ahli Gizi")
            try:
                welcome_msg = ConsultationMessageModel.create(
                    {
                        "consultation_id": consultation_id,
                        "sender": "nutritionist",
                        "message": welcome_text,
                    }
                )
                broadcast_consultation_event(
                    str(consultation_id),
                    {
                        "type": "chat_message",
                        "id": welcome_msg.get("id", ""),
                        "message": welcome_msg.get("message", welcome_text),
                        "sender": "nutritionist",
                        "sent_at": welcome_msg.get("sent_at", ""),
                    },
                )
                updated = {**updated, "welcome_message": welcome_msg}
            except Exception:
                logger.warning(
                    "Failed to send welcome message for consultation %s",
                    consultation_id,
                    exc_info=True,
                )

        # Emit single closing message only on transition from open -> completed
        if update_data.get("status") == "completed" and old_status not in ("completed", "cancelled"):
            try:
                closing_msg = ConsultationMessageModel.create(
                    {
                        "consultation_id": consultation_id,
                        "sender": "nutritionist",
                        "message": CLOSING_CHAT_MESSAGE,
                    }
                )
                broadcast_consultation_event(
                    str(consultation_id),
                    {
                        "type": "chat_message",
                        "id": closing_msg.get("id", ""),
                        "message": closing_msg.get("message", CLOSING_CHAT_MESSAGE),
                        "sender": "nutritionist",
                        "sent_at": closing_msg.get("sent_at", ""),
                    },
                )
            except Exception:
                logger.warning(
                    "Failed to send closing message for consultation %s",
                    consultation_id,
                    exc_info=True,
                )

        broadcast_consultation_event(
            str(consultation_id),
            {
                "type": "consultation_updated",
                "status": updated.get("status", old_status),
                "handled_by": updated.get("handled_by", existing_handler),
                "nutritionist_notes": updated.get(
                    "nutritionist_notes", consultation.get("nutritionist_notes", "")
                ),
            },
        )
        return updated

    @classmethod
    def delete_consultation(cls, consultation_id, user) -> bool:
        """Delete a consultation record (owning nutritionist or owning patient)."""
        consultation = ConsultationModel.find_by_id(consultation_id)
        if not consultation:
            raise ValueError("Consultation not found.")
        if _is_nutritionist(user):
            if is_consultation_owned_by_other(consultation, user):
                existing_handler = (consultation.get("handled_by") or "").strip()
                raise PermissionError(f"Konsultasi ini sedang ditangani oleh {existing_handler or 'Ahli Gizi lain'}.")
        elif str(consultation.get("user_id")) != str(user.id):
            raise PermissionError("Anda tidak memiliki akses untuk menghapus konsultasi ini.")

        deleted = ConsultationModel.delete(consultation_id)
        app_cache.delete(app_cache.key_consultations_list())
        app_cache.delete(app_cache.key_user_consultations(consultation["user_id"]))
        return deleted

    @classmethod
    def get_patient_details(cls, consultation_id: str, user) -> dict:
        """Get patient profile and recent food history for a consultation (authorized users only)."""
        consultation = ConsultationModel.find_by_id(consultation_id)
        if not consultation:
            raise ValueError("Consultation not found.")

        user_id = consultation["user_id"]
        if not _is_nutritionist(user) and str(user_id) != str(user.id):
            raise PermissionError("Anda tidak memiliki akses ke data pasien ini.")

        # Get normalized, cached user profile (never exposes password/token)
        user_row = ProfileService.get_profile_by_id(user_id) or {}

        # Get recent food records without joining heavy image rows; surface failure explicitly
        food_history_error = False
        try:
            food_history = FoodRecordModel.find_by_user(
                user_id,
                order="recorded_at.desc",
                limit=PATIENT_FOOD_HISTORY_LIMIT,
                include_images=False,
            )
        except Exception:
            logger.warning("Failed to load recent food history for user_id=%s", user_id, exc_info=True)
            food_history = []
            food_history_error = True

        return {
            "consultation": {
                **consultation,
                "handled_by": consultation.get("handled_by", ""),
            },
            "profile": user_row,
            "food_history": food_history,
            "food_history_error": food_history_error,
        }
