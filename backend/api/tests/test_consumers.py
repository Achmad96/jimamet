"""WebSocket consumer tests for authentication, authorization, and payload guards."""

import unittest
from unittest.mock import patch

from asgiref.sync import async_to_sync, sync_to_async
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator
from django.core.cache import cache

from api.routing import websocket_urlpatterns
from api.supabase_auth import AhliGiziUser, SupabaseUser, sign_ws_token

SAMPLE_CID = "00000000-0000-0000-0000-000000000001"


class TestWebSocketConsumers(unittest.TestCase):
    def setUp(self):
        cache.clear()
        self.app = URLRouter(websocket_urlpatterns)
        self.patient_a = SupabaseUser({"id": "user-a", "username": "alice", "email": "a@test.id", "full_name": "Alice"})
        self.patient_b = SupabaseUser({"id": "user-b", "username": "bob", "email": "b@test.id", "full_name": "Bob"})
        self.nutritionist = AhliGiziUser({"id": "doc-1", "username": "drsarah", "email": "d@test.id", "full_name": "Dr. Sarah"})

    def test_consultation_ws_rejects_unauthenticated(self):
        async def run():
            comm = WebsocketCommunicator(self.app, f"/ws/consultation/{SAMPLE_CID}/")
            connected, close_code = await comm.connect()
            self.assertFalse(connected)
            self.assertEqual(close_code, 4401)
            await comm.disconnect()

        async_to_sync(run)()

    @patch("api.consumers.ConsultationModel.find_by_id")
    def test_consultation_ws_blocks_other_patient(self, mock_find):
        mock_find.return_value = {"id": SAMPLE_CID, "user_id": "user-a"}
        ticket_b = sign_ws_token(self.patient_b)

        async def run():
            comm = WebsocketCommunicator(self.app, f"/ws/consultation/{SAMPLE_CID}/?ws_token={ticket_b}")
            connected, close_code = await comm.connect()
            self.assertFalse(connected)
            self.assertEqual(close_code, 4403)
            await comm.disconnect()

        async_to_sync(run)()

    @patch("api.consumers.ConsultationModel.find_by_id")
    def test_consultation_ws_accepts_owner_rejects_oversized_and_blocks_ticket_replay(self, mock_find):
        mock_find.return_value = {"id": SAMPLE_CID, "user_id": "user-a"}
        ticket_a = sign_ws_token(self.patient_a)

        async def run():
            comm = WebsocketCommunicator(self.app, f"/ws/consultation/{SAMPLE_CID}/?ws_token={ticket_a}")
            connected, _ = await comm.connect()
            self.assertTrue(connected)

            # Oversized payload (>16 KB) must return error without crashing
            await comm.send_to(text_data="x" * 20000)
            err = await comm.receive_json_from()
            self.assertEqual(err.get("type"), "error")

            # Heartbeat ping returns pong
            await comm.send_json_to({"type": "ping", "ts": 99})
            pong = await comm.receive_json_from()
            self.assertEqual(pong, {"type": "pong", "ts": 99})

            # Direct WS chat writes must be rejected so REST stays the single persisted path
            await comm.send_json_to({"message": "Halo dok", "sender": "nutritionist"})
            rejected = await comm.receive_json_from()
            self.assertEqual(rejected.get("type"), "error")
            await comm.disconnect()

            # Replaying the exact same single-use ws_token must be rejected (4401)
            replay = WebsocketCommunicator(self.app, f"/ws/consultation/{SAMPLE_CID}/?ws_token={ticket_a}")
            connected2, close_code2 = await replay.connect()
            self.assertFalse(connected2)
            self.assertEqual(close_code2, 4401)
            await replay.disconnect()

        async_to_sync(run)()

    @patch("api.models.ConsultationModel.update")
    @patch("api.models.ConsultationMessageModel.delete", return_value=True)
    @patch("api.models.ConsultationMessageModel.find_by_id")
    @patch("api.models.ConsultationMessageModel.create")
    @patch("api.models.ConsultationModel.find_by_id")
    def test_consultation_ws_receives_chat_delete_and_update_broadcasts(
        self,
        mock_consult_find,
        mock_msg_create,
        mock_msg_find,
        _mock_msg_del,
        mock_consult_update,
    ):
        from api.services.coach_chat_service import CoachChatService
        from api.services.consultation_service import ConsultationService

        open_c = {"id": SAMPLE_CID, "user_id": "user-a", "status": "pending", "handled_by": "Dr. Sarah"}
        mock_consult_find.return_value = open_c
        mock_msg_create.side_effect = [
            {
                "id": "msg-1",
                "consultation_id": SAMPLE_CID,
                "sender": "nutritionist",
                "message": "Halo Alice",
                "sent_at": "2026-11-30T12:00:00Z",
            },
            {
                "id": "msg-close",
                "consultation_id": SAMPLE_CID,
                "sender": "nutritionist",
                "message": "Konsultasi selesai",
                "sent_at": "2026-11-30T12:05:00Z",
            },
        ]
        mock_msg_find.return_value = {
            "id": "msg-1",
            "consultation_id": SAMPLE_CID,
            "sender": "nutritionist",
        }
        mock_consult_update.side_effect = lambda cid, payload: {**open_c, **payload}

        ticket_a = sign_ws_token(self.patient_a)

        async def run():
            comm = WebsocketCommunicator(self.app, f"/ws/consultation/{SAMPLE_CID}/?ws_token={ticket_a}")
            connected, _ = await comm.connect()
            self.assertTrue(connected)

            await sync_to_async(CoachChatService.send_chat)(SAMPLE_CID, self.nutritionist, "Halo Alice")
            ev1 = await comm.receive_json_from()
            self.assertEqual(ev1["type"], "chat_message")
            self.assertEqual(ev1["id"], "msg-1")

            await sync_to_async(CoachChatService.delete_chat)("msg-1", self.nutritionist)
            ev2 = await comm.receive_json_from()
            self.assertEqual(ev2, {"type": "chat_deleted", "id": "msg-1"})

            await sync_to_async(ConsultationService.update_consultation)(
                SAMPLE_CID,
                {"status": "completed", "nutritionist_notes": "Kurangi gula tambahan."},
                self.nutritionist,
            )
            ev3 = await comm.receive_json_from()
            ev4 = await comm.receive_json_from()
            types = {ev3["type"], ev4["type"]}
            self.assertEqual(types, {"chat_message", "consultation_updated"})
            update_ev = ev4 if ev4["type"] == "consultation_updated" else ev3
            self.assertEqual(update_ev["status"], "completed")
            self.assertEqual(update_ev["nutritionist_notes"], "Kurangi gula tambahan.")

            await comm.disconnect()

        async_to_sync(run)()

    def test_detection_stream_ws_requires_auth_and_handles_ping(self):
        ticket = sign_ws_token(self.patient_a)

        async def run():
            unauth = WebsocketCommunicator(self.app, "/ws/detect-stream/")
            connected, code = await unauth.connect()
            self.assertFalse(connected)
            self.assertEqual(code, 4401)
            await unauth.disconnect()

            authed = WebsocketCommunicator(self.app, f"/ws/detect-stream/?ws_token={ticket}")
            connected2, _ = await authed.connect()
            self.assertTrue(connected2)
            await authed.send_json_to({"type": "ping", "ts": 12345})
            pong = await authed.receive_json_from()
            self.assertEqual(pong, {"type": "pong", "ts": 12345})
            await authed.disconnect()

        async_to_sync(run)()

    def test_detection_stream_ws_rejects_nutritionist_role(self):
        doc_ticket = sign_ws_token(self.nutritionist)

        async def run():
            comm = WebsocketCommunicator(self.app, f"/ws/detect-stream/?ws_token={doc_ticket}")
            connected, code = await comm.connect()
            self.assertFalse(connected)
            self.assertEqual(code, 4403)
            await comm.disconnect()

        async_to_sync(run)()


if __name__ == "__main__":
    unittest.main()
