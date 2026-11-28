"""
WebSocket consumer for real-time consultation chat and low-latency food detection.
Uses Django Channels with in-memory channel layer.
"""

import asyncio
import json
import logging
from asgiref.sync import sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from api.models import ConsultationModel
from api.services.detection_service import DetectionService
from api.supabase_auth import authenticate_ws_query

logger = logging.getLogger(__name__)


class ConsultationChatConsumer(AsyncWebsocketConsumer):
    """
    Authenticated WebSocket consumer for consultation chat rooms.
    URL: ws://localhost:8000/ws/consultation/<consultation_id>/?ws_token=<ticket> (or ?token=<token>)
    """

    async def connect(self):
        self.room_group_name = None
        self.consultation_id = self.scope["url_route"]["kwargs"]["consultation_id"]
        self.ws_user = await sync_to_async(authenticate_ws_query)(self.scope.get("query_string", b""))
        if not self.ws_user:
            await self.close(code=4401)
            return

        if self.ws_user["role"] != "nutritionist":
            consultation = await sync_to_async(ConsultationModel.find_by_id)(self.consultation_id)
            if not consultation or str(consultation.get("user_id")) != str(self.ws_user["id"]):
                await self.close(code=4403)
                return

        self.room_group_name = f"consultation_{self.consultation_id}"
        await self.channel_layer.group_add(
            self.room_group_name,
            self.channel_name,
        )
        await self.accept()
        logger.info("WebSocket connected: %s", self.room_group_name)

    async def disconnect(self, close_code):
        if self.room_group_name:
            await self.channel_layer.group_discard(
                self.room_group_name,
                self.channel_name,
            )
            logger.info("WebSocket disconnected: %s", self.room_group_name)

    async def receive(self, text_data):
        """Receive message from authenticated WebSocket client and broadcast to room."""
        if not text_data or len(text_data) > 16384:
            await self.send(text_data=json.dumps({"type": "error", "error": "Payload terlalu besar."}))
            return
        try:
            data = json.loads(text_data)
        except json.JSONDecodeError:
            await self.send(text_data=json.dumps({"type": "error", "error": "Format pesan tidak valid."}))
            return
        if not isinstance(data, dict):
            return
        message = str(data.get("message", "")).strip()
        if not message or len(message) > 4000:
            return
        sender = "nutritionist" if self.ws_user["role"] == "nutritionist" else "user"

        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "chat_message",
                "message": message,
                "sender": sender,
                "sent_at": str(data.get("sent_at", ""))[:64],
                "id": str(data.get("id", ""))[:64],
            },
        )

    async def chat_message(self, event):
        """Receive message from room group and send to WebSocket client."""
        await self.send(text_data=json.dumps({
            "type": "chat_message",
            "id": event.get("id", ""),
            "message": event["message"],
            "sender": event["sender"],
            "sent_at": event["sent_at"],
        }))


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
        self._in_flight = False
        self.ws_user = await sync_to_async(authenticate_ws_query)(self.scope.get("query_string", b""))
        if not self.ws_user:
            await self.close(code=4401)
            return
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
                if len(bytes_data) > 5 * 1024 * 1024:
                    await self.send(text_data=json.dumps({"status": "error", "message": "Frame terlalu besar (maks 5MB)"}))
                    return
                image_input = bytes_data
            elif text_data is not None:
                if len(text_data) > 7 * 1024 * 1024:
                    await self.send(text_data=json.dumps({"status": "error", "message": "Payload frame terlalu besar"}))
                    return
                data = json.loads(text_data)
                # Client heartbeat or ping
                if data.get("type") == "ping":
                    await self.send(text_data=json.dumps({"type": "pong", "ts": data.get("ts")}))
                    return

                image_input = data.get("frame") or data.get("image")
                ts = data.get("ts")
                conf = max(0.05, min(0.95, float(data.get("conf", 0.35))))
                imgsz = max(160, min(640, int(data.get("imgsz", 320))))
                fast_mode = bool(data.get("fast", True))

            if not image_input:
                await self.send(text_data=json.dumps({"status": "error", "message": "No frame received"}))
                return

            # Drop overlapping frames on the same socket to prevent thread-pool starvation
            if self._in_flight:
                await self.send(text_data=json.dumps({"status": "busy", "ts": ts}))
                return

            self._in_flight = True
            try:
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
            finally:
                self._in_flight = False

            if ts is not None:
                result["ts"] = ts

            await self.send(text_data=json.dumps(result))

        except (ValueError, json.JSONDecodeError) as e:
            await self.send(text_data=json.dumps({
                "status": "error",
                "message": str(e),
                "ts": ts,
            }))
        except Exception:
            logger.exception("DetectionStream error")
            await self.send(text_data=json.dumps({
                "status": "error",
                "message": "Gagal memproses frame gambar.",
                "ts": ts,
            }))
