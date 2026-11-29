"""Data access layer for the 'images' table."""

from api.supabase_client import supabase


class ImageModel:
    """Data access for the 'images' Supabase table."""

    TABLE = "images"

    @classmethod
    def create(cls, data: dict) -> dict:
        """Insert a new image record."""
        return supabase.insert(cls.TABLE, data)

    @classmethod
    def delete(cls, image_id, user_id) -> bool:
        """Delete an image record owned by user_id."""
        return supabase.delete(cls.TABLE, {"id": image_id, "user_id": user_id})
