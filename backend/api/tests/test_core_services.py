import base64
import io
import unittest
from unittest.mock import patch

from PIL import Image
from rest_framework.test import APIClient

from api import cache as app_cache
from api.services import (
    AnalysisService,
    AuthService,
    CoachChatService,
    ConsultationService,
    DetectionService,
    PredictionService,
    ProfileService,
)
from api.supabase_auth import (
    AhliGiziUser,
    SupabaseUser,
    authenticate_ws_query,
    hash_password,
    sign_ws_token,
    verify_nutritionist_token,
    verify_user_token,
)

SAMPLE_UUID = "00000000-0000-0000-0000-000000000001"


def _make_sample_jpeg_data_uri() -> str:
    img = Image.new("RGB", (64, 64), color=(120, 200, 80))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


class TestSecurityAndCoreFixes(unittest.TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.client = APIClient()
        self.patient_a = SupabaseUser({"id": "user-a", "username": "alice", "email": "a@test.id", "full_name": "Alice"})
        self.patient_b = SupabaseUser({"id": "user-b", "username": "bob", "email": "b@test.id", "full_name": "Bob"})
        self.nutritionist = AhliGiziUser({"id": "doc-1", "username": "drsarah", "email": "d@test.id", "full_name": "Dr. Sarah"})

    # ── Auth, Ownership, UUID Validation & Error Sanitization ──
    def test_consultation_and_chat_endpoints_require_auth_and_uuid(self):
        for method, path in [
            ("get", "/api/consultations/"),
            ("get", f"/api/consultations/{SAMPLE_UUID}/patient/"),
            ("patch", f"/api/consultations/{SAMPLE_UUID}/update/"),
            ("delete", f"/api/consultations/{SAMPLE_UUID}/delete/"),
            ("get", f"/api/consultations/{SAMPLE_UUID}/chat/"),
            ("post", f"/api/consultations/{SAMPLE_UUID}/chat/send/"),
            ("delete", f"/api/chat/{SAMPLE_UUID}/delete/"),
            ("post", "/api/detect-food/"),
            ("post", "/api/detect-frame/"),
            ("post", "/api/detect-video/"),
        ]:
            resp = getattr(self.client, method)(path)
            self.assertEqual(resp.status_code, 401, f"{method.upper()} {path} should require auth")

        # Non-UUID path IDs must be rejected by URL router before hitting PostgREST
        self.assertEqual(self.client.get("/api/consultations/not-a-uuid/patient/").status_code, 404)
        self.assertEqual(self.client.get("/api/food/not-a-uuid/").status_code, 404)

    def test_500_errors_do_not_leak_internal_exception_details(self):
        with patch("api.services.auth_service.AuthService.login", side_effect=RuntimeError("Supabase SELECT on 'users' failed: secret_col")):
            resp = self.client.post("/api/auth/login/", {"username": "alice", "password": "Password123!"}, format="json")
        self.assertEqual(resp.status_code, 500)
        self.assertNotIn("Supabase", resp.json().get("error", ""))
        self.assertNotIn("secret_col", resp.json().get("error", ""))

    def test_login_rate_throttle_blocks_brute_force(self):
        with patch("api.services.auth_service.AuthService.login", side_effect=ValueError("Username atau password salah.")):
            statuses = [
                self.client.post("/api/auth/login/", {"username": "alice", "password": "wrong"}, format="json").status_code
                for _ in range(11)
            ]
        self.assertEqual(statuses[:10], [401] * 10)
        self.assertEqual(statuses[10], 429)

    def test_register_validates_username_email_and_password(self):
        with self.assertRaises(ValueError):
            AuthService.register("ab", "alice@test.id", "StrongPass1!")  # username too short
        with self.assertRaises(ValueError):
            AuthService.register("alice_ok", "not-an-email", "StrongPass1!")
        with self.assertRaises(ValueError):
            AuthService.register("alice_ok", "alice@test.id", "short")
        with self.assertRaises(ValueError):
            AuthService.register("alice_ok", "alice@test.id", "12345678")  # digits only

    @patch("api.services.auth_service.supabase.select", return_value=[{"id": "doc-1", "username": "drsarah"}])
    @patch("api.services.auth_service.UserModel.find_by_username", return_value=None)
    def test_register_rejects_nutritionist_username_collision(self, _mock_user, _mock_doc):
        with self.assertRaises(ValueError):
            AuthService.register("DrSarah", "fake@test.id", "StrongPass1!")

    @patch("api.services.auth_service.supabase.select", return_value=[])
    @patch("api.services.auth_service.UserModel.find_by_username")
    def test_multi_device_user_login_and_per_device_logout(self, mock_find_user, _mock_doc):
        mock_find_user.return_value = {
            "id": "user-a",
            "username": "alice",
            "email": "a@test.id",
            "full_name": "Alice",
            "password": hash_password("StrongPass1!"),
        }
        web_login = AuthService.login("Alice", "StrongPass1!")
        mobile_login = AuthService.login("alice", "StrongPass1!")
        self.assertTrue(web_login["token"].startswith("usr_"))
        self.assertTrue(mobile_login["token"].startswith("usr_"))
        self.assertNotEqual(web_login["token"], mobile_login["token"])
        self.assertEqual(verify_user_token(web_login["token"]), "user-a")
        self.assertEqual(verify_user_token(mobile_login["token"]), "user-a")

        # Logging out on web must NOT revoke mobile session
        AuthService.logout(self.patient_a, web_login["token"])
        self.assertIsNone(verify_user_token(web_login["token"]))
        self.assertEqual(verify_user_token(mobile_login["token"]), "user-a")

    @patch("api.services.consultation_service.ConsultationModel.find_by_user")
    @patch("api.services.consultation_service.ConsultationModel.find_all")
    def test_list_consultations_scoped_by_role(self, mock_all, mock_by_user):
        mock_by_user.return_value = [
            {"id": "c-a", "user_id": "user-a", "coach_message": "hi", "status": "pending", "users": {"full_name": "Alice", "email": "a@test.id"}}
        ]
        mock_all.return_value = mock_by_user.return_value + [
            {"id": "c-b", "user_id": "user-b", "coach_message": "yo", "status": "pending", "users": {"full_name": "Bob", "email": "b@test.id"}}
        ]
        patient_rows = ConsultationService.list_consultations(self.patient_a)
        doc_rows = ConsultationService.list_consultations(self.nutritionist)
        self.assertEqual(len(patient_rows), 1)
        self.assertEqual(patient_rows[0]["full_name"], "Alice")
        self.assertEqual(len(doc_rows), 2)

    @patch("api.services.consultation_service.ConsultationModel.update")
    @patch("api.services.consultation_service.ConsultationModel.find_by_id")
    def test_update_consultation_derives_handled_by_from_authenticated_nutritionist(self, mock_find, mock_update):
        mock_find.return_value = {"id": "c-a", "user_id": "user-a", "status": "pending"}
        mock_update.side_effect = lambda cid, payload: {"id": cid, **payload}
        res = ConsultationService.update_consultation("c-a", {"handled_by": "Fake Doctor"}, self.nutritionist)
        self.assertEqual(res["handled_by"], "Dr. Sarah")

    @patch("api.supabase_client.supabase.select", return_value=[])
    @patch("api.services.consultation_service.UserModel.find_by_id")
    @patch("api.services.consultation_service.ConsultationModel.find_by_id")
    def test_patient_details_strips_token_and_blocks_other_patient(self, mock_find_c, mock_find_u, _mock_food):
        mock_find_c.return_value = {"id": "c-a", "user_id": "user-a", "status": "pending"}
        mock_find_u.return_value = {"id": "user-a", "password": "secret-hash", "token": "live-session-token", "full_name": "Alice"}

        with self.assertRaises(PermissionError):
            ConsultationService.get_patient_details("c-a", self.patient_b)

        details = ConsultationService.get_patient_details("c-a", self.nutritionist)
        self.assertNotIn("password", details["profile"])
        self.assertNotIn("token", details["profile"])

    @patch("api.services.coach_chat_service.ConsultationMessageModel.create")
    @patch("api.services.coach_chat_service.ConsultationModel.find_by_id")
    def test_chat_derives_sender_from_role_and_blocks_other_patient(self, mock_find_c, mock_create):
        mock_find_c.return_value = {"id": "c-a", "user_id": "user-a"}
        mock_create.side_effect = lambda row: {"id": "m1", "sent_at": "2026-11-28T00:00:00Z", **row}

        with self.assertRaises(PermissionError):
            CoachChatService.send_chat("c-a", self.patient_b, "spoofed")

        msg = CoachChatService.send_chat("c-a", self.patient_a, "Halo dok")
        self.assertEqual(msg["sender"], "user")
        doc_msg = CoachChatService.send_chat("c-a", self.nutritionist, "Halo pasien")
        self.assertEqual(doc_msg["sender"], "nutritionist")

    # ── Signed Nutritionist Token, Logout Revocation & Single-Use WS Ticket ──
    @patch("api.services.auth_service.supabase.select")
    def test_nutritionist_login_rejects_plaintext_and_issues_signed_revocable_token(self, mock_select):
        mock_select.return_value = [{"id": "doc-1", "username": "drsarah", "password": "Gizi1234!"}]
        with patch("api.services.auth_service.UserModel.find_by_username", return_value=None):
            with self.assertRaises(ValueError):
                AuthService.login("drsarah", "Gizi1234!")

        mock_select.return_value = [{"id": "doc-1", "username": "drsarah", "password": hash_password("Gizi1234!")}]
        res = AuthService.login("drsarah", "Gizi1234!")
        token = res["token"]
        self.assertTrue(token.startswith("ag_"))
        self.assertEqual(verify_nutritionist_token(token), "doc-1")
        self.assertIsNone(verify_nutritionist_token("ahligizi_doc-1"))

        AuthService.logout(self.nutritionist, token)
        self.assertIsNone(verify_nutritionist_token(token))

    def test_user_logout_evicts_cached_token_immediately(self):
        token = "abc123token"
        app_cache.set(app_cache.key_auth_token(token), {"id": "user-a", "username": "alice"}, 300)
        with patch("api.services.auth_service.UserModel.update"):
            AuthService.logout(self.patient_a, token)
        self.assertIsNone(app_cache.get(app_cache.key_auth_token(token)))

    def test_ws_ticket_is_single_use_and_rejects_forgery_and_raw_token(self):
        ticket = sign_ws_token(self.patient_a)
        parsed = authenticate_ws_query(f"ws_token={ticket}".encode())
        self.assertEqual(parsed, {"id": "user-a", "role": "user"})
        # Replaying the exact same ticket must fail
        self.assertIsNone(authenticate_ws_query(f"ws_token={ticket}".encode()))
        # Raw permanent ?token= query param is no longer accepted on WebSockets
        self.assertIsNone(authenticate_ws_query(b"token=permanent-session-token"))
        self.assertIsNone(authenticate_ws_query(b"ws_token=forged-token"))
        self.assertIsNone(authenticate_ws_query(b""))

    def test_local_date_str_handles_utc_and_offset_timestamps_without_double_shift(self):
        # 20:00 WIB (+07:00) must stay on 2026-11-28, NOT shift +7h again to 2026-11-29
        self.assertEqual(AnalysisService._get_local_date_str("2026-11-28T20:00:00+07:00"), "2026-11-28")
        # 18:00 UTC == 01:00 WIB next day
        self.assertEqual(AnalysisService._get_local_date_str("2026-11-28T18:00:00Z"), "2026-11-29")

    def test_create_food_record_rejects_negative_and_non_finite_values(self):
        with self.assertRaises(ValueError):
            AnalysisService.create_food_record("user-a", {"food_name": "Nasi", "calories": -100})
        with self.assertRaises(ValueError):
            AnalysisService.create_food_record("user-a", {"food_name": "Nasi", "calories": "NaN"})
        with self.assertRaises(ValueError):
            AnalysisService.create_food_record("user-a", {"food_name": "Nasi", "calories": 200, "protein": -5})

    @patch("api.services.prediction_service.CoachMessageModel.find_by_session", return_value=[{"sender": "user", "message": "rahasia"}])
    @patch("api.services.prediction_service.CoachSessionModel.find_by_id_and_user")
    def test_coach_session_cache_isolated_per_user(self, mock_find_sess, _mock_msgs):
        mock_find_sess.side_effect = lambda sid, uid: {"id": sid, "user_id": "user-a", "title": "Private"} if uid == "user-a" else None
        res_a = PredictionService.get_session("user-a", "sess-1")
        self.assertEqual(res_a["session"]["title"], "Private")
        with self.assertRaises(ValueError):
            PredictionService.get_session("user-b", "sess-1")

    # ── Detection Load Image Blocks Local Filesystem Paths ──
    def test_detection_load_image_rejects_local_file_path(self):
        with self.assertRaises(ValueError):
            DetectionService.load_image(__file__)

    # ── Food Records: 0-Calorie, Filter Injection Guard, Storage Upload, Fiber ──
    @patch("api.services.analysis_service.ImageModel.create", return_value={"id": "img-1"})
    @patch("api.services.analysis_service.supabase.upload_storage", return_value="https://example.supabase.co/storage/v1/object/public/food-images/user-a/pic.jpg")
    @patch("api.services.analysis_service.FoodRecordModel.create")
    def test_create_food_record_uploads_image_to_storage_and_keeps_fiber(self, mock_create, mock_upload, mock_img_create):
        mock_create.side_effect = lambda rec: {"id": "f1", **rec}
        res = AnalysisService.create_food_record("user-a", {
            "food_name": "Salad Sayur",
            "calories": 0,
            "fiber": 6.5,
            "consumed_at": "2026-11-28T01:00:00Z",
            "image_url": _make_sample_jpeg_data_uri(),
        })
        self.assertEqual(res["calories"], 0)
        self.assertEqual(res["fiber"], 6.5)
        self.assertEqual(res["recorded_at"], "2026-11-28T01:00:00Z")
        self.assertEqual(mock_upload.call_count, 1)
        stored_path = mock_img_create.call_args[0][0]["file_path"]
        self.assertTrue(stored_path.startswith("https://"))

    @patch("api.services.analysis_service.FoodRecordModel.find_by_user", return_value=[])
    def test_list_food_records_validates_iso_dates_and_blocks_injection(self, mock_find):
        AnalysisService.list_food_records("user-a", date_from="2026-11-01", date_to="2026-11-10")
        _, kwargs = mock_find.call_args
        self.assertEqual(
            kwargs["extra_params"]["and"],
            "(recorded_at.gte.2026-11-01,recorded_at.lte.2026-11-10)",
        )
        with self.assertRaises(ValueError):
            AnalysisService.list_food_records("user-a", date_from="2026-11-01),or(id.neq.0")

    @patch("api.services.analysis_service.UserModel.find_by_id", return_value={"daily_calorie_target": 2100})
    @patch("api.services.analysis_service.FoodRecordModel.find_by_user")
    def test_dashboard_summary_skips_images_join_and_sums_fiber(self, mock_find, _mock_user):
        mock_find.return_value = [
            {"calories": 350, "protein": 20, "carbs": 40, "fat": 10, "fiber": 5.5, "recorded_at": "2026-11-28T05:00:00Z"},
            {"calories": 200, "protein": 10, "carbs": 25, "fat": 5, "fiber": 3.0, "recorded_at": "2026-11-28T08:00:00Z"},
        ]
        summary = AnalysisService.get_dashboard_summary("user-a", "2026-11-28")
        self.assertFalse(mock_find.call_args.kwargs["include_images"])
        self.assertEqual(summary["total_fiber"], 8.5)
        self.assertEqual(summary["total_calories"], 550.0)

    # ── PredictionService.chat returns full session & batch-inserts ──
    @patch("api.services.prediction_service.CoachSessionModel.update")
    @patch("api.services.prediction_service.CoachMessageModel.create_many")
    @patch("api.services.prediction_service.PredictionService._call_gemini", return_value="Halo sehat!")
    @patch("api.services.prediction_service.PredictionService._build_nutrition_context")
    @patch("api.services.prediction_service.CoachMessageModel.find_by_session", return_value=[])
    @patch("api.services.prediction_service.CoachSessionModel.find_by_id_and_user")
    def test_prediction_chat_returns_full_session_and_persists_synchronously(
        self, mock_sess, _mock_msgs, mock_nut, _mock_gem, mock_create_many, mock_update
    ):
        mock_sess.return_value = {"id": "s1", "user_id": "user-a", "title": "New Consultation"}
        mock_nut.return_value = {"target_calories": 2000, "total_cal": 0, "total_protein": 0, "total_carbs": 0, "total_fat": 0}
        mock_create_many.side_effect = lambda rows: rows
        mock_update.return_value = {"id": "s1", "user_id": "user-a", "title": "Analisis nutrisi hari ini", "updated_at": "2026-11-28T00:00:00Z"}

        with patch.dict("os.environ", {"GEMINI_API_KEY": "test-key", "NINEROUTER_API_KEY": ""}):
            out = PredictionService.chat("user-a", "s1", "Analisis nutrisi hari ini")

        self.assertEqual(out["session"]["title"], "Analisis nutrisi hari ini")
        self.assertIn("updated_at", out["session"])
        self.assertEqual(mock_create_many.call_count, 1)
        batch_rows = mock_create_many.call_args[0][0]
        self.assertEqual(len(batch_rows), 2)
        # PostgREST batch INSERT rejects rows with mismatched key sets
        self.assertEqual(set(batch_rows[0].keys()), set(batch_rows[1].keys()))

    @patch("api.services.prediction_service.CoachSessionModel.update")
    @patch("api.services.prediction_service.CoachMessageModel.create_many")
    @patch("api.services.prediction_service.PredictionService._call_gemini")
    @patch("api.services.prediction_service.call_ninerouter", return_value="Halo dari 9Router!")
    @patch("api.services.prediction_service.PredictionService._build_nutrition_context")
    @patch("api.services.prediction_service.CoachMessageModel.find_by_session", return_value=[])
    @patch("api.services.prediction_service.CoachSessionModel.find_by_id_and_user")
    def test_prediction_chat_prioritizes_9router_over_gemini(
        self, mock_sess, _mock_msgs, mock_nut, mock_9r, mock_gem, mock_create_many, mock_update
    ):
        mock_sess.return_value = {"id": "s1", "user_id": "user-a", "title": "Sesi NutriCoach"}
        mock_nut.return_value = {"target_calories": 2000, "total_cal": 0, "total_protein": 0, "total_carbs": 0, "total_fat": 0}
        mock_create_many.side_effect = lambda rows: rows
        mock_update.return_value = {"id": "s1", "user_id": "user-a", "title": "Menu sehat", "updated_at": "2026-11-28T00:00:00Z"}

        with patch.dict("os.environ", {"NINEROUTER_API_KEY": "nr-test", "GEMINI_API_KEY": "gem-test"}):
            out = PredictionService.chat("user-a", "s1", "Menu sehat")

        mock_9r.assert_called_once()
        mock_gem.assert_not_called()
        self.assertEqual(mock_update.call_args[0][1]["title"], "Menu sehat")
        self.assertIn("Halo dari 9Router!", out["reply"])

    @patch("api.services.detection_nutrition._call_gemini_nutrition")
    @patch("api.services.detection_nutrition._call_gemini_portion")
    @patch("api.services.detection_nutrition.call_ninerouter")
    def test_detection_nutrition_prioritizes_9router_for_portion_and_fallback(
        self, mock_9r, mock_gem_portion, mock_gem_nut
    ):
        from api.services.detection_nutrition import estimate_portion_and_extras, get_nutrition_from_ai

        mock_9r.side_effect = [
            '{"portion_grams": 220, "fiber_per_100g": 1.2, "sugar_per_100g": 0.8}',
            '{"food_name": "Bakso", "food_portion": {"serving_size": 1, "serving_unit": "porsi"}, "food_nutrition": {"calories": 320, "protein": 18, "carbs": 24, "fat": 15, "fiber": 2, "sugar": 1}}',
        ]
        img = Image.new("RGB", (32, 32), color=(200, 100, 50))
        with patch.dict("os.environ", {"NINEROUTER_API_KEY": "nr-test", "GEMINI_API_KEY": "gem-test"}):
            portion = estimate_portion_and_extras("Bakso", img)
            nutrition = get_nutrition_from_ai("Bakso")

        self.assertEqual(portion["portion_grams"], 220.0)
        self.assertIsNotNone(mock_9r.call_args_list[0].kwargs.get("image_bytes"))
        self.assertEqual(nutrition["source"], "ai_9router")
        self.assertEqual(nutrition["calories"], 320.0)
        mock_gem_portion.assert_not_called()
        mock_gem_nut.assert_not_called()

    def test_ai_router_multimodal_falls_back_to_text_only(self):
        import requests as req_mod
        from unittest.mock import MagicMock
        from api.services.ai_router import call_openai_chat

        ok_resp = MagicMock()
        ok_resp.raise_for_status.return_value = None
        ok_resp.json.return_value = {"choices": [{"message": {"content": '{"portion_grams": 150}'}}]}

        mock_session = MagicMock()
        mock_session.post.side_effect = [req_mod.HTTPError("vision unsupported"), ok_resp]

        with patch("api.services.ai_router._get_session", return_value=mock_session):
            out = call_openai_chat(
                "http://127.0.0.1:20128/v1",
                "nr-test",
                "jimamet-ai",
                [{"role": "user", "content": "Estimasi porsi"}],
                image_bytes=b"fake-jpeg",
            )

        self.assertEqual(out, '{"portion_grams": 150}')
        self.assertEqual(mock_session.post.call_count, 2)
        self.assertFalse(mock_session.post.call_args_list[0].kwargs["json"]["stream"])
        self.assertIsInstance(mock_session.post.call_args_list[0].kwargs["json"]["messages"][0]["content"], list)
        self.assertIsInstance(mock_session.post.call_args_list[1].kwargs["json"]["messages"][0]["content"], str)

    def test_ai_router_retries_without_reasoning_effort_on_400(self):
        import requests as req_mod
        from unittest.mock import MagicMock
        from api.services.ai_router import call_openai_chat

        bad_resp = MagicMock(status_code=400)
        err_400 = req_mod.HTTPError("unsupported reasoning_effort", response=bad_resp)
        ok_resp = MagicMock()
        ok_resp.raise_for_status.return_value = None
        ok_resp.json.return_value = {"choices": [{"message": {"content": "Halo cepat!"}}]}

        mock_session = MagicMock()
        mock_session.post.side_effect = [err_400, ok_resp]

        with patch("api.services.ai_router._get_session", return_value=mock_session):
            out = call_openai_chat(
                "http://127.0.0.1:20128/v1",
                "nr-test",
                "jimamet-ai",
                [{"role": "user", "content": "Halo"}],
                reasoning_effort="minimal",
            )

        self.assertEqual(out, "Halo cepat!")
        self.assertEqual(mock_session.post.call_args_list[0].kwargs["json"]["reasoning_effort"], "minimal")
        self.assertNotIn("reasoning_effort", mock_session.post.call_args_list[1].kwargs["json"])

    # ── Profile Update Strips Password/Token, Validates Bounds & Invalidates Cache ──
    def test_profile_update_strips_secrets_validates_bounds_and_invalidates_cache(self):
        tdee = ProfileService.calculate_tdee({
            "weight": 60, "height": 170, "age": 22, "gender": "male", "activity_level": "moderate", "goal": "maintain"
        })
        self.assertEqual(tdee, 2414)

        with self.assertRaises(ValueError):
            ProfileService.update_profile(self.patient_a, {"weight": 9999})

        from datetime import datetime, timedelta, timezone

        today_wib = datetime.now(timezone(timedelta(hours=7))).strftime("%Y-%m-%d")
        dash_key = app_cache.key_dashboard("user-a", today_wib)
        app_cache.set(dash_key, {"target_calories": 2000}, 60)

        with patch("api.services.profile_service.UserModel.find_by_id", return_value={"id": "user-a"}), \
             patch("api.services.profile_service.UserModel.update", return_value={
                 "id": "user-a", "weight": 65, "password": "pbkdf2_secret_hash", "token": "live_token_secret"
             }):
            res = ProfileService.update_profile(self.patient_a, {"weight": 65})

        self.assertNotIn("password", res["data"])
        self.assertNotIn("token", res["data"])
        self.assertIsNone(app_cache.get(dash_key))

    # ── Webhook Fails Closed & Readiness Check ──
    def test_webhook_fails_closed_without_secret(self):
        with self.assertRaises(PermissionError):
            AuthService.handle_webhook({"type": "DELETE", "table": "users"}, webhook_secret="", incoming_secret="")

    @patch("api.controllers.auth_controller.os.path.exists", return_value=True)
    @patch("api.controllers.auth_controller.supabase.select", return_value=[{"id": SAMPLE_UUID}])
    def test_readiness_check_returns_200_when_healthy(self, _mock_sb, _mock_exists):
        resp = self.client.get("/api/ready/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["status"], "ready")


if __name__ == "__main__":
    unittest.main()
