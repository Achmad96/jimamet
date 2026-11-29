"""Data access layer for the 'consultation_messages' table."""

from api.supabase_client import supabase


class ConsultationMessageModel:
    """Data access for the 'consultation_messages' Supabase table."""

    TABLE = "consultation_messages"

    @classmethod
    def find_by_consultation(cls, consultation_id, limit: int = 200) -> list:
        """Find the latest chat messages for a consultation session in chronological order."""
        # Query newest rows first so long consultations never drop recent messages
        rows = supabase.select(
            cls.TABLE,
            {
                "consultation_id": f"eq.{consultation_id}",
                "order": "sent_at.desc",
                "limit": str(limit),
            },
        )
        return list(reversed(rows))

    @classmethod
    def create(cls, data: dict) -> dict:
        """Insert a new chat message."""
        return supabase.insert(cls.TABLE, data)

    @classmethod
    def find_by_id(cls, message_id) -> dict | None:
        """Find a single chat message by id."""
        rows = supabase.select(cls.TABLE, {"id": f"eq.{message_id}"})
        return rows[0] if rows else None

    @classmethod
    def delete(cls, message_id) -> bool:
        """Delete a chat message by id."""
        return supabase.delete(cls.TABLE, {"id": message_id})
