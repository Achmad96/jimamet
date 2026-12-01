"""Data access layer for the 'images' table."""

from api.supabase_client import supabase


class ImageModel:
    """Data access for the 'images' Supabase table."""

    TABLE = "images"

    @classmethod
    def find_by_id_and_user(cls, image_id, user_id) -> dict | None:
        """Find an image record owned by user_id."""
        rows = supabase.select(cls.TABLE, {"id": f"eq.{image_id}", "user_id": f"eq.{user_id}"})
        return rows[0] if rows else None

    @classmethod
    def create(cls, data: dict) -> dict:
        """Insert a new image record."""
        return supabase.insert(cls.TABLE, data)

    @classmethod
    def delete(cls, image_id, user_id) -> bool:
        """Delete an image record owned by user_id."""
        return supabase.delete(cls.TABLE, {"id": image_id, "user_id": user_id})
