"""
Consultation controller: consultation (referral) management.
Thin HTTP layer — delegates to ConsultationService.
"""

import logging

from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from api.services import ConsultationService
from api.supabase_auth import IsPatientUser
from api.throttles import ConsultationCreateRateThrottle

logger = logging.getLogger(__name__)
_SERVER_ERROR = {"error": "Terjadi kesalahan pada server."}


@api_view(["POST"])
@permission_classes([IsAuthenticated, IsPatientUser])
@throttle_classes([ConsultationCreateRateThrottle])
def create_consultation(request):
    """User (CoachBot) creates a consultation request to nutritionist."""
    if not isinstance(request.data, dict):
        return Response({"error": "Payload JSON tidak valid."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        result = ConsultationService.create_consultation(
            request.user.id,
            request.data.get("coach_message", ""),
        )
        return Response(result, status=status.HTTP_201_CREATED)
    except ValueError as e:
        error_msg = str(e)
        if "not found" in error_msg.lower():
            return Response({"error": error_msg}, status=status.HTTP_404_NOT_FOUND)
        return Response({"error": error_msg}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("create_consultation failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def list_consultations(request):
    """List consultations (all for nutritionists, own only for patients)."""
    try:
        result = ConsultationService.list_consultations(request.user)
        return Response(result)
    except Exception:
        logger.exception("list_consultations failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def update_consultation(request, consultation_id):
    """Nutritionist updates consultation status & notes."""
    if not isinstance(request.data, dict):
        return Response({"error": "Payload JSON tidak valid."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        if getattr(request.user, "role", "user") != "nutritionist":
            return Response(
                {"error": "Hanya ahli gizi yang berwenang memperbarui status dan catatan konsultasi."},
                status=status.HTTP_403_FORBIDDEN,
            )
        result = ConsultationService.update_consultation(
            str(consultation_id),
            request.data,
            request.user,
        )
        return Response(result)
    except PermissionError as e:
        return Response({"error": str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ValueError as e:
        error_msg = str(e)
        if "not found" in error_msg.lower():
            return Response({"error": error_msg}, status=status.HTTP_404_NOT_FOUND)
        return Response({"error": error_msg}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("update_consultation failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def delete_consultation(request, consultation_id):
    """Nutritionist or patient owner deletes a consultation session."""
    try:
        ConsultationService.delete_consultation(str(consultation_id), request.user)
        return Response({"message": "Consultation deleted successfully."})
    except PermissionError as e:
        return Response({"error": str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_404_NOT_FOUND)
    except Exception:
        logger.exception("delete_consultation failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_patient_details(request, consultation_id):
    """Nutritionist or patient owner gets patient profile and food history for a consultation."""
    try:
        result = ConsultationService.get_patient_details(str(consultation_id), request.user)
        return Response(result)
    except PermissionError as e:
        return Response({"error": str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_404_NOT_FOUND)
    except Exception:
        logger.exception("get_patient_details failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
