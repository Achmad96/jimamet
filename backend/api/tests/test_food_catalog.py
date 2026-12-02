import os
import tempfile
import unittest
from unittest.mock import patch

from django.core.cache import cache
from rest_framework.test import APIClient

from api.models.validated_food_model import ValidatedFoodModel
from api.services import DetectionService, detection_nutrition
from api.services.nutrition_retrieval_service import NutritionRetrievalService
from api.supabase_auth import AhliGiziUser, SupabaseUser

SAMPLE_UUID = "00000000-0000-0000-0000-000000000099"


class TestFoodCatalogAndValidation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        NutritionRetrievalService.initialize()

    def setUp(self):
        cache.clear()
        DetectionService.clear_fast_cache()
        self._tmpdir = tempfile.TemporaryDirectory()
        self._db_file = os.path.join(self._tmpdir.name, "test_validated_foods.sqlite3")
        self._orig_fallback = ValidatedFoodModel._use_sqlite_fallback
        ValidatedFoodModel._use_sqlite_fallback = True
        ValidatedFoodModel._sqlite_ready = False
        self._path_patcher = patch.object(ValidatedFoodModel, "_sqlite_path", return_value=self._db_file)
        self._path_patcher.start()

        self.client = APIClient()
        self.patient_a = SupabaseUser({"id": "user-a", "username": "alice", "email": "a@test.id", "full_name": "Alice"})
        self.patient_b = SupabaseUser({"id": "user-b", "username": "bob", "email": "b@test.id", "full_name": "Bob"})
        self.nutritionist = AhliGiziUser(
            {"id": "doc-1", "username": "drsarah", "email": "d@test.id", "full_name": "Dr. Sarah, S.Gz"}
        )

    def tearDown(self):
        self._path_patcher.stop()
        ValidatedFoodModel._use_sqlite_fallback = self._orig_fallback
        ValidatedFoodModel._sqlite_ready = False
        cache.clear()
        DetectionService.clear_fast_cache()
        self._tmpdir.cleanup()

    def test_endpoints_require_auth_and_valid_uuid(self):
        self.assertEqual(self.client.get("/api/food/catalog/search/?q=ayam").status_code, 401)
        self.assertEqual(self.client.get("/api/food/requests/").status_code, 401)
        self.assertEqual(self.client.post("/api/food/requests/", {}, format="json").status_code, 401)
        self.assertEqual(self.client.patch(f"/api/food/requests/{SAMPLE_UUID}/", {}, format="json").status_code, 401)
        self.assertEqual(self.client.delete(f"/api/food/requests/{SAMPLE_UUID}/").status_code, 401)

        self.client.force_authenticate(user=self.nutritionist)
        self.assertEqual(self.client.patch("/api/food/requests/not-a-uuid/", {}, format="json").status_code, 404)
        self.assertEqual(self.client.delete("/api/food/requests/not-a-uuid/").status_code, 404)

    def test_catalog_search_merges_nutritionist_priority_and_deduplicates_csv(self):
        self.client.force_authenticate(user=self.patient_a)
        csv_resp = self.client.get("/api/food/catalog/search/?q=Ayam%20Bakar")
        self.assertEqual(csv_resp.status_code, 200)
        csv_items = csv_resp.json()["results"]
        self.assertTrue(any(r["food_name"].lower() == "ayam bakar" and r["source"] == "dataset" for r in csv_items))

        # Nutritionist adds validated override for Ayam Bakar
        self.client.force_authenticate(user=self.nutritionist)
        create_resp = self.client.post(
            "/api/food/requests/",
            {
                "food_name": "Ayam Bakar",
                "calories_100g": 215,
                "protein_100g": 27.5,
                "carbs_100g": 4.2,
                "fat_100g": 9.8,
                "fiber_100g": 0.5,
                "sugar_100g": 2.1,
                "serving_grams": 120,
            },
            format="json",
        )
        self.assertEqual(create_resp.status_code, 201)

        # Duplicate approved entry must be rejected
        dup_resp = self.client.post(
            "/api/food/requests/",
            {"food_name": "ayam  bakar", "calories_100g": 200},
            format="json",
        )
        self.assertEqual(dup_resp.status_code, 400)

        self.client.force_authenticate(user=self.patient_a)
        merged = self.client.get("/api/food/catalog/search/?q=Ayam%20Bakar").json()["results"]
        exact_matches = [r for r in merged if r["food_name"].lower() == "ayam bakar"]
        self.assertEqual(len(exact_matches), 1)
        self.assertEqual(exact_matches[0]["source"], "nutritionist")
        self.assertEqual(exact_matches[0]["calories_100g"], 215.0)
        self.assertEqual(exact_matches[0]["validated_by"], "Dr. Sarah, S.Gz")

    def test_patient_request_lifecycle_and_nutritionist_validation(self):
        # 1. Patient A submits missing local dish
        self.client.force_authenticate(user=self.patient_a)
        req_resp = self.client.post(
            "/api/food/requests/",
            {
                "food_name": "Bubur Tinutuan Manado",
                "request_notes": "1 mangkuk sedang tanpa ikan asin",
            },
            format="json",
        )
        self.assertEqual(req_resp.status_code, 201)
        created = req_resp.json()
        item_id = created["id"]
        self.assertEqual(created["status"], "pending")
        self.assertEqual(created["requester_name"], "Alice")

        # Duplicate pending request from same patient blocked
        dup_pending = self.client.post(
            "/api/food/requests/",
            {"food_name": "bubur tinutuan manado"},
            format="json",
        )
        self.assertEqual(dup_pending.status_code, 400)

        # Patient B cannot see or delete Patient A's request, and patients cannot PATCH
        self.client.force_authenticate(user=self.patient_b)
        self.assertEqual(self.client.get("/api/food/requests/").json()["items"], [])
        self.assertEqual(self.client.delete(f"/api/food/requests/{item_id}/").status_code, 403)
        self.assertEqual(
            self.client.patch(f"/api/food/requests/{item_id}/", {"status": "approved", "calories_100g": 90}, format="json").status_code,
            403,
        )

        # 2. Nutritionist sees pending count via counts_only and validates nutrition
        self.client.force_authenticate(user=self.nutritionist)
        counts_only_resp = self.client.get("/api/food/requests/?counts_only=1").json()
        self.assertEqual(counts_only_resp["items"], [])
        self.assertEqual(counts_only_resp["counts"]["pending"], 1)
        self.assertGreaterEqual(counts_only_resp["counts"]["dataset"], 500)

        # Out-of-bounds calories (>900) rejected
        bad_patch = self.client.patch(
            f"/api/food/requests/{item_id}/",
            {"status": "approved", "calories_100g": 950},
            format="json",
        )
        self.assertEqual(bad_patch.status_code, 400)

        approve_resp = self.client.patch(
            f"/api/food/requests/{item_id}/",
            {
                "status": "approved",
                "calories_100g": 78,
                "protein_100g": 3.2,
                "carbs_100g": 14.5,
                "fat_100g": 1.1,
                "fiber_100g": 2.6,
                "sugar_100g": 1.4,
                "serving_grams": 250,
            },
            format="json",
        )
        self.assertEqual(approve_resp.status_code, 200)
        self.assertEqual(approve_resp.json()["status"], "approved")

        # Approved catalog entry cannot be deleted by patient
        self.client.force_authenticate(user=self.patient_a)
        self.assertEqual(self.client.delete(f"/api/food/requests/{item_id}/").status_code, 400)

        # Searchable by all patients AND used by both photo & fast live-camera detection
        self.client.force_authenticate(user=self.patient_b)
        found = self.client.get("/api/food/catalog/search/?q=Tinutuan").json()["results"]
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]["food_name"], "Bubur Tinutuan Manado")
        self.assertEqual(found[0]["serving_grams"], 250)

        det_data = detection_nutrition.get_nutrition_data("Bubur_Tinutuan_Manado")
        self.assertEqual(det_data["source"], "nutritionist")
        self.assertEqual(det_data["serving_size"], 250)
        self.assertAlmostEqual(det_data["calories"], 195.0, places=1)

        fast_data = DetectionService.get_fast_nutrition("Bubur_Tinutuan_Manado")
        self.assertEqual(fast_data["source"], "nutritionist")
        self.assertAlmostEqual(fast_data["calories"], 195.0, places=1)

    def test_hyphen_normalization_edit_collision_macro_bounds_and_throttle(self):
        self.client.force_authenticate(user=self.nutritionist)
        f1 = self.client.post(
            "/api/food/requests/",
            {
                "food_name": "Gado-Gado Siram",
                "calories_100g": 162,
                "protein_100g": 7.4,
                "carbs_100g": 15.0,
                "fat_100g": 8.2,
                "sugar_100g": 4.0,
                "serving_grams": 200,
            },
            format="json",
        )
        self.assertEqual(f1.status_code, 201)

        # Space/underscore variant of Gado-Gado Siram must be caught as duplicate
        dup_hyphen = self.client.post(
            "/api/food/requests/",
            {"food_name": "Gado Gado Siram", "calories_100g": 150},
            format="json",
        )
        self.assertEqual(dup_hyphen.status_code, 400)

        # YOLO snake_case label matches hyphenated entry
        fast = DetectionService.get_fast_nutrition("Gado_Gado_Siram")
        self.assertEqual(fast["source"], "nutritionist")
        self.assertEqual(fast["matched_food_name"], "Gado-Gado Siram")

        # Create second approved entry and verify editing its name into Gado-Gado Siram is blocked
        f2 = self.client.post(
            "/api/food/requests/",
            {"food_name": "Rawon Daging Surabaya", "calories_100g": 120, "carbs_100g": 6.0},
            format="json",
        )
        self.assertEqual(f2.status_code, 201)
        f2_id = f2.json()["id"]

        collide_edit = self.client.patch(
            f"/api/food/requests/{f2_id}/",
            {"status": "approved", "food_name": "gado gado siram", "calories_100g": 120},
            format="json",
        )
        self.assertEqual(collide_edit.status_code, 400)

        # Impossible macro sum (>105g per 100g) and sugar > carbs rejected
        self.assertEqual(
            self.client.post(
                "/api/food/requests/",
                {
                    "food_name": "Uji Makro Salah",
                    "calories_100g": 400,
                    "protein_100g": 50,
                    "carbs_100g": 40,
                    "fat_100g": 30,
                },
                format="json",
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                "/api/food/requests/",
                {
                    "food_name": "Uji Gula Salah",
                    "calories_100g": 200,
                    "carbs_100g": 10,
                    "sugar_100g": 25,
                },
                format="json",
            ).status_code,
            400,
        )

        # Patient rate throttle blocks >10 POST requests per minute
        self.client.force_authenticate(user=self.patient_a)
        statuses = [
            self.client.post("/api/food/requests/", {"food_name": f"Menu Uji {i}"}, format="json").status_code
            for i in range(11)
        ]
        self.assertEqual(statuses[:10], [201] * 10)
        self.assertEqual(statuses[10], 429)

    def test_patient_cancel_pending_and_nutritionist_rejection(self):
        self.client.force_authenticate(user=self.patient_a)
        r1 = self.client.post("/api/food/requests/", {"food_name": "Kue Lapis Legit Spesial"}, format="json").json()
        self.assertEqual(self.client.delete(f"/api/food/requests/{r1['id']}/").status_code, 200)

        r2 = self.client.post("/api/food/requests/", {"food_name": "Minuman Tidak Jelas"}, format="json").json()
        self.client.force_authenticate(user=self.nutritionist)
        rej = self.client.patch(
            f"/api/food/requests/{r2['id']}/",
            {"status": "rejected", "rejection_reason": "Mohon sebutkan jenis minuman secara spesifik."},
            format="json",
        )
        self.assertEqual(rej.status_code, 200)
        self.assertEqual(rej.json()["status"], "rejected")

        # Rejected items must never appear in public catalog search
        search_res = self.client.get("/api/food/catalog/search/?q=Minuman%20Tidak%20Jelas").json()["results"]
        self.assertFalse(any(x["food_name"] == "Minuman Tidak Jelas" for x in search_res))

    def test_automatic_sqlite_fallback_when_supabase_table_missing(self):
        ValidatedFoodModel._use_sqlite_fallback = False
        with (
            patch("api.models.validated_food_model.settings.SUPABASE_REST_URL", "https://example.supabase.co/rest/v1"),
            patch("api.models.validated_food_model.settings.SUPABASE_KEY", "dummy-key"),
            patch(
                "api.models.validated_food_model.supabase.select",
                side_effect=RuntimeError("Supabase SELECT failed (404): PGRST205 Could not find table validated_foods"),
            ),
        ):
            rows = ValidatedFoodModel.list_approved()
            self.assertEqual(rows, [])
            self.assertTrue(ValidatedFoodModel._use_sqlite_fallback)
