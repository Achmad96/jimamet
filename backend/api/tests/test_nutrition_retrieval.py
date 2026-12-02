import csv
import os
import re
import unittest
from unittest.mock import patch
from api.services.nutrition_retrieval_service import NutritionRetrievalService
from api.services import detection_nutrition


class TestNutritionRetrievalService(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        NutritionRetrievalService.initialize()

    def test_exact_match(self):
        """Exact matches should have similarity_score == 1.0 and match_type == 'exact'."""
        result = NutritionRetrievalService.retrieve("Ayam_Bakar")
        self.assertIsNotNone(result)
        self.assertEqual(result["food_name"].lower(), "ayam bakar")
        self.assertEqual(result["similarity_score"], 1.0)
        self.assertEqual(result["match_type"], "exact")
        self.assertGreater(result["energy_100g"], 0)

    def test_exact_match_tempe_mendoan(self):
        result = NutritionRetrievalService.retrieve("Tempe_Mendoan")
        self.assertIsNotNone(result)
        self.assertEqual(result["food_name"].lower(), "tempe mendoan")
        self.assertEqual(result["similarity_score"], 1.0)

    def test_fuzzy_match_rendang(self):
        """Fuzzy TF-IDF match for 'Rendang' should retrieve beef rendang."""
        result = NutritionRetrievalService.retrieve("Rendang", threshold=0.40)
        self.assertIsNotNone(result)
        self.assertIn("rendang", result["food_name"].lower())
        self.assertGreaterEqual(result["similarity_score"], 0.40)

    def test_fuzzy_match_bakso(self):
        result = NutritionRetrievalService.retrieve("Bakso", threshold=0.40)
        self.assertIsNotNone(result)
        self.assertIn("bakso", result["food_name"].lower())

    def test_unknown_food_returns_none(self):
        """Unknown or nonsensical foods should fall below the threshold and return None."""
        result = NutritionRetrievalService.retrieve("Cosmic_Quantum_Soup_12345", threshold=0.40)
        self.assertIsNone(result)

    def test_csv_dataset_physical_per_100g_invariants(self):
        """Every CSV record must represent physically valid per-100g values (never per-serving)."""
        csv_path = NutritionRetrievalService._find_csv_path()
        self.assertIsNotNone(csv_path)
        self.assertTrue(os.path.exists(csv_path))

        seen_keys = set()
        with open(csv_path, newline="", encoding="utf-8") as f:
            for row_num, row in enumerate(csv.DictReader(f), start=2):
                name = row["food_name"].strip()
                norm_key = re.sub(r"[^a-z0-9]+", " ", name.lower()).strip()
                self.assertNotIn(norm_key, seen_keys, f"Duplicate normalized entry at line {row_num}: {name}")
                seen_keys.add(norm_key)

                cal = NutritionRetrievalService._parse_val(row.get("energy"))
                fat = NutritionRetrievalService._parse_val(row.get("total_fat"))
                carbs = NutritionRetrievalService._parse_val(row.get("total_carbohydrates"))
                protein = NutritionRetrievalService._parse_val(row.get("protein"))
                atwater = (4.0 * protein) + (4.0 * carbs) + (9.0 * fat)

                self.assertGreaterEqual(cal, 0.0, f"L{row_num} {name}: negative calories")
                self.assertLessEqual(cal, 900.0, f"L{row_num} {name}: >900 kcal/100g (per-serving leak?)")
                self.assertLessEqual(
                    protein + carbs + fat,
                    100.0,
                    f"L{row_num} {name}: P+C+F={protein + carbs + fat:.1f}g > 100g",
                )
                self.assertLessEqual(cal, atwater + 35.0, f"L{row_num} {name}: cal={cal} far above Atwater={atwater:.1f}")
                self.assertLessEqual(atwater - cal, 55.0, f"L{row_num} {name}: cal={cal} far below Atwater={atwater:.1f}")

    @patch("api.services.food_catalog_service.FoodCatalogService.find_approved_match", return_value=None)
    @patch(
        "api.services.detection_nutrition.estimate_portion_and_extras",
        return_value={"portion_grams": 380, "fiber_per_100g": 1.8, "sugar_per_100g": 3.5},
    )
    def test_nasi_goreng_realistic_calories_for_plate(self, _mock_portion, _mock_validated):
        """Regression: 380g Nasi Goreng plate must yield ~638 kcal, never 1900 kcal."""
        data = detection_nutrition.get_nutrition_data("Nasi_Goreng")
        self.assertEqual(data["source"], "csv")
        self.assertEqual(data["matched_food_name"].lower(), "nasi goreng")
        self.assertGreaterEqual(data["calories"], 500.0)
        self.assertLessEqual(data["calories"], 850.0)
        self.assertLessEqual(data["fat"], 45.0)

    def test_indonesian_yolo_classes_do_not_collide_with_instant_noodles_or_bumbu(self):
        """Core Indonesian dishes must hit exact per-100g rows instead of Indomie/Pop Mie/bumbu."""
        forbidden_brands = ("indomie", "pop mie", "sedaap", "piattos", "bumbu", "ayam brand")
        checks = {
            "Ayam_Geprek": (180, 320),
            "Bakmi_Jawa": (120, 230),
            "Batagor": (180, 310),
            "Dendeng_Balado": (210, 360),
            "Dendeng_Batokok": (200, 350),
            "Gurame_Asam_Manis": (110, 230),
            "Kepiting_Saus_Padang": (90, 200),
            "Mie_Goreng": (120, 240),
            "Nasi_Kuning": (120, 230),
            "Nasi_Padang": (130, 250),
            "Nasi_Pecel": (100, 220),
            "Pisang_Goreng": (160, 290),
            "Sambal_Matah": (110, 260),
            "Sambal_Terasi": (70, 200),
            "Sayur_Asem": (20, 80),
            "Sayur_Lodeh": (40, 120),
            "Seblak": (90, 220),
            "Soto_Ayam": (50, 160),
            "Tahu_Bulat": (130, 260),
            "Tahu_Gejrot": (80, 200),
            "Tahu_Tek": (110, 230),
        }
        for label, (lo, hi) in checks.items():
            res = NutritionRetrievalService.retrieve(label, threshold=0.40)
            self.assertIsNotNone(res, f"Missing match for {label}")
            matched_low = res["food_name"].lower()
            self.assertEqual(res["match_type"], "exact", f"{label} fell back to fuzzy match '{res['food_name']}'")
            for brand in forbidden_brands:
                self.assertNotIn(brand, matched_low, f"{label} wrongly matched '{res['food_name']}'")
            self.assertGreaterEqual(res["energy_100g"], lo, f"{label} energy_100g too low: {res['energy_100g']}")
            self.assertLessEqual(res["energy_100g"], hi, f"{label} energy_100g too high: {res['energy_100g']}")

    def test_parse_portion_response_caps_single_serving_grams(self):
        parsed = detection_nutrition.parse_portion_response(
            '{"portion_grams": 4500, "fiber_per_100g": 2.0, "sugar_per_100g": 3.0}'
        )
        self.assertIsNotNone(parsed)
        self.assertEqual(parsed["portion_grams"], 1500.0)

    @patch("api.services.food_catalog_service.FoodCatalogService.find_approved_match", return_value=None)
    @patch(
        "api.services.detection_nutrition.estimate_portion_and_extras",
        return_value={"portion_grams": 100, "fiber_per_100g": 1.5, "sugar_per_100g": 2.0},
    )
    def test_detection_service_integration(self, _mock_portion, _mock_validated):
        """get_nutrition_data should use TF-IDF retrieval without live network calls."""
        data = detection_nutrition.get_nutrition_data("Ayam_Bakar")
        self.assertIsNotNone(data)
        self.assertEqual(data["source"], "csv")
        self.assertIn("matched_food_name", data)
        self.assertGreater(data["calories"], 0)


if __name__ == "__main__":
    unittest.main()

