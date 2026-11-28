"""
WebSocket consumer for real-time consultation chat and low-latency food detection.
Uses Django Channels with in-memory channel layer.
"""

import asyncio
import json
import logging
from urllib.parse import parse_qs
from channels.generic.websocket import AsyncWebsocketConsumer
from api.services.detection_service import DetectionService

logger = logging.getLogger(__name__)


class ConsultationChatConsumer(AsyncWebsocketConsumer):
    """
    WebSocket consumer for consultation chat rooms.
    URL: ws://localhost:8000/ws/consultation/<consultation_id>/?role=user|nutritionist

    Supports:
    - chat_message (with status: sent | delivered | read and client_temp_id)
    - message_status / messages_read / messages_delivered
    - consultation_update
    """

    # Tracks active connected roles per room: { room_group_name: { channel_name: role } }
    _room_roles: dict[str, dict[str, str]] = {}

    def _parse_role(self) -> str | None:
        raw_qs = self.scope.get("query_string", b"")
        if isinstance(raw_qs, bytes):
            raw_qs = raw_qs.decode("utf-8", errors="ignore")
        params = parse_qs(raw_qs)
        role = (params.get("role") or [None])[0]
        return role if role in ("user", "nutritionist") else None

    async def connect(self):
        self.consultation_id = self.scope["url_route"]["kwargs"]["consultation_id"]
        self.room_group_name = f"consultation_{self.consultation_id}"
        self.role = self._parse_role()

        # Join room group
        await self.channel_layer.group_add(
            self.room_group_name,
            self.channel_name,
        )
        if self.role:
            self._room_roles.setdefault(self.room_group_name, {})[self.channel_name] = self.role
        await self.accept()
        logger.info("WebSocket connected: %s (role=%s)", self.room_group_name, self.role)

    async def disconnect(self, close_code):
        # Remove presence and leave room group
        room_map = self._room_roles.get(self.room_group_name)
        if room_map and self.channel_name in room_map:
            del room_map[self.channel_name]
            if not room_map:
                self._room_roles.pop(self.room_group_name, None)

        await self.channel_layer.group_discard(
            self.room_group_name,
            self.channel_name,
        )
        logger.info("WebSocket disconnected: %s", self.room_group_name)

    async def receive(self, text_data):
        """Receive message, status update, or consultation update and broadcast to room."""
        data = json.loads(text_data)
        msg_type = data.get("type", "chat_message")

        if msg_type == "consultation_update":
            await self.channel_layer.group_send(
                self.room_group_name,
                {
                    "type": "consultation_update",
                    "status": data.get("status", ""),
                    "handled_by": data.get("handled_by", ""),
                    "nutritionist_notes": data.get("nutritionist_notes"),
                },
            )
            return

        if msg_type == "chat_edited":
            await self.channel_layer.group_send(
                self.room_group_name,
                {
                    "type": "chat_edited",
                    "id": data.get("id", ""),
                    "message": data.get("message", ""),
                    "edited_at": data.get("edited_at", ""),
                    "sender": data.get("sender", self.role or ""),
                },
            )
            return

        if msg_type == "chat_deleted":
            await self.channel_layer.group_send(
                self.room_group_name,
                {
                    "type": "chat_deleted",
                    "id": data.get("id", ""),
                    "sender": data.get("sender", self.role or ""),
                },
            )
            return

        if msg_type in ("messages_read", "messages_delivered", "message_status"):
            actor = data.get("reader") or data.get("receiver") or data.get("actor") or self.role
            if actor not in ("user", "nutritionist"):
                return
            if msg_type == "messages_read":
                new_status = "read"
            elif msg_type == "messages_delivered":
                new_status = "delivered"
            else:
                new_status = data.get("status", "read")
            if new_status not in ("delivered", "read"):
                return

            target_sender = "nutritionist" if actor == "user" else "user"
            await self.channel_layer.group_send(
                self.room_group_name,
                {
                    "type": "message_status",
                    "status": new_status,
                    "actor": actor,
                    "target_sender": target_sender,
                    "message_ids": data.get("message_ids") or [],
                },
            )
            return

        sender = data.get("sender", "user")
        other_role = "nutritionist" if sender == "user" else "user"
        room_roles = self._room_roles.get(self.room_group_name, {})
        other_online = other_role in room_roles.values()
        initial_status = data.get("status", "sent")
        if initial_status in ("pending", "sent") and other_online:
            initial_status = "delivered"

        # Broadcast chat message to room group
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "chat_message",
                "message": data.get("message", ""),
                "sender": sender,
                "sent_at": data.get("sent_at", ""),
                "id": data.get("id", ""),
                "client_temp_id": data.get("client_temp_id", ""),
                "status": initial_status,
            },
        )

    async def chat_message(self, event):
        """Receive message from room group and send to WebSocket client."""
        await self.send(
            text_data=json.dumps(
                {
                    "type": "chat_message",
                    "id": event.get("id", ""),
                    "client_temp_id": event.get("client_temp_id", ""),
                    "message": event["message"],
                    "sender": event["sender"],
                    "sent_at": event["sent_at"],
                    "status": event.get("status", "sent"),
                }
            )
        )

    async def message_status(self, event):
        """Broadcast message delivery/read receipt updates to WebSocket clients."""
        await self.send(
            text_data=json.dumps(
                {
                    "type": "message_status",
                    "status": event.get("status", "read"),
                    "actor": event.get("actor", ""),
                    "target_sender": event.get("target_sender", ""),
                    "message_ids": event.get("message_ids", []),
                }
            )
        )

    async def chat_edited(self, event):
        """Broadcast edited message update to WebSocket clients."""
        await self.send(
            text_data=json.dumps(
                {
                    "type": "chat_edited",
                    "id": event.get("id", ""),
                    "message": event.get("message", ""),
                    "edited_at": event.get("edited_at", ""),
                    "sender": event.get("sender", ""),
                }
            )
        )

    async def chat_deleted(self, event):
        """Broadcast message deletion to WebSocket clients."""
        await self.send(
            text_data=json.dumps(
                {
                    "type": "chat_deleted",
                    "id": event.get("id", ""),
                    "sender": event.get("sender", ""),
                }
            )
        )

    async def consultation_update(self, event):
        """Broadcast consultation status/notes changes to WebSocket clients."""
        payload = {
            "type": "consultation_update",
            "status": event.get("status", ""),
            "handled_by": event.get("handled_by", ""),
        }
        if event.get("nutritionist_notes") is not None:
            payload["nutritionist_notes"] = event["nutritionist_notes"]
        await self.send(text_data=json.dumps(payload))


