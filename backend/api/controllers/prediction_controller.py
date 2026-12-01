"""
Prediction controller: NutriCoach AI chat.
Thin HTTP layer — delegates to PredictionService.
"""

import logging

from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from api.services import PredictionService
from api.supabase_auth import IsPatientUser
from api.throttles import CoachChatRateThrottle

logger = logging.getLogger(__name__)
_SERVER_ERROR = {"error": "Terjadi kesalahan pada server."}


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsPatientUser])
def list_sessions(request):
    """List AI chat sessions for current user (paginated)."""
    try:
        try:
            limit = max(1, min(100, int(request.query_params.get("limit", 50))))
            offset = max(0, int(request.query_params.get("offset", 0)))
        except (TypeError, ValueError):
            return Response({"error": "Parameter limit dan offset harus berupa angka."}, status=status.HTTP_400_BAD_REQUEST)
        result = PredictionService.list_sessions(request.user.id, limit=limit, offset=offset)
        return Response(result)
    except Exception:
        logger.exception("list_sessions error")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["POST"])
@permission_classes([IsAuthenticated, IsPatientUser])
def create_session(request):
    """Create a new AI chat session."""
    if not isinstance(request.data, dict):
        return Response({"error": "Payload JSON tidak valid."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        raw_title = request.data.get("title")
        title = (raw_title.strip()[:100] if isinstance(raw_title, str) else "") or "Sesi NutriCoach"
        logger.info("create_session: user_id=%s", request.user.id)
        result = PredictionService.create_session(request.user.id, title)
        return Response(result, status=status.HTTP_201_CREATED)
    except Exception:
        logger.exception("create_session error")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsPatientUser])
def get_session(request, session_id):
    """Get session details and messages."""
    try:
        result = PredictionService.get_session(request.user.id, str(session_id))
        return Response(result)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_404_NOT_FOUND)
    except Exception:
        logger.exception("get_session error")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated, IsPatientUser])
def delete_session(request, session_id):
    """Delete an AI chat session."""
    try:
        PredictionService.delete_session(request.user.id, str(session_id))
        return Response({"message": "Session deleted."})
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_404_NOT_FOUND)
    except Exception:
        logger.exception("delete_session error")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["POST"])
@permission_classes([IsAuthenticated, IsPatientUser])
@throttle_classes([CoachChatRateThrottle])
def coachbot_chat(request, session_id):
    """Endpoint untuk ngobrol dengan NutriCoach AI."""
    if not isinstance(request.data, dict):
        return Response({"error": "Payload JSON tidak valid."}, status=status.HTTP_400_BAD_REQUEST)
    raw_msg = request.data.get("message", "")
    if raw_msg is not None and not isinstance(raw_msg, str):
        return Response({"error": "Pesan harus berupa teks."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        result = PredictionService.chat(
            request.user.id,
            str(session_id),
            raw_msg or "",
        )
        return Response(result)
    except ValueError as e:
        err_msg = str(e)
        code = status.HTTP_404_NOT_FOUND if "not found" in err_msg.lower() else status.HTTP_400_BAD_REQUEST
        return Response({"error": err_msg}, status=code)
    except RuntimeError:
        logger.exception("coachbot_chat AI provider unavailable")
        return Response(
            {"error": "Layanan AI sedang sibuk. Silakan coba beberapa saat lagi."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    except Exception:
        logger.exception("coachbot_chat error")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
