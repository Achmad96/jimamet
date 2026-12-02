"""
White-box test suite aligned with the hardened services, RBAC ownership rules,
9Router AI gateway, pure-Python TF-IDF retrieval, and chat message edit/status flows.
"""

import io
import os
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APIRequestFactory, force_authenticate

from api import cache as app_cache
from api.controllers.detection_controller import detect_food_api, detect_frame_api
from api.services import detection_nutrition
from api.services.analysis_service import AnalysisService
from api.services.auth_service import AuthService
from api.services.coach_chat_service import CoachChatService
from api.services.consultation_service import ConsultationService
from api.services.detection_service import DetectionService
from api.services.nutrition_retrieval_service import NutritionRetrievalService
from api.services.prediction_service import PredictionService
from api.services.profile_service import ProfileService
from api.supabase_auth import (
    AhliGiziUser,
    SupabaseUser,
    hash_password,
    sign_user_token,
    verify_password,
    verify_user_token,
)


def _make_patient(user_id="user-1", username="testuser", email="test@example.com", full_name="Ahmad Test"):
    return SupabaseUser({"id": user_id, "username": username, "email": email, "full_name": full_name})


def _make_nutritionist(doc_id="doc-1", username="drsarah", full_name="Dr. Sarah"):
    return AhliGiziUser({
        "id": doc_id,
        "username": username,
        "email": "sarah@jimamet.id",
        "full_name": full_name,
        "specialization": "Clinical Nutrition",
        "license_number": "STR-GZ-2024-001",
    })


