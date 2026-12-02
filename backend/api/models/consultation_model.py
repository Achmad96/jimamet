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
                "status": "in.(pending,active)",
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
    def find_by_user(cls, user_id, limit: int = 50, order: str = "created_at.desc") -> list:
        """Find consultation records for a specific user with joined patient info."""
        return supabase.select(
            cls.TABLE,
            {
                "user_id": f"eq.{user_id}",
                "select": "*,users(full_name,email)",
                "order": order,
                "limit": str(limit),
            },
        )

    @classmethod
    def create(cls, data: dict) -> dict:
        """Insert a new consultation record."""
        return supabase.insert(cls.TABLE, data)

    @classmethod
    def _unclaimed_params(cls, consultation_id, *, include_handler_id: bool = True) -> dict:
        params = {
            "id": f"eq.{consultation_id}",
            "or": "(handled_by.is.null,handled_by.eq.)",
        }
        if include_handler_id:
            params["handled_by_id"] = "is.null"
        return params

    @classmethod
    def _owned_params(
        cls,
        consultation_id,
        *,
        owner_id: str = "",
        owner_name: str = "",
        user_id: str = "",
        include_handler_id: bool = True,
    ) -> dict:
        params = {"id": f"eq.{consultation_id}"}
        if user_id:
            params["user_id"] = f"eq.{user_id}"
            return params
        if owner_id and include_handler_id:
            params["handled_by_id"] = f"eq.{owner_id}"
            return params
        if owner_name:
            params["handled_by"] = f"eq.{owner_name}"
            if include_handler_id:
                params["handled_by_id"] = "is.null"
            return params
        raise ValueError("Refusing ownership-scoped consultation query without owner predicate.")

    @classmethod
    def claim_if_unclaimed(cls, consultation_id, data: dict, *, include_handler_id: bool = True) -> dict:
        """Atomically claim/update an unclaimed consultation only if no handler has claimed it."""
        return supabase.update_where(
            cls.TABLE,
            cls._unclaimed_params(consultation_id, include_handler_id=include_handler_id),
            data,
        )

    @classmethod
    def update_if_owned(
        cls,
        consultation_id,
        data: dict,
        *,
        owner_id: str = "",
        owner_name: str = "",
        include_handler_id: bool = True,
    ) -> dict:
        """Atomically update a consultation only if the row is still owned by the caller."""
        return supabase.update_where(
            cls.TABLE,
            cls._owned_params(
                consultation_id,
                owner_id=owner_id,
                owner_name=owner_name,
                include_handler_id=include_handler_id,
            ),
            data,
        )

    @classmethod
    def delete_if_unclaimed(cls, consultation_id, *, include_handler_id: bool = True) -> bool:
        """Atomically delete an unclaimed consultation only if still unclaimed."""
        return supabase.delete_where(
            cls.TABLE,
            cls._unclaimed_params(consultation_id, include_handler_id=include_handler_id),
        )

    @classmethod
    def delete_if_owned(
        cls,
        consultation_id,
        *,
        owner_id: str = "",
        owner_name: str = "",
        user_id: str = "",
        include_handler_id: bool = True,
    ) -> bool:
        """Atomically delete a consultation only if still owned by the calling patient or nutritionist."""
        return supabase.delete_where(
            cls.TABLE,
            cls._owned_params(
                consultation_id,
                owner_id=owner_id,
                owner_name=owner_name,
                user_id=user_id,
                include_handler_id=include_handler_id,
            ),
        )
