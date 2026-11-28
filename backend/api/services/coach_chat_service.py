"""
Business logic for chat konsultasi (live chat between user & ahli gizi).
"""

from api.models import ConsultationMessageModel, ConsultationModel


class CoachChatService:
    """Chat consultation business logic."""

    VALID_DELIVERY_STATUSES = {"delivered", "read"}

    @classmethod
    def list_chat(cls, consultation_id) -> list:
        """List all chat messages for a consultation session."""
        rows = ConsultationMessageModel.find_by_consultation(consultation_id)
        return [{**row, "status": row.get("status") or "sent"} for row in rows]

    @classmethod
    def send_chat(cls, consultation_id, sender: str, message: str) -> dict:
        """
        Send a chat message.

        Raises ValueError on validation failure.
        """
        message = message.strip()
        if not message:
            raise ValueError("Message cannot be empty.")
        if sender not in ("user", "nutritionist"):
            raise ValueError("Sender must be user or nutritionist.")

        # Verify consultation exists and is open
        k = ConsultationModel.find_by_id(consultation_id)
        if not k:
            raise ValueError("Consultation not found.")
        if k.get("status") in ("completed", "cancelled"):
            raise ValueError("Consultation is already closed.")

        created = ConsultationMessageModel.create(
            {
                "consultation_id": consultation_id,
                "sender": sender,
                "message": message,
                "status": "sent",
            }
        )
        if isinstance(created, dict):
            created.setdefault("status", "sent")
        return created

    @classmethod
    def mark_chat_status(
        cls,
        consultation_id,
        reader_role: str,
        new_status: str,
        message_ids: list[str] | None = None,
    ) -> dict:
        """Mark messages from the counterparty as 'delivered' or 'read'."""
        if reader_role not in ("user", "nutritionist"):
            raise ValueError("Reader role must be user or nutritionist.")
        if new_status not in cls.VALID_DELIVERY_STATUSES:
            raise ValueError("Status must be delivered or read.")

        target_sender = "nutritionist" if reader_role == "user" else "user"
        updated = ConsultationMessageModel.mark_status(
            str(consultation_id),
            target_sender,
            new_status,
            message_ids=message_ids,
        )
        return {"updated": len(updated), "status": new_status}

    @classmethod
    def delete_chat(cls, message_id) -> bool:
        """Delete a chat message."""
        return ConsultationMessageModel.delete(message_id)