class TestWhiteBoxConsultationService(unittest.TestCase):
    """White box test suite for ConsultationService."""

    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.patient = _make_patient()
        self.nutritionist = _make_nutritionist()

    @patch("api.services.consultation_service.ConsultationMessageModel.create")
    @patch("api.services.consultation_service.ConsultationModel.update_if_owned")
    @patch("api.services.consultation_service.ConsultationModel.find_by_id")
    def test_tc_wb_001_update_status_only(self, mock_find, mock_update, mock_msg_create):
        mock_find.return_value = {"id": "123", "user_id": "user-1", "status": "active", "handled_by": "Dr. Sarah", "handled_by_id": "doc-1"}
        mock_update.return_value = {"id": "123", "status": "completed", "handled_by": "Dr. Sarah", "handled_by_id": "doc-1"}
        mock_msg_create.return_value = {"id": "m-close", "message": "Done", "sent_at": "2026-11-28T10:00:00Z"}

        result = ConsultationService.update_consultation("123", {"status": "completed"}, self.nutritionist)
        self.assertEqual(result["status"], "completed")
        mock_update.assert_called_once()

    @patch("api.services.consultation_service.ConsultationMessageModel.create")
    @patch("api.services.consultation_service.ConsultationModel.claim_if_unclaimed")
    @patch("api.services.consultation_service.ConsultationModel.find_by_id")
    def test_tc_wb_002_update_handled_by_and_status(self, mock_find, mock_claim, mock_msg_create):
        mock_find.return_value = {"id": "123", "user_id": "user-1", "status": "pending", "handled_by": ""}
        mock_claim.return_value = {"id": "123", "status": "active", "handled_by": "Dr. Sarah", "handled_by_id": "doc-1"}
        mock_msg_create.return_value = {"id": "m-welcome", "message": "Halo!", "sent_at": "2026-11-28T10:00:00Z"}

        result = ConsultationService.update_consultation("123", {"status": "active", "handled_by": "Dr. Sarah"}, self.nutritionist)
        self.assertEqual(result["handled_by"], "Dr. Sarah")
        self.assertEqual(result["status"], "active")
        mock_claim.assert_called_once()

    @patch("api.services.consultation_service.ConsultationModel.find_by_id")
    def test_tc_wb_003_update_empty_and_invalid_data(self, mock_find):
        mock_find.return_value = {"id": "123", "user_id": "user-1", "status": "pending"}
        with self.assertRaises(ValueError) as ctx:
            ConsultationService.update_consultation("123", {}, self.nutritionist)
        self.assertIn("No fields to update", str(ctx.exception))

        with self.assertRaises(ValueError) as ctx2:
            ConsultationService.update_consultation("123", {"kolom_asal": "bebas"}, self.nutritionist)
        self.assertIn("No fields to update", str(ctx2.exception))

    @patch("api.services.consultation_service.ConsultationModel.find_by_id")
    def test_tc_wb_006_patient_details_consultation_not_found(self, mock_find_cons):
        mock_find_cons.return_value = None
        with self.assertRaises(ValueError) as ctx:
            ConsultationService.get_patient_details("ID_TIDAK_VALID", self.nutritionist)
        self.assertIn("Consultation not found", str(ctx.exception))

    @patch("api.services.consultation_service.FoodRecordModel.find_by_user")
    @patch("api.services.profile_service.UserModel.find_by_id")
    @patch("api.services.consultation_service.ConsultationModel.find_by_id")
    def test_tc_wb_007_008_009_patient_details_flows(self, mock_find_cons, mock_find_user, mock_food):
        mock_find_cons.return_value = {"id": "123", "user_id": "user-1", "status": "pending", "handled_by": "Dr. Sarah", "handled_by_id": "doc-1"}
        mock_find_user.return_value = None
        mock_food.return_value = []
        result = ConsultationService.get_patient_details("123", self.nutritionist)
        self.assertEqual(result["profile"], {})
        self.assertEqual(result["consultation"]["status"], "active")

        mock_find_user.return_value = {"id": "user-1", "full_name": "Test User", "password": "secret"}
        mock_food.side_effect = RuntimeError("DB Timeout")
        res_err = ConsultationService.get_patient_details("123", self.nutritionist)
        self.assertEqual(res_err["food_history"], [])
        self.assertTrue(res_err["food_history_error"])

        mock_food.side_effect = None
        mock_food.return_value = [{"food_name": "Nasi Goreng", "calories": 400}]
        res_ok = ConsultationService.get_patient_details("123", self.nutritionist)
        self.assertNotIn("password", res_ok["profile"])
        self.assertEqual(len(res_ok["food_history"]), 1)

    @patch("api.services.consultation_service.ConsultationModel.find_by_id")
    def test_tc_wb_053_update_invalid_status(self, mock_find):
        mock_find.return_value = {"id": "123", "user_id": "user-1", "status": "pending"}
        with self.assertRaises(ValueError) as ctx:
            ConsultationService.update_consultation("123", {"status": "invalid_status"}, self.nutritionist)
        self.assertIn("Invalid consultation status", str(ctx.exception))

    @patch("api.services.consultation_service.ConsultationMessageModel.create")
    @patch("api.services.consultation_service.ConsultationModel.claim_if_unclaimed")
    @patch("api.services.consultation_service.ConsultationModel.find_by_id")
    def test_tc_wb_054_update_active_legacy_constraint_fallback(self, mock_find, mock_claim, mock_msg_create):
        mock_find.return_value = {"id": "123", "user_id": "user-1", "status": "pending", "handled_by": ""}
        mock_msg_create.return_value = {"id": "m-1", "message": "Halo!", "sent_at": "2026-11-28T10:00:00Z"}
        mock_claim.side_effect = [
            RuntimeError("violates check constraint consultations_status_check"),
            {"id": "123", "status": "pending", "handled_by": "Dr. Sarah", "handled_by_id": "doc-1"},
        ]
        result = ConsultationService.update_consultation(
            "123", {"status": "active", "handled_by": "Dr. Sarah"}, self.nutritionist
        )
        self.assertEqual(result["status"], "active")
        self.assertEqual(mock_claim.call_count, 2)

    @patch("api.services.consultation_service.ConsultationModel.find_by_user")
    def test_tc_wb_055_list_consultations_filtered_by_user_and_normalized(self, mock_find_by_user):
        mock_find_by_user.return_value = [
            {
                "id": "c1",
                "user_id": "user-1",
                "status": "pending",
                "handled_by": "Dr. Sarah",
                "coach_message": "Halo",
                "users": {"full_name": "Budi", "email": "budi@mail.com"},
            }
        ]
        result = ConsultationService.list_consultations(self.patient)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["status"], "active")
        mock_find_by_user.assert_called_once_with("user-1")


