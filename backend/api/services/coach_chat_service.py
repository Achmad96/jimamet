"""
Business logic for chat konsultasi (live chat between user & ahli gizi).
"""

import logging

from api.models import ConsultationMessageModel, ConsultationModel

logger = logging.getLogger(__name__)
MAX_CHAT_LENGTH = 4000


def broadcast_consultation_event(consultation_id: str, payload: dict) -> None:
    """Broadcast a real-time consultation room event via Django Channels."""
    try:
        from asgiref.sync import async_to_sync
        from channels.layers import get_channel_layer

        channel_layer = get_channel_layer()
        if channel_layer:
            async_to_sync(channel_layer.group_send)(
                f"consultation_{consultation_id}",
                payload,
            )
    except Exception:
        logger.warning(
            "Failed to broadcast consultation event (%s) via channel layer",
            payload.get("type"),
            exc_info=True,
        )


class CoachChatService:
    """Chat consultation business logic."""

    @staticmethod
    def _assert_consultation_access(consultation_id, user) -> dict:
        k = ConsultationModel.find_by_id(consultation_id)
        if not k:
            raise ValueError("Consultation not found.")
        if getattr(user, "role", "") == "nutritionist":
            from api.services.consultation_service import is_consultation_owned_by_other

            if is_consultation_owned_by_other(k, user):
                existing_handler = (k.get("handled_by") or "").strip()
                raise PermissionError(
                    f"Konsultasi ini sedang ditangani oleh {existing_handler or 'Ahli Gizi lain'}."
                )
        elif str(k.get("user_id")) != str(user.id):
            raise PermissionError("Anda tidak memiliki akses ke ruang konsultasi ini.")
        return k

    @staticmethod
    def _assert_handler_ownership(consultation: dict, user) -> None:
        if getattr(user, "role", "") != "nutritionist":
            return
        from api.services.consultation_service import is_consultation_owned_by_other

        existing_handler = (consultation.get("handled_by") or "").strip()
        existing_id = str(consultation.get("handled_by_id") or "").strip()
        if not existing_handler and not existing_id:
            raise PermissionError("Ambil alih konsultasi terlebih dahulu sebelum mengirim atau menghapus pesan.")
        if is_consultation_owned_by_other(consultation, user):
            raise PermissionError(f"Konsultasi ini sedang ditangani oleh {existing_handler or 'Ahli Gizi lain'}.")

    @classmethod
    def list_chat(cls, consultation_id, user) -> list:
        """List all chat messages for a consultation session."""
        cls._assert_consultation_access(consultation_id, user)
        return ConsultationMessageModel.find_by_consultation(consultation_id)

    @classmethod
    def send_chat(cls, consultation_id, user, message: str) -> dict:
        """
        Send a chat message. Sender is derived from authenticated user role.

        Raises ValueError on validation failure, PermissionError if unauthorized.
        """
        if message is not None and not isinstance(message, str):
            raise ValueError("Pesan harus berupa teks.")
        message = (message or "").strip()
        if not message:
            raise ValueError("Message cannot be empty.")
        if len(message) > MAX_CHAT_LENGTH:
            raise ValueError(f"Pesan terlalu panjang (maks {MAX_CHAT_LENGTH} karakter).")

        k = cls._assert_consultation_access(consultation_id, user)
        if k.get("status") in ("completed", "cancelled"):
            raise ValueError("Konsultasi ini sudah selesai atau dibatalkan.")
        cls._assert_handler_ownership(k, user)
        sender = "nutritionist" if getattr(user, "role", "") == "nutritionist" else "user"

        result = ConsultationMessageModel.create(
            {
                "consultation_id": consultation_id,
                "sender": sender,
                "message": message,
            }
        )

        broadcast_consultation_event(
            str(consultation_id),
            {
                "type": "chat_message",
                "id": result.get("id", ""),
                "message": message,
                "sender": sender,
                "sent_at": result.get("sent_at", ""),
                "handled_by": (k.get("handled_by") or "").strip(),
                "handled_by_id": str(k.get("handled_by_id") or "").strip(),
            },
        )

        return result

    @classmethod
    def delete_chat(cls, message_id, user) -> bool:
        """Delete own chat message while consultation is still open and notify live listeners."""
        msg = ConsultationMessageModel.find_by_id(message_id)
        if not msg:
            raise ValueError("Chat message not found.")
        k = cls._assert_consultation_access(msg["consultation_id"], user)
        if k.get("status") in ("completed", "cancelled"):
            raise ValueError("Konsultasi sudah selesai atau dibatalkan; pesan tidak dapat dihapus.")
        cls._assert_handler_ownership(k, user)
        expected_sender = "nutritionist" if getattr(user, "role", "") == "nutritionist" else "user"
        if msg.get("sender") != expected_sender:
            raise PermissionError("Anda hanya dapat menghapus pesan Anda sendiri.")

        deleted = ConsultationMessageModel.delete(message_id)
        if deleted:
            broadcast_consultation_event(
                str(msg["consultation_id"]),
                {
                    "type": "chat_deleted",
                    "id": str(message_id),
                    "handled_by": (k.get("handled_by") or "").strip(),
                    "handled_by_id": str(k.get("handled_by_id") or "").strip(),
                },
            )
        return deleted