class DetectionStreamConsumer(AsyncWebsocketConsumer):
    """
    Ultra-low latency WebSocket stream consumer for real-time food detection
    from live camera feeds or video playback.

    Accepts:
      - JSON text: {"frame": "<base64>", "ts": 123456789, "conf": 0.25, "imgsz": 320}
      - Binary bytes: raw JPEG frame buffer

    Returns JSON:
      {
        "status": "success",
        "detections": [...],
        "inference_ms": 85.4,
        "ts": 123456789,
        "width": 640,
        "height": 480
      }
    """

    async def connect(self):
        await self.accept()
        logger.info("DetectionStreamConsumer connected")

    async def disconnect(self, close_code):
        logger.info("DetectionStreamConsumer disconnected (%s)", close_code)

    async def receive(self, text_data=None, bytes_data=None):
        ts = None
        conf = 0.35
        imgsz = 320
        fast_mode = True
        image_input = None

        try:
            if bytes_data is not None:
                image_input = bytes_data
            elif text_data is not None:
                data = json.loads(text_data)
                # Client heartbeat or ping
                if data.get("type") == "ping":
                    await self.send(text_data=json.dumps({"type": "pong", "ts": data.get("ts")}))
                    return

                image_input = data.get("frame") or data.get("image")
                ts = data.get("ts")
                conf = float(data.get("conf", 0.35))
                imgsz = int(data.get("imgsz", 320))
                fast_mode = bool(data.get("fast", True))

            if not image_input:
                await self.send(text_data=json.dumps({"status": "error", "message": "No frame received"}))
                return

            loop = asyncio.get_running_loop()
            result = await loop.run_in_executor(
                None,
                DetectionService.detect_frame,
                image_input,
                imgsz,
                conf,
                0.45,
                fast_mode,
            )

            if ts is not None:
                result["ts"] = ts

            await self.send(text_data=json.dumps(result))

        except Exception as e:
            logger.error("DetectionStream error: %s", e)
            await self.send(
                text_data=json.dumps(
                    {
                        "status": "error",
                        "message": str(e),
                        "ts": ts,
                    }
                )
            )
