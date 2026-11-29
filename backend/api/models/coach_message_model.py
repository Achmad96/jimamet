"""Data access layer for the 'coach_messages' table."""

from api.supabase_client import supabase


class CoachMessageModel:
    """Data access for the 'coach_messages' Supabase table."""

    TABLE = "coach_messages"

    @classmethod
    def find_by_session(cls, session_id, limit: int = 200) -> list:
        """Find the latest chat messages for a coach session in chronological order."""
        # Query newest rows first so sessions with >200 messages never drop recent turns
        rows = supabase.select(
            cls.TABLE,
            {
                "session_id": f"eq.{session_id}",
                "order": "sent_at.desc",
                "limit": str(limit),
            },
        )
        return list(reversed(rows))

    @classmethod
    def create_many(cls, rows: list[dict]) -> list:
        """Insert multiple chat messages in a single request."""
        return supabase.insert_many(cls.TABLE, rows)
