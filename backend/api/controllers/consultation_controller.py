"""
Consultation controller: consultation (referral) management.
Thin HTTP layer — delegates to ConsultationService.
"""

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from api.services import ConsultationService


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def create_consultation(request):
    """User (CoachBot) creates a consultation request to nutritionist."""
    try:
        result = ConsultationService.create_consultation(
            request.user.id,
            request.data.get("coach_message", ""),
        )
        return Response(result, status=status.HTTP_201_CREATED)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def list_consultations(request):
    """
    List consultations:
    - Nutritionist sees all incoming patient consultations.
    - Regular user sees only their own consultations.
    """
    try:
        is_nutritionist = getattr(request.user, "role", "user") == "nutritionist"
        user_filter = None if is_nutritionist else request.user.id
        result = ConsultationService.list_consultations(user_id=user_filter)
        return Response(result)
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def update_consultation(request, consultation_id):
    """Nutritionist updates consultation status & clinical notes."""
    try:
        if getattr(request.user, "role", "user") != "nutritionist":
            return Response(
                {"error": "Hanya ahli gizi yang berwenang memperbarui status dan catatan konsultasi."},
                status=status.HTTP_403_FORBIDDEN,
            )
        result = ConsultationService.update_consultation(
            consultation_id,
            request.data,
        )
        return Response(result)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def delete_consultation(request, consultation_id):
    """Nutritionist deletes a consultation session."""
    try:
        if getattr(request.user, "role", "user") != "nutritionist":
            return Response(
                {"error": "Hanya ahli gizi yang berwenang menghapus konsultasi."},
                status=status.HTTP_403_FORBIDDEN,
            )
        ConsultationService.delete_consultation(consultation_id)
        return Response({"message": "Consultation deleted successfully."})
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_patient_details(request, consultation_id):
    """Nutritionist gets patient profile and food history for a consultation."""
    try:
        if getattr(request.user, "role", "user") != "nutritionist":
            return Response(
                {"error": "Hanya ahli gizi yang berwenang mengakses detail klinis pasien."},
                status=status.HTTP_403_FORBIDDEN,
            )
        result = ConsultationService.get_patient_details(consultation_id)
        return Response(result)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_404_NOT_FOUND)
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
