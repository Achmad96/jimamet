"""
Business logic for chat konsultasi (live chat between user & ahli gizi).
"""

import logging

from api.models import ConsultationMessageModel, ConsultationModel

logger = logging.getLogger(__name__)
MAX_CHAT_LENGTH = 4000


class CoachChatService:
    """Chat consultation business logic."""

    @staticmethod
    def _assert_consultation_access(consultation_id, user) -> dict:
        k = ConsultationModel.find_by_id(consultation_id)
        if not k:
            raise ValueError("Consultation not found.")
        if getattr(user, "role", "") != "nutritionist" and str(k.get("user_id")) != str(user.id):
            raise PermissionError("Anda tidak memiliki akses ke ruang konsultasi ini.")
        return k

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
        message = (message or "").strip()
        if not message:
            raise ValueError("Message cannot be empty.")
        if len(message) > MAX_CHAT_LENGTH:
            raise ValueError(f"Pesan terlalu panjang (maks {MAX_CHAT_LENGTH} karakter).")

        k = cls._assert_consultation_access(consultation_id, user)
        if k.get("status") in ("completed", "cancelled"):
            raise ValueError("Konsultasi ini sudah selesai atau dibatalkan.")
        sender = "nutritionist" if getattr(user, "role", "") == "nutritionist" else "user"

        result = ConsultationMessageModel.create(
            {
                "consultation_id": consultation_id,
                "sender": sender,
                "message": message,
            }
        )

        try:
            from channels.layers import get_channel_layer
            from asgiref.sync import async_to_sync
            channel_layer = get_channel_layer()
            if channel_layer:
                async_to_sync(channel_layer.group_send)(
                    f"consultation_{consultation_id}",
                    {
                        "type": "chat_message",
                        "id": result.get("id", ""),
                        "message": message,
                        "sender": sender,
                        "sent_at": result.get("sent_at", ""),
                    },
                )
        except Exception:
            logger.warning("Failed to broadcast chat message via channel layer", exc_info=True)

        return result

    @classmethod
    def delete_chat(cls, message_id, user) -> bool:
        """Delete a chat message (nutritionist or owning patient)."""
        msg = ConsultationMessageModel.find_by_id(message_id)
        if not msg:
            raise ValueError("Chat message not found.")
        cls._assert_consultation_access(msg["consultation_id"], user)
        return ConsultationMessageModel.delete(message_id)