class TestWhiteBoxPredictionService(unittest.TestCase):
    """White box test suite for PredictionService.chat (9Router + OpenRouter)."""

    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        db_override = override_settings(DATABASE_URL="")
        db_override.enable()
        self.addCleanup(db_override.disable)

    def test_tc_wb_010_chat_empty_message(self):
        with self.assertRaises(ValueError) as ctx:
            PredictionService.chat("user-1", "123", "")
        self.assertIn("Pesan tidak boleh kosong", str(ctx.exception))

    @patch("api.models.CoachSessionModel.find_by_id_and_user")
    def test_tc_wb_011_chat_session_not_found(self, mock_find_session):
        mock_find_session.return_value = None
        with self.assertRaises(ValueError) as ctx:
            PredictionService.chat("user-1", "ID_SALAH", "Halo")
        self.assertIn("Session not found", str(ctx.exception))

    @patch("api.cache.delete")
    @patch("api.models.CoachSessionModel.update")
    @patch("api.models.CoachMessageModel.create_many")
    @patch("api.services.prediction_service.call_ninerouter")
    @patch("api.services.prediction_service.is_ninerouter_configured", return_value=True)
    @patch("api.services.prediction_service.PredictionService._build_nutrition_context")
    @patch("api.models.CoachMessageModel.find_by_session")
    @patch("api.models.CoachSessionModel.find_by_id_and_user")
    def test_tc_wb_012_chat_auto_rename_first_message(
        self, mock_find_sess, mock_find_msg, mock_nutrition, _mock_nr_cfg,
        mock_ninerouter, _mock_create_many, mock_update_sess, _mock_cache_del
    ):
        mock_find_sess.return_value = {"id": "123", "title": "New Consultation", "user_id": "user-1"}
        mock_find_msg.return_value = []
        mock_nutrition.return_value = {
            "target_calories": 2000, "total_cal": 500,
            "total_protein": 30, "total_carbs": 60, "total_fat": 15, "total_fiber": 5,
        }
        mock_ninerouter.return_value = "Ayam goreng sekitar 260 kalori per potong."
        mock_update_sess.return_value = {"id": "123", "title": "Berapa kalori ayam goreng?"}

        result = PredictionService.chat("user-1", "123", "Berapa kalori ayam goreng?")
        self.assertIn("Ayam goreng", result["reply"])
        self.assertFalse(result["needs_consultation"])
        update_payload = mock_update_sess.call_args[0][1]
        self.assertEqual(update_payload["title"], "Berapa kalori ayam goreng?")

    @patch("api.services.prediction_service.PredictionService._build_nutrition_context")
    @patch("api.models.CoachMessageModel.find_by_session")
    @patch("api.models.CoachSessionModel.find_by_id_and_user")
    def test_tc_wb_013_chat_fallback_all_api_keys_missing(
        self, mock_find_sess, mock_find_msg, mock_nutrition
    ):
        mock_find_sess.return_value = {"id": "123", "title": "Sesi Tes", "user_id": "user-1"}
        mock_find_msg.return_value = [{"sender": "user", "message": "tes"}]
        mock_nutrition.return_value = {
            "target_calories": 2000, "total_cal": 0,
            "total_protein": 0, "total_carbs": 0, "total_fat": 0, "total_fiber": 0,
        }

        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(RuntimeError) as ctx:
                PredictionService.chat("user-1", "123", "Diet keto?")
            self.assertIn("NINEROUTER_API_KEY", str(ctx.exception))

    @patch("api.cache.delete")
    @patch("api.models.CoachSessionModel.update")
    @patch("api.models.CoachMessageModel.create_many")
    @patch("api.services.prediction_service.call_openrouter")
    @patch("api.services.prediction_service.call_ninerouter", return_value=None)
    @patch("api.services.prediction_service.is_ninerouter_configured", return_value=True)
    @patch("api.services.prediction_service.PredictionService._build_nutrition_context")
    @patch("api.models.CoachMessageModel.find_by_session")
    @patch("api.models.CoachSessionModel.find_by_id_and_user")
    def test_tc_wb_014_019_triage_and_openrouter_fallback(
        self, mock_find_sess, mock_find_msg, mock_nutrition, _mock_nr_cfg,
        _mock_nr, mock_openrouter, _mock_create_many, mock_update_sess, _mock_cache_del
    ):
        mock_find_sess.return_value = {"id": "123", "title": "Sesi Konsultasi", "user_id": "user-1"}
        mock_find_msg.return_value = [{"sender": "ai", "message": "Halo, ada yang bisa dibantu?"}]
        mock_nutrition.return_value = {
            "target_calories": 2000, "total_cal": 1200,
            "total_protein": 50, "total_carbs": 150, "total_fat": 40, "total_fiber": 10,
        }
        mock_openrouter.return_value = "Harap berhati-hati dengan asupan gula dan garam."
        mock_update_sess.return_value = {"id": "123", "title": "Sesi Konsultasi"}

        with patch.dict(os.environ, {"OPENROUTER_API_KEY": "fake-or-key"}):
            result = PredictionService.chat("user-1", "123", "Saya menderita diabetes dan hipertensi")
            self.assertTrue(result["needs_consultation"])
            self.assertIn("Harap berhati-hati", result["reply"])
            mock_openrouter.assert_called_once()


