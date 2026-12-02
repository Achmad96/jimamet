"""Data access layer for the 'coach_messages' table."""

from datetime import datetime, timezone

from api.supabase_client import supabase


def _parse_sent_at(value) -> float:
    """Parse ISO-8601 timestamp into UTC epoch seconds for deterministic sorting."""
    if not value:
        return 0.0
    if isinstance(value, datetime):
        dt = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except ValueError:
        return 0.0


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
        ordered = list(reversed(rows))
        # Deterministic tie-breaker: when a user prompt and AI reply share an identical
        # DB timestamp (e.g. legacy batch inserts), the user message always precedes the AI reply.
        ordered.sort(
            key=lambda row: (
                _parse_sent_at(row.get("sent_at")),
                0 if row.get("sender") == "user" else 1,
            )
        )
        return ordered

    @classmethod
    def create_many(cls, rows: list[dict]) -> list:
        """Insert multiple chat messages in a single request."""
        return supabase.insert_many(cls.TABLE, rows)
