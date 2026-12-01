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

