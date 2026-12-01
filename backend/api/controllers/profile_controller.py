"""
Profile controller: get and update user profile.
Thin HTTP layer, delegates to ProfileService.
"""

import logging

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from api.services import ProfileService
from api.supabase_auth import IsPatientUser

logger = logging.getLogger(__name__)
_SERVER_ERROR = {"error": "Terjadi kesalahan pada server."}


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsPatientUser])
def get_profile(request):
    """Get the current user's profile from Supabase."""
    try:
        result = ProfileService.get_profile(request.user)
        return Response(result)
    except Exception:
        logger.exception("get_profile error")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["PUT", "PATCH"])
@permission_classes([IsAuthenticated, IsPatientUser])
def update_profile(request):
    """Update the current user's profile in Supabase."""
    if not isinstance(request.data, dict):
        return Response({"error": "Payload JSON tidak valid."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        result = ProfileService.update_profile(request.user, request.data, auth_token=request.auth)
        return Response(result)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("update_profile error")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
