"""
Business logic for NutriCoach AI predictions (9Router / Gemini / OpenRouter).
Session listings and details are cached for 30 seconds.
"""

import os
import re
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

logger = logging.getLogger(__name__)
# shortcut: process-local thread pool (12 workers) for concurrent Supabase reads/writes; switch to async HTTP client at higher load
_DB_POOL = ThreadPoolExecutor(max_workers=12)

import google.genai as genai
from google.genai import types as genai_types

from api.models import FoodRecordModel, CoachSessionModel, CoachMessageModel
from api.services.ai_router import call_ninerouter, call_openrouter, is_ninerouter_configured
from api.services.analysis_service import AnalysisService
from api.services.detection_nutrition import get_shared_genai_client
from api.services.profile_service import ProfileService
from api import cache as app_cache

WIB = timezone(timedelta(hours=7))

# Consultation trigger keywords (matched on whole-word boundaries to prevent
# substring false positives such as "kasih"/"nasi" -> "asi" or "hati" -> liver).
_CONSULTATION_TRIGGERS = [
    # Penyakit kronis
    "diabetes", "diabetik", "gula darah", "kencing manis",
    "hipertensi", "darah tinggi", "tekanan darah",
    "kolesterol", "trigliserida", "ldl", "hdl",
    "jantung", "serangan jantung", "gagal jantung", "aritmia",
    "ginjal", "gagal ginjal", "batu ginjal", "cuci darah",
    "kanker", "tumor", "kemoterapi", "onkologi",
    "asam urat", "gout", "rematik", "arthritis",
    "stroke", "lumpuh",
    "liver", "penyakit hati", "gangguan hati", "perlemakan hati", "hepatitis", "sirosis",
    "tiroid", "hipotiroid", "hipertiroid",
    "anemia", "kekurangan darah",
    "osteoporosis", "tulang rapuh",
    "autoimun", "lupus",
    # Kondisi khusus
    "hamil", "kehamilan", "trimester", "ibu hamil",
    "menyusui", "ibu menyusui", "asi eksklusif",
    "obesitas", "kegemukan", "bmi tinggi",
    "kurus ekstrem", "underweight", "kurang gizi", "malnutrisi",
    # Gejala serius
    "penyakit", "sakit parah", "rawat inap", "opname",
    "sesak napas", "nyeri dada", "pingsan", "kejang",
    "mual parah", "muntah darah", "bab berdarah",
    "luka tidak sembuh", "infeksi",
    "alergi", "anafilaksis",
    # Diet medis
    "diet khusus", "diet dokter", "pantangan", "tidak boleh makan",
    "suplemen", "vitamin dosis tinggi", "obat",
    "interaksi makanan", "makanan terlarang",
    # Kondisi mental terkait makan
    "anoreksia", "bulimia", "binge eating", "gangguan makan",
    # Kondisi olahraga ekstrem
    "atlet profesional", "cutting", "bulking ekstrem",
]

_CONSULTATION_TRIGGER_RE = re.compile(
    r"\b(?:" + "|".join(re.escape(t) for t in _CONSULTATION_TRIGGERS) + r")\b",
    re.IGNORECASE,
)

_LEGACY_DISCLAIMER = (
    "Rekomendasi ini berdasarkan data konsumsi dan goal kamu. "
    "Untuk kondisi kesehatan khusus, disarankan konsultasi dengan Nutritionist."
)

_GOAL_LABELS = {
    "lose": "Menurunkan berat badan",
    "maintain": "Mempertahankan berat badan",
    "gain": "Menaikkan berat badan",
}

_SYSTEM_PROMPT_TEMPLATE = """Anda adalah "NutriCoach AI", asisten nutrisi untuk aplikasi kesehatan Jimamet.

ATURAN WAJIB:
1. BAHASA: WAJIB menjawab HANYA dalam Bahasa Indonesia yang ramah, ringkas, dan empatik. Jangan pernah menjawab dalam Bahasa Inggris.
2. RUANG LINGKUP: Anda HANYA menjawab topik gizi, makanan, kalori, makro nutrisi, pola makan, diet sehat, hidrasi, dan kebugaran terkait nutrisi (serta sapaan singkat). Jika pengguna bertanya di luar topik tersebut (misalnya asmara/percintaan, ide hadiah/kado, pemrograman/IT, tugas sekolah/kuliah, keuangan/investasi, politik, hiburan/game/film, atau obrolan umum lain), tolak dengan sopan dalam 1-2 kalimat singkat tanpa memberikan saran di luar gizi, lalu arahkan kembali ke topik nutrisi atau diet.
3. KEAMANAN MEDIS: Jangan memberikan diagnosis atau resep obat. Jika pengguna menyebut penyakit kronis, kondisi medis khusus, atau gejala serius, sarankan untuk memakai fitur "Konsultasi Ahli Gizi".
4. FORMAT: Jawab padat, jelas, dan selesai utuh (maksimal 150 kata). Jangan berhenti di tengah kalimat.

{nutrition_context}"""