class TestWhiteBoxProfileService(unittest.TestCase):
    """White box test suite for ProfileService.update_profile."""

    def setUp(self):
        self.user = _make_patient()

    def test_tc_wb_015_update_profile_invalid_fields_only(self):
        with self.assertRaises(ValueError) as ctx:
            ProfileService.update_profile(self.user, {"is_admin": True, "asal": "tes"})
        self.assertIn("Tidak ada data valid untuk diperbarui", str(ctx.exception))

    @patch("api.cache.delete")
    @patch("api.models.UserModel.update")
    @patch("api.models.UserModel.find_by_id")
    def test_tc_wb_016_017_021_update_profile_and_tdee(self, mock_find, mock_update, _mock_cache_del):
        mock_find.return_value = {"id": "user-1", "weight": 70, "height": 175, "age": 25, "gender": "male"}
        mock_update.return_value = {"id": "user-1", "daily_calorie_target": 2623}

        result = ProfileService.update_profile(
            self.user,
            {"weight": 70, "height": 175, "age": 25, "gender": "male"},
        )
        self.assertEqual(result["message"], "Profil berhasil diperbarui.")
        self.assertGreater(mock_update.call_args[0][1]["daily_calorie_target"], 0)

        # Female lose vs gain TDEE comparison
        mock_find.return_value = {"id": "user-1", "weight": 55, "height": 160, "age": 24, "gender": "female", "activity_level": "active"}
        ProfileService.update_profile(self.user, {"goal": "lose"})
        tdee_lose = mock_update.call_args[0][1]["daily_calorie_target"]
        ProfileService.update_profile(self.user, {"goal": "gain"})
        tdee_gain = mock_update.call_args[0][1]["daily_calorie_target"]
        self.assertGreater(tdee_gain, tdee_lose)


