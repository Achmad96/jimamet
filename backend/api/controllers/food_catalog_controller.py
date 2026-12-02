"""Controller for validated food catalog search, patient requests, and nutritionist validation."""

import logging

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from api.services.food_catalog_service import FoodCatalogService
from api.throttles import FoodRequestCreateRateThrottle

logger = logging.getLogger(__name__)
_SERVER_ERROR = {"error": "Terjadi kesalahan pada server."}


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def search_food_catalog(request):
    """Search nutritionist-validated foods and curated Indonesian food dataset."""
    try:
        query = request.query_params.get("q", "")
        raw_limit = request.query_params.get("limit", "15")
        try:
            limit = int(raw_limit)
        except (TypeError, ValueError):
            limit = 15
        items = FoodCatalogService.search_catalog(query, limit=limit)
        return Response({"results": items})
    except Exception:
        logger.exception("search_food_catalog failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def food_requests_list_create(request):
    """
    GET: List own food requests (patient) or all food requests/catalog entries (nutritionist).
    POST: Submit a new food validation request (patient) or add a validated food directly (nutritionist).
    """
    if request.method == "GET":
        try:
            status_filter = request.query_params.get("status", "").strip().lower() or None
            counts_only = request.query_params.get("counts_only") in ("1", "true")
            result = FoodCatalogService.list_requests_for_user(
                request.user,
                status_filter=status_filter,
                counts_only=counts_only,
            )
            return Response(result)
        except Exception:
            logger.exception("food_requests_list_create GET failed")
            return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    is_nutritionist = getattr(request.user, "role", "user") == "nutritionist"
    if not is_nutritionist and not FoodRequestCreateRateThrottle().allow_request(request, food_requests_list_create):
        return Response(
            {"error": "Terlalu banyak pengiriman pengajuan makanan. Coba lagi sebentar."},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    if not isinstance(request.data, dict):
        return Response({"error": "Payload JSON tidak valid."}, status=status.HTTP_400_BAD_REQUEST)

    try:
        body = request.data
        if is_nutritionist:
            created = FoodCatalogService.create_nutritionist_entry(request.user, body)
        else:
            created = FoodCatalogService.create_patient_request(request.user, body)
        return Response(created, status=status.HTTP_201_CREATED)
    except PermissionError as e:
        return Response({"error": str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("food_requests_list_create POST failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def food_request_detail(request, item_id):
    """
    PATCH: Nutritionist approves/updates nutrition values or rejects a food request.
    DELETE: Nutritionist deletes any entry, or patient cancels own pending/rejected request.
    """
    if request.method == "PATCH":
        if not isinstance(request.data, dict):
            return Response({"error": "Payload JSON tidak valid."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            body = request.data
            updated = FoodCatalogService.review_or_update_entry(request.user, str(item_id), body)
            return Response(updated)
        except PermissionError as e:
            return Response({"error": str(e)}, status=status.HTTP_403_FORBIDDEN)
        except LookupError as e:
            return Response({"error": str(e)}, status=status.HTTP_404_NOT_FOUND)
        except ValueError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            logger.exception("food_request_detail PATCH failed")
            return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    try:
        FoodCatalogService.delete_entry(request.user, str(item_id))
        return Response({"deleted": True})
    except PermissionError as e:
        return Response({"error": str(e)}, status=status.HTTP_403_FORBIDDEN)
    except LookupError as e:
        return Response({"error": str(e)}, status=status.HTTP_404_NOT_FOUND)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("food_request_detail DELETE failed")
        return Response(_SERVER_ERROR, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
