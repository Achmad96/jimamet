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


def _is_missing_handler_id_column_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return "handled_by_id" in msg and any(
        marker in msg for marker in ("42703", "pgrst204", "does not exist", "could not find")
    )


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
        if coach_message is not None and not isinstance(coach_message, str):
            raise ValueError("coach_message harus berupa teks.")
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
        """List consultations: all for nutritionists (redacting other doctors' private notes/email), own only for patients."""
        if _is_nutritionist(user):
            cache_key = app_cache.key_consultations_list()
            cached = app_cache.get(cache_key)
            if cached is None:
                rows = ConsultationModel.find_all()
                cached = [_format_consultation_row(r) for r in rows]
                app_cache.set(cache_key, cached, 30)
            return [
                {**item, "nutritionist_notes": "", "email": "", "coach_message": ""}
                if is_consultation_owned_by_other(item, user)
                else item
                for item in cached
            ]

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
        if not isinstance(data, dict):
            raise ValueError("Payload JSON tidak valid.")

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

        if not update_data:
            raise ValueError("No fields to update.")

        # Any mutation on an unclaimed consultation must atomically claim & attribute ownership
        needs_atomic_claim = not has_handler
        if needs_atomic_claim:
            update_data["handled_by"] = doctor_name
            if getattr(user, "id", None):
                update_data["handled_by_id"] = str(user.id)

        emit_welcome = (
            needs_atomic_claim
            and "handled_by" in data
            and old_status == "pending"
            and update_data.get("status") not in ("completed", "cancelled")
        )

        def _persist_update(payload: dict, *, include_handler_id: bool = True) -> dict:
            if needs_atomic_claim:
                return ConsultationModel.claim_if_unclaimed(
                    consultation_id,
                    payload,
                    include_handler_id=include_handler_id,
                )
            return ConsultationModel.update_if_owned(
                consultation_id,
                payload,
                owner_id=existing_handler_id,
                owner_name=existing_handler,
                include_handler_id=include_handler_id,
            )

        try:
            updated = _persist_update(update_data, include_handler_id=True)
        except RuntimeError as exc:
            # Backward compatibility only if live DB has not added consultations.handled_by_id column yet
            if _is_missing_handler_id_column_error(exc) and (needs_atomic_claim or existing_handler):
                logger.warning("consultations.handled_by_id missing on live DB; retrying without handled_by_id.")
                fallback_data = {k: v for k, v in update_data.items() if k != "handled_by_id"}
                updated = _persist_update(fallback_data, include_handler_id=False)
            else:
                raise

        if not updated:
            raise PermissionError("Konsultasi ini baru saja diambil alih oleh Ahli Gizi lain.")

        app_cache.delete(app_cache.key_consultations_list())
        app_cache.delete(app_cache.key_user_consultations(consultation["user_id"]))

        final_handler = updated.get("handled_by", existing_handler)
        final_handler_id = str(updated.get("handled_by_id") or existing_handler_id or "")

        # Evict any pre-connected non-owning nutritionists BEFORE broadcasting welcome/closing messages
        if needs_atomic_claim:
            broadcast_consultation_event(
                str(consultation_id),
                {
                    "type": "handler_claimed",
                    "handled_by": final_handler,
                    "handled_by_id": final_handler_id,
                },
            )

        if emit_welcome:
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
                        "handled_by": final_handler,
                        "handled_by_id": final_handler_id,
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
                        "handled_by": final_handler,
                        "handled_by_id": final_handler_id,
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
                "handled_by": final_handler,
                "handled_by_id": final_handler_id,
                "nutritionist_notes": updated.get(
                    "nutritionist_notes", consultation.get("nutritionist_notes", "")
                ),
            },
        )
        return updated

    @classmethod
    def delete_consultation(cls, consultation_id, user) -> bool:
        """Delete a consultation record atomically (owning nutritionist, unclaimed nutritionist, or owning patient)."""
        consultation = ConsultationModel.find_by_id(consultation_id)
        if not consultation:
            raise ValueError("Consultation not found.")
        if _is_nutritionist(user):
            existing_handler = (consultation.get("handled_by") or "").strip()
            existing_handler_id = str(consultation.get("handled_by_id") or "").strip()
            if is_consultation_owned_by_other(consultation, user):
                raise PermissionError(f"Konsultasi ini sedang ditangani oleh {existing_handler or 'Ahli Gizi lain'}.")
            has_handler = bool(existing_handler or existing_handler_id)

            def _persist_delete(*, include_handler_id: bool = True) -> bool:
                if not has_handler:
                    return ConsultationModel.delete_if_unclaimed(
                        consultation_id,
                        include_handler_id=include_handler_id,
                    )
                return ConsultationModel.delete_if_owned(
                    consultation_id,
                    owner_id=existing_handler_id,
                    owner_name=existing_handler,
                    include_handler_id=include_handler_id,
                )

            try:
                deleted = _persist_delete(include_handler_id=True)
            except RuntimeError as exc:
                if _is_missing_handler_id_column_error(exc) and (not has_handler or existing_handler):
                    logger.warning("consultations.handled_by_id missing on live DB; retrying delete without handled_by_id.")
                    deleted = _persist_delete(include_handler_id=False)
                else:
                    raise
            if not deleted:
                raise PermissionError("Konsultasi ini baru saja diambil alih oleh Ahli Gizi lain.")
        elif str(consultation.get("user_id")) != str(user.id):
            raise PermissionError("Anda tidak memiliki akses untuk menghapus konsultasi ini.")
        else:
            deleted = ConsultationModel.delete_if_owned(consultation_id, user_id=str(user.id))
            if not deleted:
                raise ValueError("Consultation not found.")

        app_cache.delete(app_cache.key_consultations_list())
        app_cache.delete(app_cache.key_user_consultations(consultation["user_id"]))
        broadcast_consultation_event(str(consultation_id), {"type": "consultation_deleted"})
        return deleted

    @classmethod
    def get_patient_details(cls, consultation_id: str, user) -> dict:
        """Get patient profile and recent food history for a consultation (authorized users only)."""
        consultation = ConsultationModel.find_by_id(consultation_id)
        if not consultation:
            raise ValueError("Consultation not found.")

        user_id = consultation["user_id"]
        if _is_nutritionist(user):
            if is_consultation_owned_by_other(consultation, user):
                existing_handler = (consultation.get("handled_by") or "").strip()
                raise PermissionError(
                    f"Konsultasi ini sedang ditangani oleh {existing_handler or 'Ahli Gizi lain'}."
                )
        elif str(user_id) != str(user.id):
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
