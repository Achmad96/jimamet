"""
Nutrition lookup & AI portion/macro estimation for detected food labels.
Separated from YOLO inference in detection_service.py for single responsibility.
"""

import io
import json
import logging
import math
import time

from api.services.ai_router import call_ninerouter, call_openrouter, is_ninerouter_configured

logger = logging.getLogger(__name__)

_TOTAL_AI_DEADLINE_SEC = 25.0
_PORTION_MAX_TOKENS = 512
_AI_NUTRITION_MAX_TOKENS = 512


def get_nutrition_data(food_name: str, pil_image=None) -> dict:
    """
    Resolve nutrition via nutritionist-validated catalog first, then TF-IDF CSV retrieval
    with AI portion/extras estimation, falling back to full AI nutrition estimation.
    """
    clean_name = food_name.replace("_", " ").lower()
    rag_food_ctx: dict = {"candidates": [], "context_text": ""}

    try:
        from api.services.food_catalog_service import FoodCatalogService

        validated = FoodCatalogService.find_approved_match(food_name)
        if validated:
            serving = float(validated.get("serving_grams") or 100)
            scale = serving / 100.0
            return {
                "calories": round(validated["calories_100g"] * scale, 1),
                "protein": round(validated["protein_100g"] * scale, 1),
                "carbs": round(validated["carbs_100g"] * scale, 1),
                "fat": round(validated["fat_100g"] * scale, 1),
                "fiber": round(validated["fiber_100g"] * scale, 1),
                "sugar": round(validated["sugar_100g"] * scale, 1),
                "serving_size": round(serving),
                "serving_unit": "g",
                "source": "nutritionist",
                "matched_food_name": validated["food_name"],
            }
    except Exception as exc:
        logger.warning("Validated catalog lookup skipped: %s", exc)

    try:
        from api.services.rag_service import RAGService

        rag_food_ctx = RAGService.retrieve_food_rag_context(food_name, top_k=5)
    except Exception as rag_exc:
        logger.warning("RAG food context retrieval skipped for '%s': %s", food_name, rag_exc)

    rag_refs = [c["food_name"] for c in rag_food_ctx.get("candidates", [])[:3]]
    rag_context_text = rag_food_ctx.get("context_text", "")

    try:
        from api.services.nutrition_retrieval_service import NutritionRetrievalService

        match = NutritionRetrievalService.retrieve(food_name, threshold=0.40)
        if match:
            matched_name = match.get("food_name", food_name)
            cal_100 = match.get("energy_100g", 0.0)
            protein_100 = match.get("protein_100g", 0.0)
            carbs_100 = match.get("carbs_100g", 0.0)
            fat_100 = match.get("fat_100g", 0.0)

            portion_extras = estimate_portion_and_extras(
                matched_name,
                pil_image,
                rag_context=rag_context_text,
            )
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
                "rag_references": rag_refs,
            }
    except Exception as exception:
        logger.error("Error during TF-IDF nutrition retrieval: %s", exception)

    ai_res = get_nutrition_from_ai(clean_name, rag_context=rag_context_text)
    ai_res["rag_references"] = rag_refs
    return ai_res


