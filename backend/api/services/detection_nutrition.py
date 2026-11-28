"""
Nutrition lookup & AI portion/macro estimation for detected food labels.
Separated from YOLO inference in detection_service.py for single responsibility.
"""

import io
import json
import logging
import os
import threading
import time

from api.services.ai_router import call_ninerouter, call_openrouter, is_ninerouter_configured

logger = logging.getLogger(__name__)

_shared_genai_client = None
_genai_lock = threading.Lock()
_GEMINI_MODELS = ["gemini-3.5-flash-lite"]


def get_shared_genai_client(genai_mod, api_key: str):
    """Thread-safe lazy singleton for the Google GenAI client."""
    global _shared_genai_client
    if _shared_genai_client is None:
        with _genai_lock:
            if _shared_genai_client is None:
                _shared_genai_client = genai_mod.Client(api_key=api_key)
    return _shared_genai_client


def get_nutrition_data(food_name: str, pil_image=None, portion_estimator=None) -> dict:
    """
    Resolve nutrition via TF-IDF CSV retrieval first, then AI portion/extras estimation.
    Falls back to full AI nutrition estimation if no CSV match exceeds threshold.
    """
    clean_name = food_name.replace("_", " ").lower()

    try:
        from api.services.nutrition_retrieval_service import NutritionRetrievalService

        match = NutritionRetrievalService.retrieve(food_name, threshold=0.40)
        if match:
            matched_name = match.get("food_name", food_name)
            cal_100 = match.get("energy_100g", 0.0)
            protein_100 = match.get("protein_100g", 0.0)
            carbs_100 = match.get("carbs_100g", 0.0)
            fat_100 = match.get("fat_100g", 0.0)
            similarity_score = match.get("similarity_score", 1.0)
            match_type = match.get("match_type", "tfidf_cosine")

            estimator = portion_estimator or estimate_portion_and_extras
            portion_extras = estimator(matched_name, pil_image)
            portion_grams = portion_extras.get("portion_grams", 100)
            fiber_100 = portion_extras.get("fiber_per_100g", 0)
            sugar_100 = portion_extras.get("sugar_per_100g", 0)

            scale = portion_grams / 100.0
            return {
                "calories": round(cal_100 * scale, 1),
                "protein": round(protein_100 * scale, 1),
                "carbs": round(carbs_100 * scale, 1),
                "fat": round(fat_100 * scale, 1),
                "fiber": round(fiber_100 * scale, 1),
                "sugar": round(sugar_100 * scale, 1),
                "serving_size": portion_grams,
                "serving_unit": "g",
                "source": "csv",
                "matched_food_name": matched_name,
                "retrieval_score": similarity_score,
                "retrieval_method": match_type,
            }
    except Exception as exception:
        logger.error("Error during TF-IDF nutrition retrieval: %s", exception)

    return get_nutrition_from_ai(clean_name)


def estimate_portion_and_extras(food_name: str, pil_image=None) -> dict:
    """Estimate portion size (grams) plus fiber/sugar per 100g via 9Router, Gemini, or OpenRouter."""
    prompt_text = (
        f"Lihat gambar makanan ini. Makanan yang terdeteksi adalah '{food_name}'.\n"
        "Tugas Anda:\n"
        "1. Estimasi berat total porsi makanan tersebut yang terlihat di gambar (dalam gram).\n"
        "2. Estimasi kandungan serat (fiber) per 100 gram untuk makanan ini.\n"
        "3. Estimasi kandungan gula (sugar) per 100 gram untuk makanan ini.\n"
        "RESPONS WAJIB berupa JSON murni (tanpa markdown, tanpa teks tambahan):\n"
        "{\n"
        '  "portion_grams": <berat porsi dalam gram>,\n'
        '  "fiber_per_100g": <gram serat per 100g>,\n'
        '  "sugar_per_100g": <gram gula per 100g>\n'
        "}\n"
        "Semua nilai WAJIB berupa angka (int/float), bukan string."
    )
    defaults = {"portion_grams": 100, "fiber_per_100g": 0, "sugar_per_100g": 0}

    image_bytes = None
    if pil_image is not None:
        try:
            buf = io.BytesIO()
            pil_image.save(buf, format="JPEG")
            image_bytes = buf.getvalue()
        except Exception as e:
            logger.error("Failed to encode image for AI: %s", e)

    if is_ninerouter_configured():
        raw = call_ninerouter([{"role": "user", "content": prompt_text}], timeout=20, image_bytes=image_bytes, reasoning_effort="minimal")
        parsed = parse_portion_response(raw) if raw else None
        if parsed:
            return parsed

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if api_key:
        import google.genai as genai
        from google.genai import types as genai_types

        parsed = _call_gemini_portion(genai, genai_types, api_key, prompt_text, image_bytes, food_name)
        if parsed:
            return parsed

    raw = call_openrouter([{"role": "user", "content": prompt_text}], timeout=10)
    parsed = parse_portion_response(raw) if raw else None
    if parsed:
        return parsed

    logger.warning("Portion estimation failed for '%s', using defaults.", food_name)
    return defaults


