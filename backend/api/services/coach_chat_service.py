"""
Business logic for chat konsultasi (live chat between user & ahli gizi).
"""

from datetime import datetime, timezone
from api.models import ConsultationMessageModel, ConsultationModel


class CoachChatService:
    """Chat consultation business logic."""

    VALID_DELIVERY_STATUSES = {"delivered", "read"}
    EDIT_WINDOW_SECONDS = 15 * 60

    @staticmethod
    def _parse_iso_datetime(iso_str: str) -> datetime | None:
        if not iso_str:
            return None
        try:
            normalized = str(iso_str).replace("Z", "+00:00")
            dt = datetime.fromisoformat(normalized)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt
        except ValueError:
            return None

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
    def edit_chat(cls, message_id: str, editor_role: str, new_message: str) -> dict:
        """
        Edit an existing chat message within 15 minutes of sending.

        Raises PermissionError if sender mismatches, ValueError on validation/expiry.
        """
        cleaned = (new_message or "").strip()
        if not cleaned:
            raise ValueError("Message cannot be empty.")
        if editor_role not in ("user", "nutritionist"):
            raise ValueError("Editor role must be user or nutritionist.")

        msg = ConsultationMessageModel.find_by_id(message_id)
        if not msg:
            raise ValueError("Message not found.")
        if msg.get("sender") != editor_role:
            raise PermissionError("Anda hanya dapat mengedit pesan Anda sendiri.")

        consultation = ConsultationModel.find_by_id(msg.get("consultation_id"))
        if consultation and consultation.get("status") in ("completed", "cancelled"):
            raise ValueError("Consultation is already closed.")

        sent_dt = cls._parse_iso_datetime(msg.get("sent_at", ""))
        if sent_dt is not None:
            elapsed = (datetime.now(timezone.utc) - sent_dt).total_seconds()
            if elapsed > cls.EDIT_WINDOW_SECONDS:
                raise ValueError("Pesan hanya dapat diedit dalam 15 menit setelah dikirim.")

        edited_at = datetime.now(timezone.utc).isoformat()
        updated = ConsultationMessageModel.update_message(message_id, cleaned, edited_at)
        if isinstance(updated, dict):
            updated.setdefault("status", msg.get("status") or "sent")
            updated.setdefault("edited_at", edited_at)
        return updated

    @classmethod
    def delete_chat(cls, message_id, requester_role: str | None = None) -> bool:
        """Delete a chat message (verifying sender & open consultation when requester_role is given)."""
        if requester_role is not None:
            msg = ConsultationMessageModel.find_by_id(message_id)
            if not msg:
                raise ValueError("Message not found.")
            if msg.get("sender") != requester_role:
                raise PermissionError("Anda hanya dapat menghapus pesan Anda sendiri.")
            consultation = ConsultationModel.find_by_id(msg.get("consultation_id"))
            if consultation and consultation.get("status") in ("completed", "cancelled"):
                raise ValueError("Consultation is already closed.")
        return ConsultationMessageModel.delete(message_id)
