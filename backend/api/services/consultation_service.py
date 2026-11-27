"""
Business logic for consultations (referral) management.
"""

import logging

from api.models import ConsultationModel, UserModel

logger = logging.getLogger(__name__)


class ConsultationService:
    """Consultations management business logic."""

    VALID_STATUSES = {"pending", "active", "completed", "cancelled"}

    @staticmethod
    def _resolve_status(row: dict) -> str:
        """
        Normalize consultation status so legacy rows (status='pending' with handled_by set)
        are consistently exposed as 'active' (Sedang Ditangani).
        """
        raw_status = row.get("status") or "pending"
        handled_by = (row.get("handled_by") or "").strip()
        if raw_status == "pending" and handled_by:
            return "active"
        return raw_status

    @classmethod
    def create_consultation(cls, user_id, coach_message: str) -> dict:
        """
        Create a new consultation request.

        Raises ValueError if coach_message is empty.
        """
        if not coach_message:
            raise ValueError("coach_message is required.")

        return ConsultationModel.create(
            {
                "user_id": user_id,
                "coach_message": coach_message,
                "status": "pending",
                "nutritionist_notes": "",
            }
        )

    @classmethod
    def list_consultations(cls, user_id=None) -> list:
        """
        List consultations with patient info.
        If user_id is provided, returns only that user's consultations.
        Otherwise returns all consultations (for nutritionist portal).
        """
        rows = (
            ConsultationModel.find_by_user(user_id)
            if user_id is not None
            else ConsultationModel.find_all()
        )
        result = []
        for r in rows:
            user_row = UserModel.find_by_id(r["user_id"])
            user_info = user_row if user_row else {}
            result.append(
                {
                    "id": r.get("id"),
                    "user_id": r.get("user_id"),
                    "full_name": user_info.get("full_name", "Unknown"),
                    "email": user_info.get("email", ""),
                    "coach_message": r.get("coach_message"),
                    "status": cls._resolve_status(r),
                    "nutritionist_notes": r.get("nutritionist_notes", ""),
                    "handled_by": r.get("handled_by", ""),
                    "created_at": r.get("created_at"),
                }
            )
        return result

    @classmethod
    def update_consultation(cls, consultation_id, data: dict) -> dict:
        """
        Update consultation status and/or notes.

        Raises ValueError if no valid fields provided or status is invalid.
        """
        update_data = {}
        if "status" in data:
            new_status = str(data["status"]).strip()
            if new_status not in cls.VALID_STATUSES:
                raise ValueError(
                    f"Invalid status '{new_status}'. Allowed: {', '.join(sorted(cls.VALID_STATUSES))}."
                )
            update_data["status"] = new_status
        if "nutritionist_notes" in data:
            update_data["nutritionist_notes"] = data["nutritionist_notes"]
        if "handled_by" in data:
            update_data["handled_by"] = data["handled_by"]
        if not update_data:
            raise ValueError("No fields to update.")

        try:
            updated = ConsultationModel.update(consultation_id, update_data)
        except RuntimeError as exc:
            # Backward-compatibility fallback if Supabase still has the legacy CHECK constraint
            # without 'active' before consultation_status_migration.sql is executed.
            err_lower = str(exc).lower()
            if (
                update_data.get("status") == "active"
                and ("check constraint" in err_lower or "consultations_status_check" in err_lower)
            ):
                logger.warning(
                    "Legacy consultations_status_check detected; persisting status='pending' with handled_by for %s. "
                    "Please run backend/sql/consultation_status_migration.sql on Supabase.",
                    consultation_id,
                )
                fallback_payload = {**update_data, "status": "pending"}
                updated = ConsultationModel.update(consultation_id, fallback_payload)
            else:
                raise

        if isinstance(updated, dict) and updated:
            updated = {**updated, "status": cls._resolve_status(updated)}
        return updated

    @classmethod
    def delete_consultation(cls, consultation_id) -> bool:
        """Delete a consultation record."""
        return ConsultationModel.delete(consultation_id)

    @classmethod
    def get_patient_details(cls, consultation_id: str) -> dict:
        """Get patient profile and recent food history for a consultation."""
        from api.supabase_client import supabase

        consultation = ConsultationModel.find_by_id(consultation_id)
        if not consultation:
            raise ValueError("Consultation not found.")

        user_id = consultation["user_id"]

        # Get user profile
        user_row = UserModel.find_by_id(user_id) or {}
        user_row.pop("password", None)

        # Get recent food records (last 50, newest first)
        try:
            food_history = supabase.select("food_records", {
                "user_id": f"eq.{user_id}",
                "order": "recorded_at.desc",
                "limit": "50",
            })
        except Exception:
            food_history = []

        return {
            "consultation": {
                **consultation,
                "status": cls._resolve_status(consultation),
                "handled_by": consultation.get("handled_by", ""),
                "nutritionist_notes": consultation.get("nutritionist_notes", ""),
            },
            "profile": user_row,
            "food_history": food_history,
        }
