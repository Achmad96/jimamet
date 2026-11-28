"""
Analysis controller: food records CRUD + dashboard summary.
Thin HTTP layer — delegates to AnalysisService.
"""

import logging
from datetime import datetime, timedelta, timezone

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from api.services import AnalysisService

logger = logging.getLogger(__name__)
WIB = timezone(timedelta(hours=7))
_SERVER_ERROR = {"error": "Terjadi kesalahan pada server."}


def _parse_pagination(request, default_limit: int = 100, max_limit: int = 200) -> tuple[int, int]:
    try:
        limit = int(request.query_params.get("limit", default_limit))
        offset = int(request.query_params.get("offset", 0))
    except (TypeError, ValueError):
        raise ValueError("Parameter limit dan offset harus berupa angka.")
    return max(1, min(max_limit, limit)), max(0, offset)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def list_food_records(request):
    """List food consumption records for the current user (paginated)."""
    try:
        date_from = request.query_params.get("date_from")
        date_to = request.query_params.get("date_to")
        limit, offset = _parse_pagination(request)
        rows = AnalysisService.list_food_records(
            request.user.id,
            date_from,
            date_to,
            limit=limit,
            offset=offset,
        )
        return Response(rows)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("list_food_records failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def create_food_record(request):
    """Create a new food consumption record."""
    try:
        result = AnalysisService.create_food_record(
            request.user.id,
            request.data,
        )
        return Response(result, status=status.HTTP_201_CREATED)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("create_food_record failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_food_record(request, record_id):
    """Get a single food record."""
    try:
        result = AnalysisService.get_food_record(request.user.id, str(record_id))
        return Response(result)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_404_NOT_FOUND)
    except Exception:
        logger.exception("get_food_record failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def delete_food_record(request, record_id):
    """Delete a food record."""
    try:
        AnalysisService.delete_food_record(request.user.id, str(record_id))
        return Response({"message": "Record deleted."}, status=status.HTTP_204_NO_CONTENT)
    except Exception:
        logger.exception("delete_food_record failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def dashboard_summary(request):
    """Get daily nutrition summary for dashboard."""
    try:
        default_wib_date = datetime.now(WIB).strftime("%Y-%m-%d")
        target_date = request.query_params.get("date") or default_wib_date
        result = AnalysisService.get_dashboard_summary(
            request.user.id,
            target_date,
        )
        return Response(result)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("dashboard_summary failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
