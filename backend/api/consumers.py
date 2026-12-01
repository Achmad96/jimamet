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
from api.supabase_client import supabase

logger = logging.getLogger(__name__)


def _nutritionist_can_access_ws(consultation: dict, nutritionist_id: str) -> bool:
    """Allow unclaimed consultations or those owned by this nutritionist (UUID first, legacy name fallback)."""
    existing_id = str(consultation.get("handled_by_id") or "").strip()
    if existing_id:
        return existing_id == str(nutritionist_id).strip()
    existing_handler = (consultation.get("handled_by") or "").strip()
    if not existing_handler:
        return True
    rows = supabase.select("nutritionists", {"id": f"eq.{nutritionist_id}", "select": "full_name,username"})
    if not rows:
        return False
    doc = rows[0]
    doctor_name = (doc.get("full_name") or doc.get("username") or "").strip()
    return doctor_name == existing_handler


class ConsultationChatConsumer(AsyncWebsocketConsumer):
    """
    Authenticated WebSocket consumer for consultation chat rooms.
    URL: ws://localhost:8000/ws/consultation/<consultation_id>/?ws_token=<ticket>
    """

    async def connect(self):
        self.room_group_name = None
        self.consultation_id = self.scope["url_route"]["kwargs"]["consultation_id"]
        self.ws_user = await sync_to_async(authenticate_ws_query)(self.scope.get("query_string", b""))
        if not self.ws_user:
            await self.close(code=4401)
            return

        consultation = await sync_to_async(ConsultationModel.find_by_id)(self.consultation_id)
        if not consultation:
            await self.close(code=4403)
            return

        if self.ws_user["role"] == "nutritionist":
            allowed = await sync_to_async(_nutritionist_can_access_ws)(consultation, self.ws_user["id"])
            if not allowed:
                await self.close(code=4403)
                return
        elif str(consultation.get("user_id")) != str(self.ws_user["id"]):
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
        """Accept heartbeat pings only; chat writes go through REST so they persist and validate."""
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
        if data.get("type") == "ping":
            await self.send(text_data=json.dumps({"type": "pong", "ts": data.get("ts")}))
            return
        await self.send(text_data=json.dumps({
            "type": "error",
            "error": "Gunakan endpoint REST untuk mengirim pesan konsultasi.",
        }))

    async def chat_message(self, event):
        """Receive message from room group and send to WebSocket client."""
        await self.send(text_data=json.dumps({
            "type": "chat_message",
            "id": event.get("id", ""),
            "message": event["message"],
            "sender": event["sender"],
            "sent_at": event["sent_at"],
        }))

    async def chat_deleted(self, event):
        """Notify connected clients when a chat message is deleted."""
        await self.send(text_data=json.dumps({
            "type": "chat_deleted",
            "id": event.get("id", ""),
        }))

    async def consultation_updated(self, event):
        """Notify connected clients when consultation status, handler, or notes change."""
        await self.send(text_data=json.dumps({
            "type": "consultation_updated",
            "status": event.get("status", ""),
            "handled_by": event.get("handled_by", ""),
            "nutritionist_notes": event.get("nutritionist_notes", ""),
        }))


class DetectionStreamConsumer(AsyncWebsocketConsumer):
    """
    Ultra-low latency WebSocket stream consumer for real-time food detection
    from live camera feeds.

    Accepts JSON text: {"frame": "<base64>", "ts": 123456789, "conf": 0.35, "imgsz": 480}
    """

    async def connect(self):
        self._in_flight = False
        self.ws_user = await sync_to_async(authenticate_ws_query)(self.scope.get("query_string", b""))
        if not self.ws_user:
            await self.close(code=4401)
            return
        if self.ws_user["role"] == "nutritionist":
            await self.close(code=4403)
            return
        await self.accept()
        logger.info("DetectionStreamConsumer connected")

    async def disconnect(self, close_code):
        logger.info("DetectionStreamConsumer disconnected (%s)", close_code)

    async def receive(self, text_data=None, bytes_data=None):
        ts = None
        conf = 0.35
        imgsz = 320
        image_input = None

        try:
            if text_data is not None:
                if len(text_data) > 7 * 1024 * 1024:
                    await self.send(text_data=json.dumps({"status": "error", "message": "Payload frame terlalu besar"}))
                    return
                data = json.loads(text_data)
                if data.get("type") == "ping":
                    await self.send(text_data=json.dumps({"type": "pong", "ts": data.get("ts")}))
                    return

                image_input = data.get("frame") or data.get("image")
                ts = data.get("ts")
                conf = max(0.05, min(0.95, float(data.get("conf", 0.35))))
                imgsz = max(160, min(640, int(data.get("imgsz", 320))))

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
                # Live WS stream always stays in fast mode so clients cannot trigger unthrottled LLM calls per frame
                result = await loop.run_in_executor(
                    None,
                    DetectionService.detect_frame,
                    image_input,
                    imgsz,
                    conf,
                    0.45,
                    True,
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
