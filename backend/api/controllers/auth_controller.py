"""
Auth controller: health, readiness, register, login, logout, me, ws-token.
Thin HTTP layer - delegates to AuthService.
"""

import logging
import os

from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from api.services import AuthService, DetectionService
from api.supabase_auth import sign_ws_token
from api.supabase_client import supabase
from api.throttles import LoginAccountRateThrottle, LoginRateThrottle, RegisterRateThrottle

logger = logging.getLogger(__name__)
_SERVER_ERROR = {"error": "Terjadi kesalahan pada server."}


@api_view(["GET"])
@permission_classes([AllowAny])
def health_check(request):
    """Lightweight liveness probe."""
    return Response(
        {
            "status": "ok",
            "service": "Jimamet Medical Nutrition API",
            "version": "2.0.0",
        }
    )


@api_view(["GET"])
@permission_classes([AllowAny])
def readiness_check(request):
    """Readiness probe verifying Supabase reachability, validated_foods cloud table, and YOLO model presence."""
    checks = {"supabase": False, "validated_foods_cloud": False, "yolo_model": False}
    try:
        supabase.select("users", {"select": "id", "limit": "1"})
        checks["supabase"] = True
    except Exception:
        logger.warning("Readiness check failed: Supabase unreachable")

    if checks["supabase"]:
        try:
            supabase.select("validated_foods", {"select": "id", "limit": "1"})
            checks["validated_foods_cloud"] = True
        except Exception:
            logger.warning("Readiness check warning: Supabase table 'validated_foods' missing (SQLite fallback active)")

    checks["yolo_model"] = any(
        os.path.exists(p)
        for p in (
            DetectionService.MODEL_PATH,
            os.path.join(DetectionService.BASE_DIR, "ml_models", "best.pt"),
        )
    )
    ok = checks["supabase"] and checks["yolo_model"]
    return Response(
        {
            "status": "ready" if ok else "degraded",
            "db_mode": "postgres" if supabase.uses_postgres else "rest",
            "checks": checks,
        },
        status=status.HTTP_200_OK if ok else status.HTTP_503_SERVICE_UNAVAILABLE,
    )


@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([RegisterRateThrottle])
def register_user(request):
    """Register user baru — semua data disimpan ke Supabase."""
    if not isinstance(request.data, dict):
        return Response({"error": "Payload JSON tidak valid."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        extra_data = {
            "age": request.data.get("age") or None,
            "weight": request.data.get("weight") or None,
            "height": request.data.get("height") or None,
            "activity_level": request.data.get("activity_level", "moderate"),
        }
        result = AuthService.register(
            username=request.data.get("username", ""),
            email=request.data.get("email", ""),
            password=request.data.get("password", ""),
            full_name=request.data.get("full_name", ""),
            extra_data=extra_data,
        )
        return Response(
            {
                "message": "Registrasi berhasil.",
                "token": result["token"],
                "user": {
                    "id": result["user_id"],
                    "username": result["username"],
                    "email": result["email"],
                    "full_name": result["full_name"],
                },
            },
            status=status.HTTP_201_CREATED,
        )
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("register_user failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([LoginRateThrottle, LoginAccountRateThrottle])
def login_user(request):
    """Login — validasi kredensial dari Supabase."""
    if not isinstance(request.data, dict):
        return Response({"error": "Payload JSON tidak valid."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        result = AuthService.login(
            username=request.data.get("username", ""),
            password=request.data.get("password", ""),
        )
        return Response(result)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_401_UNAUTHORIZED)
    except Exception:
        logger.exception("login_user failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout_user(request):
    """Logout — hapus token dari Supabase dan cache."""
    AuthService.logout(request.user, request.auth or "")
    return Response({"message": "Logout berhasil."})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_current_user(request):
    """Get info user yang sedang login."""
    result = AuthService.get_current_user(request.user)
    return Response(result)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_ws_token(request):
    """Issue a short-lived single-use signed WebSocket ticket bound to the active session token."""
    auth_token = request.auth if isinstance(request.auth, str) else ""
    if not auth_token:
        return Response({"error": "Sesi tidak valid."}, status=status.HTTP_401_UNAUTHORIZED)
    return Response({"ws_token": sign_ws_token(request.user, auth_token=auth_token)})