def _call_gemini_portion(genai, genai_types, api_key, prompt_text, image_bytes, food_name) -> dict | None:
    client = get_shared_genai_client(genai, api_key)
    parts = []
    if image_bytes:
        parts.append(genai_types.Part.from_bytes(data=image_bytes, mime_type="image/jpeg"))
    parts.append(genai_types.Part.from_text(text=prompt_text))

    for model_name in _GEMINI_MODELS:
        for attempt in range(3):
            try:
                response = client.models.generate_content(model=model_name, contents=parts)
                return parse_portion_response(response.text)
            except Exception as e:
                error_str = str(e)
                is_503 = "503" in error_str or "UNAVAILABLE" in error_str
                if is_503 and attempt < 2:
                    wait = (attempt + 1) * 1.5
                    logger.warning("Gemini %s portion 503 for '%s' (attempt %d/3). Retrying in %ss...", model_name, food_name, attempt + 1, wait)
                    time.sleep(wait)
                    continue
                logger.error("Gemini %s portion failed for '%s': %s", model_name, food_name, e)
                break
    return None


def _strip_json_fences(raw_text: str) -> str:
    text = raw_text.strip()
    if text.startswith("```json"):
        text = text.replace("```json", "").replace("```", "").strip()
    elif text.startswith("```"):
        text = text.replace("```", "").strip()
    return text


def parse_portion_response(raw_text: str) -> dict | None:
    try:
        data = json.loads(_strip_json_fences(raw_text))
        result = {
            "portion_grams": float(data.get("portion_grams", 100)),
            "fiber_per_100g": float(data.get("fiber_per_100g", 0)),
            "sugar_per_100g": float(data.get("sugar_per_100g", 0)),
        }
        if result["portion_grams"] <= 0 or result["portion_grams"] > 5000:
            result["portion_grams"] = 100
        return result
    except Exception as e:
        logger.error("Failed to parse portion response: %s", e)
        return None


def get_nutrition_from_ai(food_name: str) -> dict:
    """Full AI nutrition estimation fallback for foods missing from CSV."""
    system_prompt = (
        "Anda adalah ahli gizi profesional Indonesia. "
        f"Berikan estimasi nutrisi lengkap untuk 1 porsi standar makanan: '{food_name}'. "
        "RESPONS WAJIB berupa JSON murni (tanpa markdown, tanpa teks tambahan). "
        "Gunakan struktur berikut PERSIS:\n"
        "{\n"
        '  "food_name": "<nama makanan dalam Bahasa Indonesia>",\n'
        '  "food_portion": {\n'
        '    "serving_size": <jumlah porsi dalam angka>,\n'
        '    "serving_unit": "<satuan: g, ml, pcs, atau slice>"\n'
        "  },\n"
        '  "food_nutrition": {\n'
        '    "calories": <kkal per porsi>,\n'
        '    "protein": <gram>,\n'
        '    "carbs": <gram>,\n'
        '    "fat": <gram>,\n'
        '    "fiber": <gram>,\n'
        '    "sugar": <gram>\n'
        "  }\n"
        "}\n"
        "Semua nilai numerik WAJIB berupa angka (int/float), bukan string."
    )

    if is_ninerouter_configured():
        raw = call_ninerouter([{"role": "user", "content": system_prompt}], timeout=20, reasoning_effort="minimal")
        parsed = parse_ai_nutrition_response(raw, "ai_9router") if raw else None
        if parsed:
            return parsed

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if api_key:
        import google.genai as genai

        parsed = _call_gemini_nutrition(genai, api_key, system_prompt, food_name)
        if parsed:
            return parsed

    raw = call_openrouter([{"role": "user", "content": system_prompt}], timeout=10)
    parsed = parse_ai_nutrition_response(raw, "ai_openrouter") if raw else None
    if parsed:
        return parsed

    logger.error("All AI providers failed for '%s'.", food_name)
    return {
        "calories": 0,
        "protein": 0,
        "carbs": 0,
        "fat": 0,
        "fiber": 0,
        "sugar": 0,
        "serving_size": 0,
        "serving_unit": "g",
        "source": "unavailable",
    }


def _call_gemini_nutrition(genai, api_key: str, prompt: str, food_name: str) -> dict | None:
    client = get_shared_genai_client(genai, api_key)
    for model_name in _GEMINI_MODELS:
        for attempt in range(3):
            try:
                response = client.models.generate_content(model=model_name, contents=prompt)
                return parse_ai_nutrition_response(response.text, "ai_gemini")
            except Exception as e:
                error_str = str(e)
                is_503 = "503" in error_str or "UNAVAILABLE" in error_str
                if is_503 and attempt < 2:
                    wait = (attempt + 1) * 1.5
                    logger.warning("Gemini %s returned 503 for '%s' (attempt %d/3). Retrying in %ss...", model_name, food_name, attempt + 1, wait)
                    time.sleep(wait)
                    continue
                logger.error("Gemini %s failed for '%s': %s", model_name, food_name, e)
                break
    return None


def parse_ai_nutrition_response(raw_text: str, source_label: str) -> dict | None:
    try:
        data = json.loads(_strip_json_fences(raw_text))
        ai_food_name = data.get("food_name")
        portion = data.get("food_portion", {})
        nutrition = data.get("food_nutrition", {})
        src = nutrition if (portion and nutrition) else data
        portion_src = portion if (portion and nutrition) else data

        result = {
            "calories": float(src.get("calories", 0)),
            "protein": float(src.get("protein", 0)),
            "carbs": float(src.get("carbs", 0)),
            "fat": float(src.get("fat", 0)),
            "fiber": float(src.get("fiber", 0)),
            "sugar": float(src.get("sugar", 0)),
            "serving_size": float(portion_src.get("serving_size", 0)),
            "serving_unit": str(portion_src.get("serving_unit", "g")),
            "source": source_label,
        }
        if ai_food_name:
            result["ai_food_name"] = ai_food_name
        return result
    except Exception as e:
        logger.error("Failed to parse AI nutrition response: %s", e)
        return None