class TestWhiteBoxAuthService(unittest.TestCase):
    """White box test suite for AuthService."""

    def test_tc_wb_023_register_empty_fields(self):
        with self.assertRaises(ValueError) as ctx:
            AuthService.register("", "test@mail.com", "StrongPass!99")
        self.assertIn("Username, email, dan password wajib diisi", str(ctx.exception))

    @patch("api.models.UserModel.find_by_username")
    def test_tc_wb_024_register_duplicate_username(self, mock_find_user):
        mock_find_user.return_value = {"id": "u1", "username": "existing_user"}
        with self.assertRaises(ValueError) as ctx:
            AuthService.register("existing_user", "new@mail.com", "StrongPass!99")
        self.assertIn("Username sudah digunakan", str(ctx.exception))

    @patch("api.services.auth_service.supabase.select", return_value=[])
    @patch("api.models.UserModel.find_by_email")
    @patch("api.models.UserModel.find_by_username")
    def test_tc_wb_025_register_duplicate_email(self, mock_find_user, mock_find_email, _mock_select):
        mock_find_user.return_value = None
        mock_find_email.return_value = {"id": "u1", "email": "existing@mail.com"}
        with self.assertRaises(ValueError) as ctx:
            AuthService.register("new_user", "existing@mail.com", "StrongPass!99")
        self.assertIn("Email sudah terdaftar", str(ctx.exception))

    @patch("api.services.auth_service.supabase.select", return_value=[])
    @patch("api.models.UserModel.create")
    @patch("api.models.UserModel.find_by_email")
    @patch("api.models.UserModel.find_by_username")
    def test_tc_wb_026_register_success_with_tdee(self, mock_find_user, mock_find_email, mock_create, _mock_select):
        mock_find_user.return_value = None
        mock_find_email.return_value = None
        mock_create.return_value = {"id": "u-10", "username": "budi"}

        extra_data = {"age": 25, "weight": 70, "height": 175, "activity_level": "moderate"}
        result = AuthService.register("budi", "budi@mail.com", "KuatSekali!2026", full_name="Budi Santoso", extra_data=extra_data)
        self.assertEqual(result["username"], "budi")
        self.assertEqual(result["user_id"], "u-10")
        self.assertTrue(result["token"].startswith("usr_"))
        self.assertIn("daily_calorie_target", mock_create.call_args[0][0])

    @patch("api.services.auth_service.supabase.select")
    def test_tc_wb_028_login_nutritionist_hashed_password_only(self, mock_select):
        mock_select.return_value = [{
            "id": "ahli-1",
            "username": "drsarah",
            "password": hash_password("Gizi1234!"),
            "full_name": "Dr. Sarah Amelia, S.Gz",
            "specialization": "Clinical Nutrition",
            "license_number": "STR-GZ-2024-001",
        }]
        result = AuthService.login("drsarah", "Gizi1234!")
        self.assertEqual(result["role"], "ahli_gizi")
        self.assertTrue(result["token"].startswith("ag_"))

        # Plaintext password must be rejected
        mock_select.return_value = [{
            "id": "ahli-1",
            "username": "drsarah",
            "password": "plaintext_password",
        }]
        with self.assertRaises(ValueError):
            AuthService.login("drsarah", "plaintext_password")

    def test_tc_wb_056_get_current_user_includes_role_and_specialization(self):
        reg_info = AuthService.get_current_user(_make_patient())
        self.assertEqual(reg_info["role"], "user")

        nutri_info = AuthService.get_current_user(_make_nutritionist())
        self.assertEqual(nutri_info["role"], "nutritionist")
        self.assertEqual(nutri_info["specialization"], "Clinical Nutrition")
        self.assertEqual(nutri_info["spesialisasi"], "Clinical Nutrition")


