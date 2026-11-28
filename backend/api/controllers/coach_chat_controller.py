"""
Coach chat controller: chat consultation (live chat between user & nutritionist).
Thin HTTP layer — delegates to CoachChatService.
"""

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from api.services import CoachChatService


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def list_chat(request, consultation_id):
    """Get all chat messages for a consultation session."""
    try:
        rows = CoachChatService.list_chat(consultation_id)
        return Response(rows)
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def send_chat(request, consultation_id):
    """Send a chat message. sender: 'user' or 'nutritionist'."""
    try:
        user_role = getattr(request.user, "role", "user")
        default_sender = "nutritionist" if user_role == "nutritionist" else "user"
        sender = request.data.get("sender", default_sender)
        result = CoachChatService.send_chat(
            consultation_id,
            sender,
            request.data.get("message", ""),
        )
        return Response(result, status=status.HTTP_201_CREATED)
    except ValueError as e:
        error_msg = str(e)
        if "not found" in error_msg:
            return Response({"error": error_msg}, status=status.HTTP_404_NOT_FOUND)
        return Response({"error": error_msg}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def mark_chat_status(request, consultation_id):
    """Mark counterparty messages as delivered or read."""
    try:
        user_role = getattr(request.user, "role", "user")
        reader_role = "nutritionist" if user_role == "nutritionist" else "user"
        new_status = str(request.data.get("status", "read")).strip()
        message_ids = request.data.get("message_ids")
        if message_ids is not None and not isinstance(message_ids, list):
            message_ids = None
        result = CoachChatService.mark_chat_status(
            consultation_id,
            reader_role,
            new_status,
            message_ids=message_ids,
        )
        return Response(result)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def edit_chat(request, chat_id):
    """Edit a chat message within the 15-minute window."""
    try:
        user_role = getattr(request.user, "role", "user")
        editor_role = "nutritionist" if user_role == "nutritionist" else "user"
        result = CoachChatService.edit_chat(
            chat_id,
            editor_role,
            request.data.get("message", ""),
        )
        return Response(result)
    except PermissionError as e:
        return Response({"error": str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ValueError as e:
        error_msg = str(e)
        if "not found" in error_msg.lower():
            return Response({"error": error_msg}, status=status.HTTP_404_NOT_FOUND)
        return Response({"error": error_msg}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def delete_chat(request, chat_id):
    """Delete a chat message."""
    try:
        user_role = getattr(request.user, "role", "user")
        requester_role = "nutritionist" if user_role == "nutritionist" else "user"
        CoachChatService.delete_chat(chat_id, requester_role=requester_role)
        return Response({"message": "Chat deleted successfully."})
    except PermissionError as e:
        return Response({"error": str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ValueError as e:
        error_msg = str(e)
        if "not found" in error_msg.lower():
            return Response({"error": error_msg}, status=status.HTTP_404_NOT_FOUND)
        return Response({"error": error_msg}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