def estimate_portion_and_extras(food_name: str, pil_image=None, rag_context: str = "") -> dict:
    """Estimate portion size (grams) plus fiber/sugar per 100g via 9Router (with optional OpenRouter fallback)."""
    rag_block = f"\n{rag_context}\n" if rag_context else ""
    prompt_text = (
        f"Lihat gambar makanan ini. Makanan yang terdeteksi adalah '{food_name}'.\n"
        f"{rag_block}"
        "Tugas Anda:\n"
        "1. Estimasi berat total porsi makanan tersebut yang terlihat di gambar (dalam gram).\n"
        "   Patokan porsi Indonesia: 1 piring nasi/mie ~250-350g, 1 mangkuk soto/bakso ~300-400g, "
        "1 potong ayam/ikan ~100-150g, 1 potong gorengan/kue ~40-80g, 1 sdm sambal ~15-25g.\n"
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
            # Resize full-res photos before base64 upload so AI portion calls stay fast & small
            resized = pil_image.copy()
            resized.thumbnail((800, 800))
            buf = io.BytesIO()
            resized.convert("RGB").save(buf, format="JPEG", quality=75, optimize=True)
            image_bytes = buf.getvalue()
        except Exception as e:
            logger.error("Failed to encode image for AI: %s", e)

    deadline = time.monotonic() + _TOTAL_AI_DEADLINE_SEC
    ninerouter_responded = False

    if is_ninerouter_configured():
        rem = deadline - time.monotonic()
        if rem >= 2.0:
            raw = call_ninerouter(
                [{"role": "user", "content": prompt_text}],
                max_tokens=_PORTION_MAX_TOKENS,
                timeout=max(4, int(min(18, rem))),
                image_bytes=image_bytes,
                reasoning_effort="none",
            )
            if raw is not None:
                ninerouter_responded = True
                parsed = parse_portion_response(raw)
                if parsed:
                    return parsed

    # Fall back to paid OpenRouter only when 9Router is unconfigured or unreachable, not on parse errors
    if not ninerouter_responded:
        rem = deadline - time.monotonic()
        if rem >= 2.0:
            raw = call_openrouter(
                [{"role": "user", "content": prompt_text}],
                max_tokens=_PORTION_MAX_TOKENS,
                timeout=max(4, int(min(10, rem))),
            )
            parsed = parse_portion_response(raw) if raw else None
            if parsed:
                return parsed

    logger.warning("Portion estimation failed for '%s', using defaults.", food_name)
    return defaults


def _strip_json_fences(raw_text: str) -> str:
    text = (raw_text or "").strip()
    if text.startswith("```json"):
        text = text.replace("```json", "", 1).replace("```", "").strip()
    elif text.startswith("```"):
        text = text.replace("```", "").strip()
    # Extract outermost JSON object when an LLM wraps prose before/after the braces
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        return text[start : end + 1]
    return text


def _safe_nonneg_float(val, default: float = 0.0, max_val: float = 20000.0) -> float:
    if isinstance(val, bool):
        return default
    try:
        num = float(val)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(num) or num < 0:
        return default
    return round(min(num, max_val), 2)


def parse_portion_response(raw_text: str) -> dict | None:
    try:
        data = json.loads(_strip_json_fences(raw_text))
        if not isinstance(data, dict):
            return None
        portion_grams = _safe_nonneg_float(data.get("portion_grams", 100), default=100.0, max_val=1500.0)
        if portion_grams <= 0:
            portion_grams = 100.0
        return {
            "portion_grams": portion_grams,
            "fiber_per_100g": _safe_nonneg_float(data.get("fiber_per_100g", 0), default=0.0, max_val=100.0),
            "sugar_per_100g": _safe_nonneg_float(data.get("sugar_per_100g", 0), default=0.0, max_val=100.0),
        }
    except Exception as e:
        logger.error("Failed to parse portion response: %s", e)
        return None


def get_nutrition_from_ai(food_name: str, rag_context: str = "") -> dict:
    """Full AI nutrition estimation fallback for foods missing from CSV, grounded by RAG references."""
    rag_section = (
        f"\n{rag_context}\n"
        "Gunakan angka referensi pangan Indonesia terdekat di atas sebagai jangkar perhitungan gizi.\n"
        if rag_context
        else ""
    )
    system_prompt = (
        "Anda adalah ahli gizi profesional Indonesia. "
        f"Berikan estimasi nutrisi lengkap untuk 1 porsi standar makanan: '{food_name}'.\n"
        f"{rag_section}"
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

    deadline = time.monotonic() + _TOTAL_AI_DEADLINE_SEC
    ninerouter_responded = False

    if is_ninerouter_configured():
        rem = deadline - time.monotonic()
        if rem >= 2.0:
            raw = call_ninerouter(
                [{"role": "user", "content": system_prompt}],
                max_tokens=_AI_NUTRITION_MAX_TOKENS,
                timeout=max(4, int(min(18, rem))),
                reasoning_effort="none",
            )
            if raw is not None:
                ninerouter_responded = True
                source_label = "rag_ai_9router" if rag_context else "ai_9router"
                parsed = parse_ai_nutrition_response(raw, source_label)
                if parsed:
                    return parsed

    if not ninerouter_responded:
        rem = deadline - time.monotonic()
        if rem >= 2.0:
            raw = call_openrouter(
                [{"role": "user", "content": system_prompt}],
                max_tokens=_AI_NUTRITION_MAX_TOKENS,
                timeout=max(4, int(min(10, rem))),
            )
            source_label = "rag_ai_openrouter" if rag_context else "ai_openrouter"
            parsed = parse_ai_nutrition_response(raw, source_label) if raw else None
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


def parse_ai_nutrition_response(raw_text: str, source_label: str) -> dict | None:
    try:
        data = json.loads(_strip_json_fences(raw_text))
        if not isinstance(data, dict):
            return None
        ai_food_name = data.get("food_name")
        portion = data.get("food_portion") if isinstance(data.get("food_portion"), dict) else {}
        nutrition = data.get("food_nutrition") if isinstance(data.get("food_nutrition"), dict) else {}
        src = nutrition if (portion and nutrition) else data
        portion_src = portion if (portion and nutrition) else data

        result = {
            "calories": _safe_nonneg_float(src.get("calories", 0), default=0.0, max_val=20000.0),
            "protein": _safe_nonneg_float(src.get("protein", 0), default=0.0, max_val=5000.0),
            "carbs": _safe_nonneg_float(src.get("carbs", 0), default=0.0, max_val=5000.0),
            "fat": _safe_nonneg_float(src.get("fat", 0), default=0.0, max_val=5000.0),
            "fiber": _safe_nonneg_float(src.get("fiber", 0), default=0.0, max_val=5000.0),
            "sugar": _safe_nonneg_float(src.get("sugar", 0), default=0.0, max_val=5000.0),
            "serving_size": _safe_nonneg_float(portion_src.get("serving_size", 100), default=100.0, max_val=5000.0),
            "serving_unit": str(portion_src.get("serving_unit") or "g")[:24],
            "source": source_label,
        }
        if ai_food_name:
            result["ai_food_name"] = str(ai_food_name)[:200]
        return result
    except Exception as e:
        logger.error("Failed to parse AI nutrition response: %s", e)
        return None