class TestWhiteBoxCoachChatService(unittest.TestCase):
    """White box test suite for CoachChatService (send, status, 15-min edit, delete)."""

    def setUp(self):
        self.patient = _make_patient()
        self.nutritionist = _make_nutritionist()

    def test_tc_wb_032_send_chat_validation_empty(self):
        with self.assertRaises(ValueError) as ctx:
            CoachChatService.send_chat("123", self.patient, "   ")
        self.assertIn("Message cannot be empty", str(ctx.exception))

    @patch("api.models.ConsultationMessageModel.create")
    @patch("api.models.ConsultationModel.find_by_id")
    def test_tc_wb_033_send_chat_flows(self, mock_find_cons, mock_create_msg):
        mock_find_cons.return_value = None
        with self.assertRaises(ValueError) as ctx:
            CoachChatService.send_chat("ID_SALAH", self.patient, "Halo")
        self.assertIn("Consultation not found", str(ctx.exception))

        mock_find_cons.return_value = {"id": "123", "user_id": "user-1", "status": "active", "handled_by": "Dr. Sarah"}
        mock_create_msg.return_value = {"id": "msg_1", "consultation_id": "123", "sender": "user", "message": "Halo", "status": "sent"}
        result = CoachChatService.send_chat("123", self.patient, "Halo")
        self.assertEqual(result["id"], "msg_1")
        self.assertEqual(result["status"], "sent")

        mock_find_cons.return_value = {"id": "123", "user_id": "user-1", "status": "completed"}
        with self.assertRaises(ValueError):
            CoachChatService.send_chat("123", self.patient, "Masih bisa?")

    @patch("api.models.ConsultationMessageModel.mark_status")
    @patch("api.models.ConsultationModel.find_by_id")
    def test_tc_wb_034b_mark_chat_status(self, mock_find_cons, mock_mark_status):
        mock_find_cons.return_value = {"id": "123", "user_id": "user-1", "status": "active", "handled_by": "Dr. Sarah"}
        with self.assertRaises(ValueError):
            CoachChatService.mark_chat_status("123", self.patient, "invalid_status")

        mock_mark_status.return_value = [{"id": "msg_1", "status": "read"}]
        res = CoachChatService.mark_chat_status("123", self.patient, "read", message_ids=["msg_1"])
        self.assertEqual(res, {"updated": 1, "status": "read"})
        mock_mark_status.assert_called_once_with("123", "nutritionist", "read", message_ids=["msg_1"])

    @patch("api.models.ConsultationMessageModel.update_message")
    @patch("api.models.ConsultationModel.find_by_id")
    @patch("api.models.ConsultationMessageModel.find_by_id")
    def test_tc_wb_034c_edit_chat_within_and_after_15_min(self, mock_find_msg, mock_find_cons, mock_update_msg):
        recent_iso = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
        expired_iso = (datetime.now(timezone.utc) - timedelta(minutes=16)).isoformat()

        mock_find_msg.return_value = {
            "id": "msg_1",
            "consultation_id": "123",
            "sender": "user",
            "message": "Lama",
            "sent_at": recent_iso,
            "status": "sent",
        }
        mock_find_cons.return_value = {"id": "123", "user_id": "user-1", "status": "active", "handled_by": "Dr. Sarah", "handled_by_id": "doc-1"}
        mock_update_msg.return_value = {"id": "msg_1", "message": "Baru", "edited_at": recent_iso}

        updated = CoachChatService.edit_chat("msg_1", self.patient, "  Baru  ")
        self.assertEqual(updated["message"], "Baru")
        mock_update_msg.assert_called_once()

        # Non-sender rejected with PermissionError
        with self.assertRaises(PermissionError):
            CoachChatService.edit_chat("msg_1", self.nutritionist, "Ubah")

        # Expired after 15 minutes rejected with ValueError
        mock_find_msg.return_value = {
            "id": "msg_1",
            "consultation_id": "123",
            "sender": "user",
            "message": "Lama",
            "sent_at": expired_iso,
        }
        with self.assertRaises(ValueError) as ctx:
            CoachChatService.edit_chat("msg_1", self.patient, "Baru")
        self.assertIn("15 menit", str(ctx.exception))


