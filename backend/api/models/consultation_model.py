"""Data access layer for the 'consultations' table."""

from api.supabase_client import supabase


class ConsultationModel:
    """Data access for the 'consultations' Supabase table."""

    TABLE = "consultations"

    @classmethod
    def find_all(cls, open_limit: int = 500, closed_limit: int = 200) -> list:
        """
        Fetch all active/waiting ('pending') consultations plus recent closed ones
        so active patients are never pushed out by completed history.
        """
        open_rows = supabase.select(
            cls.TABLE,
            {
                "select": "*,users(full_name,email)",
                "status": "eq.pending",
                "order": "created_at.desc",
                "limit": str(open_limit),
            },
        )
        closed_rows = supabase.select(
            cls.TABLE,
            {
                "select": "*,users(full_name,email)",
                "status": "in.(completed,cancelled)",
                "order": "created_at.desc",
                "limit": str(closed_limit),
            },
        )
        combined = open_rows + closed_rows
        combined.sort(key=lambda r: r.get("created_at") or "", reverse=True)
        return combined

    @classmethod
    def find_by_id(cls, consultation_id) -> dict | None:
        """Find a consultation by id."""
        rows = supabase.select(cls.TABLE, {"id": f"eq.{consultation_id}"})
        return rows[0] if rows else None

    @classmethod
    def find_by_user(cls, user_id, limit: int = 50) -> list:
        """Find consultation records for a specific user with joined patient info."""
        return supabase.select(
            cls.TABLE,
            {
                "user_id": f"eq.{user_id}",
                "select": "*,users(full_name,email)",
                "order": "created_at.desc",
                "limit": str(limit),
            },
        )

    @classmethod
    def create(cls, data: dict) -> dict:
        """Insert a new consultation record."""
        return supabase.insert(cls.TABLE, data)

    @classmethod
    def claim_if_unclaimed(cls, consultation_id, data: dict) -> dict:
        """Atomically claim a consultation only if handled_by is still empty or null."""
        resp = supabase._session.patch(
            supabase._url(cls.TABLE),
            params={
                "id": f"eq.{consultation_id}",
                "or": "(handled_by.is.null,handled_by.eq.)",
            },
            json=data,
            timeout=10,
        )
        supabase._handle_response(resp, "UPDATE", cls.TABLE)
        rows = resp.json()
        return rows[0] if isinstance(rows, list) and rows else {}

    @classmethod
    def update(cls, consultation_id, data: dict) -> dict:
        """Update a consultation record by id."""
        return supabase.update(cls.TABLE, {"id": consultation_id}, data)

    @classmethod
    def delete(cls, consultation_id) -> bool:
        """Delete a consultation record by id."""
        return supabase.delete(cls.TABLE, {"id": consultation_id})