def _strip_legacy_disclaimer(text: str) -> str:
    return (text or "").replace(_LEGACY_DISCLAIMER, "").strip()


class PredictionService:
    """NutriCoach AI chat business logic."""

    @staticmethod
    def detect_consultation_needed(message: str) -> bool:
        """Return True if message contains whole-word clinical referral triggers."""
        return bool(_CONSULTATION_TRIGGER_RE.search(message or ""))

    @classmethod
    def list_sessions(cls, user_id: str, limit: int = 50, offset: int = 0) -> list:
        """Fetch paginated sessions for user (default page cached 30s)."""
        is_default = limit == 50 and offset == 0
        cache_key = app_cache.key_coach_sessions(user_id)
        if is_default:
            cached = app_cache.get(cache_key)
            if cached is not None:
                return cached
        result = CoachSessionModel.find_by_user(user_id, limit=limit, offset=offset)
        if is_default:
            app_cache.set(cache_key, result, app_cache.TTL_COACH_SESSIONS)
        return result

    @classmethod
    def create_session(cls, user_id: str, title: str = "Sesi NutriCoach") -> dict:
        """Create a new AI chat session. Invalidates session list cache."""
        result = CoachSessionModel.create({
            "user_id": user_id,
            "title": title
        })
        app_cache.delete(app_cache.key_coach_sessions(user_id))
        return result

    @classmethod
    def get_session(cls, user_id: str, session_id: str) -> dict:
        """Get session details and all its messages (cached 30s per user+session)."""
        cache_key = app_cache.key_coach_session_detail(user_id, session_id)
        cached = app_cache.get(cache_key)
        if cached is not None and str(cached.get("session", {}).get("user_id")) == str(user_id):
            return cached

        session = CoachSessionModel.find_by_id_and_user(session_id, user_id)
        if not session:
            raise ValueError("Session not found")

        messages = CoachMessageModel.find_by_session(session_id)
        result = {"session": session, "messages": messages}
        app_cache.set(cache_key, result, app_cache.TTL_COACH_MESSAGES)
        return result

    @classmethod
    def delete_session(cls, user_id: str, session_id: str) -> bool:
        """Delete an AI chat session. Invalidates caches."""
        session = CoachSessionModel.find_by_id_and_user(session_id, user_id)
        if not session:
            raise ValueError("Session not found")

        result = CoachSessionModel.delete(session_id)
        app_cache.delete(app_cache.key_coach_sessions(user_id))
        app_cache.delete(app_cache.key_coach_session_detail(user_id, session_id))
        return result

    @classmethod
    def chat(cls, user_id, session_id: str, message: str) -> dict:
        """
        Process a chat message within a session and return AI response.
        """
        message = (message or "").strip()
        if not message:
            raise ValueError("Pesan tidak boleh kosong")
        if len(message) > 4000:
            raise ValueError("Pesan terlalu panjang (maks 4000 karakter).")

        detail_key = app_cache.key_coach_session_detail(user_id, session_id)
        cached_detail = app_cache.get(detail_key)
        if (
            cached_detail
            and "session" in cached_detail
            and str(cached_detail["session"].get("user_id")) == str(user_id)
        ):
            session = dict(cached_detail["session"])
            messages = list(cached_detail.get("messages", []))
            nutrition = cls._build_nutrition_context(user_id)
        else:
            session = CoachSessionModel.find_by_id_and_user(session_id, user_id)
            if not session:
                raise ValueError("Session not found")
            # Run independent Supabase reads concurrently on cache miss
            fut_msgs = _DB_POOL.submit(CoachMessageModel.find_by_session, session_id)
            fut_nut = _DB_POOL.submit(cls._build_nutrition_context, user_id)
            messages = fut_msgs.result()
            nutrition = fut_nut.result()

        # Prepare session metadata update (single write after AI reply)
        session_updates = {}
        default_titles = ("New Consultation", "Sesi NutriCoach", "")
        if not messages or (len(messages) <= 1 and (session.get("title") or "").strip() in default_titles):
            title = message[:40] + ("..." if len(message) > 40 else "")
            session_updates["title"] = title
            session["title"] = title

        router_messages, full_prompt = cls._build_chat_prompts(nutrition, messages, message)
        ai_reply = cls._generate_ai_reply(router_messages, full_prompt)

        # Check if clinical consultation referral is needed (word-boundary match)
        needs_consultation = cls.detect_consultation_needed(message)

        now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        session_updates["updated_at"] = now_iso
        session["updated_at"] = now_iso

        # Persist messages and session metadata concurrently (PostgREST requires identical keys on every row)
        msg_rows = [
            {
                "session_id": session_id,
                "sender": "user",
                "message": message,
                "needs_consultation": False,
            },
            {
                "session_id": session_id,
                "sender": "ai",
                "message": ai_reply,
                "needs_consultation": needs_consultation,
            },
        ]
        fut_msgs = _DB_POOL.submit(CoachMessageModel.create_many, msg_rows)
        fut_sess = _DB_POOL.submit(CoachSessionModel.update, session_id, session_updates)
        fut_msgs.result()
        updated_session = fut_sess.result() or session
        # Invalidate detail cache so concurrent tabs never overwrite each other's messages
        app_cache.delete(detail_key)
        app_cache.delete(app_cache.key_coach_sessions(user_id))

        return {
            "reply": ai_reply,
            "needs_consultation": needs_consultation,
            "session": updated_session,
        }

    @classmethod
    def _build_chat_prompts(cls, nutrition: dict, messages: list, message: str) -> tuple[list[dict], str]:
        """Build OpenAI-style multi-turn messages and Gemini fallback prompt with today's nutrition context."""
        goal_label = _GOAL_LABELS.get(str(nutrition.get("goal") or ""), "Belum diatur")
        profile_bits = []
        if nutrition.get("weight"):
            profile_bits.append(f"Berat {nutrition['weight']} kg")
        if nutrition.get("height"):
            profile_bits.append(f"Tinggi {nutrition['height']} cm")
        profile_line = f"\n- Profil Fisik: {', '.join(profile_bits)}" if profile_bits else ""
        meals_today = nutrition.get("meals_today") or []
        meals_line = f"\n- Makanan Tercatat Hari Ini: {', '.join(meals_today)}" if meals_today else ""

        nutrition_context = (
            "[DATA NUTRISI PENGGUNA HARI INI]\n"
            f"- Target Kalori Harian: {nutrition.get('target_calories', 2000)} kkal\n"
            f"- Tujuan (Goal): {goal_label}"
            f"{profile_line}\n"
            f"- Kalori Terkonsumsi: {nutrition.get('total_cal', 0)} kkal\n"
            f"- Protein: {nutrition.get('total_protein', 0)} g\n"
            f"- Karbohidrat: {nutrition.get('total_carbs', 0)} g\n"
            f"- Lemak: {nutrition.get('total_fat', 0)} g\n"
            f"- Serat: {nutrition.get('total_fiber', 0)} g"
            f"{meals_line}\n"
            'Jika pengguna bertanya soal analisis nutrisi hari ini, konsumsi, atau diet, jawab berdasarkan data ini.'
        )

        system_prompt = _SYSTEM_PROMPT_TEMPLATE.format(nutrition_context=nutrition_context)

        # Keep 3 full turn pairs, stripping legacy disclaimer noise
        router_messages = [{"role": "system", "content": system_prompt}]
        history_lines = []
        for msg in messages[-6:]:
            cleaned = _strip_legacy_disclaimer(msg.get("message", ""))
            if not cleaned:
                continue
            is_ai = msg.get("sender") == "ai"
            router_messages.append({"role": "assistant" if is_ai else "user", "content": cleaned})
            history_lines.append(f"{'AI' if is_ai else 'User'}: {cleaned}")
        router_messages.append({"role": "user", "content": message})

        history_context = "\n".join(history_lines)
        full_prompt = f"{system_prompt}\n\nRiwayat percakapan:\n{history_context}\n\nPesan pengguna: {message}\n\nJawaban Anda:"
        return router_messages, full_prompt

    @classmethod
    def _generate_ai_reply(cls, router_messages: list[dict], full_prompt: str) -> str:
        """Call AI providers in priority order: 9Router -> Gemini -> OpenRouter."""
        ai_reply = None
        errors = []

        if is_ninerouter_configured():
            ai_reply = call_ninerouter(router_messages, max_tokens=600, timeout=18, reasoning_effort="minimal")
            if not ai_reply:
                errors.append("9Router gagal merespons.")

        gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not ai_reply and gemini_key:
            ai_reply = cls._call_gemini(full_prompt, gemini_key)
            if not ai_reply:
                errors.append("Gemini gagal merespons.")

        openrouter_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
        if not ai_reply and openrouter_key:
            ai_reply = call_openrouter(router_messages, max_tokens=600, timeout=15)
            if not ai_reply:
                errors.append("OpenRouter gagal merespons.")

        if not ai_reply:
            raise RuntimeError(
                " | ".join(errors)
                if errors
                else "Belum ada AI provider yang dikonfigurasi (isi NINEROUTER_API_KEY di backend/.env)."
            )
        return ai_reply.strip()

    @classmethod
    def _build_nutrition_context(cls, user_id) -> dict:
        """Gather user profile (goal, body metrics) and today's nutrition data, checking cache first."""
        now_utc = datetime.now(timezone.utc)
        today_wib = now_utc.astimezone(WIB).strftime("%Y-%m-%d")

        profile = ProfileService.get_profile_by_id(user_id) if user_id else None

        profile_meta = {
            "goal": profile.get("goal") if profile else None,
            "weight": profile.get("weight") if profile else None,
            "height": profile.get("height") if profile else None,
        }

        # Fast path: in-memory cached dashboard summary (instant <0.1ms)
        dash_cached = app_cache.get(app_cache.key_dashboard(user_id, today_wib))
        if dash_cached:
            meals_today = [
                str(m.get("food_name", "")).replace("_", " ").strip()
                for m in (dash_cached.get("meals") or [])[:8]
                if m.get("food_name")
            ]
            return {
                "target_calories": dash_cached.get("target_calories", 2000),
                "total_cal": dash_cached.get("total_calories", 0),
                "total_protein": dash_cached.get("total_protein", 0),
                "total_carbs": dash_cached.get("total_carbs", 0),
                "total_fat": dash_cached.get("total_fat", 0),
                "total_fiber": dash_cached.get("total_fiber", 0),
                "meals_today": meals_today,
                **profile_meta,
            }

        target_calories = int(profile.get("daily_calorie_target") or 2000) if profile else 2000

        # Get today's food records (WIB timezone) without joining heavy image blobs
        yesterday_utc = (now_utc - timedelta(days=1)).isoformat()

        food_rows = FoodRecordModel.find_by_user(
            user_id,
            order="recorded_at.desc",
            extra_params={"recorded_at": f"gte.{yesterday_utc}"},
            limit=100,
            include_images=False,
        )

        total_cal = 0.0
        total_protein = 0.0
        total_carbs = 0.0
        total_fat = 0.0
        total_fiber = 0.0
        meals_today = []
        for f in food_rows:
            if AnalysisService._get_local_date_str(f.get("recorded_at", "")) == today_wib:
                total_cal += float(f.get("calories") or 0)
                total_protein += float(f.get("protein") or 0)
                total_carbs += float(f.get("carbs") or 0)
                total_fat += float(f.get("fat") or 0)
                total_fiber += float(f.get("fiber") or 0)
                if f.get("food_name") and len(meals_today) < 8:
                    meals_today.append(str(f["food_name"]).replace("_", " ").strip())

        return {
            "target_calories": target_calories,
            "total_cal": round(total_cal, 1),
            "total_protein": round(total_protein, 1),
            "total_carbs": round(total_carbs, 1),
            "total_fat": round(total_fat, 1),
            "total_fiber": round(total_fiber, 1),
            "meals_today": meals_today,
            **profile_meta,
        }

    @classmethod
    def _call_gemini(cls, full_prompt: str, api_key: str) -> str | None:
        """Call Gemini API directly using fast gemini-3.5-flash-lite with token limit."""
        client = get_shared_genai_client(genai, api_key)
        try:
            response = client.models.generate_content(
                model="gemini-3.5-flash-lite",
                contents=full_prompt,
                config=genai_types.GenerateContentConfig(max_output_tokens=600),
            )
            if response and response.text:
                return response.text.strip()
        except Exception as e:
            logger.warning("[Gemini failed]: %s", e)
        return None