class TestWhiteBoxAnalysisAndDetection(unittest.TestCase):
    """White box test suite for Analysis, NutritionRetrieval, and Detection (CI-safe)."""

    def setUp(self):
        db_override = override_settings(DATABASE_URL="")
        db_override.enable()
        self.addCleanup(db_override.disable)

    def test_tc_wb_035_create_food_record_validation(self):
        with self.assertRaises(ValueError):
            AnalysisService.create_food_record("user-1", {})
        with self.assertRaises(ValueError):
            AnalysisService.create_food_record("user-1", {"food_name": "Apel"})

    def test_tc_wb_039_040_nutrition_retrieval(self):
        NutritionRetrievalService.initialize()
        exact = NutritionRetrievalService.retrieve("Ayam_Bakar")
        self.assertIsNotNone(exact)
        self.assertEqual(exact["similarity_score"], 1.0)
        self.assertEqual(exact["match_type"], "exact")

        fuzzy = NutritionRetrievalService.retrieve("Bakso", threshold=0.40)
        self.assertIsNotNone(fuzzy)
        self.assertIn("bakso", fuzzy["food_name"].lower())

        self.assertIsNone(NutritionRetrievalService.retrieve("Makanan_Khayalan_Antariksa_9999", threshold=0.40))

    def test_tc_wb_041_042_043_044_detection_and_nutrition_helpers(self):
        self.assertTrue(DetectionService._is_human_false_positive([100, 100, 300, 300], [[90, 90, 310, 310]]))
        self.assertFalse(DetectionService._is_human_false_positive([100, 100, 300, 300], [[500, 500, 700, 700]]))
        self.assertFalse(DetectionService._is_human_false_positive([100, 100, 300, 300], []))

        with patch("api.services.food_catalog_service.FoodCatalogService.find_approved_match", return_value=None):
            DetectionService.clear_fast_cache()
            fast = DetectionService.get_fast_nutrition("Ayam_Bakar")
            self.assertGreater(fast["calories"], 0)
            self.assertEqual(fast["source"], "csv")

        parsed_portion = detection_nutrition.parse_portion_response(
            '{"portion_grams": 150, "fiber_per_100g": 2.5, "sugar_per_100g": 1.0}'
        )
        self.assertEqual(parsed_portion["portion_grams"], 150.0)
        self.assertEqual(parsed_portion["fiber_per_100g"], 2.5)

        capped_portion = detection_nutrition.parse_portion_response('{"portion_grams": 99999}')
        self.assertEqual(capped_portion["portion_grams"], 1500.0)

        ai_raw = """```json
        {
            "food_name": "Gado-Gado",
            "food_portion": {"serving_size": 250, "serving_unit": "g"},
            "food_nutrition": {"calories": 320, "protein": 12, "fat": 14, "carbs": 38, "fiber": 6, "sugar": 8}
        }
        ```"""
        parsed_ai = detection_nutrition.parse_ai_nutrition_response(ai_raw, "ai_9router")
        self.assertEqual(parsed_ai["ai_food_name"], "Gado-Gado")
        self.assertEqual(parsed_ai["serving_size"], 250.0)
        self.assertEqual(parsed_ai["calories"], 320.0)

    def test_tc_wb_050_051_detection_controllers_require_patient_auth(self):
        rf = APIRequestFactory()
        patient = _make_patient()
        img = Image.new("RGB", (128, 128), color=(200, 200, 200))
        buf = io.BytesIO()
        img.save(buf, format="JPEG")
        uploaded = SimpleUploadedFile("food.jpg", buf.getvalue(), content_type="image/jpeg")

        fake_frame_result = {"status": "success", "detections": [], "count": 0, "person_detected": False}
        with patch.object(DetectionService, "detect_frame", return_value=fake_frame_result):
            req = rf.post("/api/detect-food/?fast=1", {"image": uploaded})
            force_authenticate(req, user=patient)
            resp = detect_food_api(req)
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(resp.data["status"], "success")

            req_frame = rf.post("/api/detect-frame/", {"image": SimpleUploadedFile("f.jpg", buf.getvalue(), content_type="image/jpeg")})
            force_authenticate(req_frame, user=patient)
            resp_frame = detect_frame_api(req_frame)
            self.assertEqual(resp_frame.status_code, 200)
            self.assertEqual(resp_frame.data["status"], "success")

        req_empty = rf.post("/api/detect-food/", {})
        force_authenticate(req_empty, user=patient)
        self.assertEqual(detect_food_api(req_empty).status_code, 400)


class TestWhiteBoxNonFunctional(unittest.TestCase):
    """White box test suite for password hashing, signed tokens, and cache helpers."""

    def test_tc_wb_046_password_security_and_signed_token(self):
        raw_pass = "P@ssw0rdKuat123!"
        hashed = hash_password(raw_pass)
        self.assertNotEqual(raw_pass, hashed)
        self.assertTrue(verify_password(raw_pass, hashed))
        self.assertFalse(verify_password("wrong_password", hashed))

        token = sign_user_token("user-42")
        self.assertTrue(token.startswith("usr_"))
        self.assertEqual(verify_user_token(token), "user-42")

    def test_tc_wb_047_cache_operations_and_ttl(self):
        key = app_cache.key_profile(999)
        app_cache.set(key, {"nama": "Test Cache"}, ttl=60)
        self.assertEqual(app_cache.get(key)["nama"], "Test Cache")
        app_cache.delete(key)
        self.assertIsNone(app_cache.get(key))


if __name__ == "__main__":
    unittest.main()
