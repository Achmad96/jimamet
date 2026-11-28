"""
Business logic for NutriCoach AI predictions (9Router / Gemini / OpenRouter).
Session listings and details are cached for 30 seconds.
"""

import os
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

logger = logging.getLogger(__name__)
_DB_POOL = ThreadPoolExecutor(max_workers=4)

import google.genai as genai
from google.genai import types as genai_types

from api.models import UserModel, FoodRecordModel, CoachSessionModel, CoachMessageModel
from api.services.ai_router import call_ninerouter, call_openrouter, is_ninerouter_configured
from api.services.analysis_service import AnalysisService
from api.services.profile_service import ProfileService
from api import cache as app_cache

WIB = timezone(timedelta(hours=7))

# Consultation trigger keywords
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
    "liver", "hati", "hepatitis", "sirosis",
    "tiroid", "hipotiroid", "hipertiroid",
    "anemia", "kekurangan darah",
    "osteoporosis", "tulang rapuh",
    "autoimun", "lupus",
    # Kondisi khusus
    "hamil", "kehamilan", "trimester", "ibu hamil",
    "menyusui", "asi",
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
    # Kondisi olahraga/ekstrem
    "atlet profesional", "kompetisi", "cutting", "bulking ekstrem",
]

_SYSTEM_PROMPT_TEMPLATE = """
Anda adalah "NutriCoach AI", asisten pintar untuk aplikasi kesehatan bernama Jimamet 2.0. 
Tugas Anda adalah menjawab pertanyaan pengguna seputar gizi, kalori, diet, dan kesehatan dengan gaya yang ramah, ringkas, informatif, dan empatik.
Gunakan bahasa Indonesia. Tambahkan emoji agar terkesan ramah. 
Jangan memberikan resep medis, tapi berikan saran pola makan sehat secara umum.
Jika pengguna membicarakan gejala medis berat atau penyakit kronis (diabetes, jantung, dll), sarankan mereka untuk menggunakan fitur "Konsultasi Ahli Gizi".
Usahakan panjang jawaban tidak lebih dari 150 kata (singkat dan padat).

{nutrition_context}
"""


_genai_client = None

def _get_genai_client(api_key: str):
    global _genai_client
    if _genai_client is None:
        _genai_client = genai.Client(api_key=api_key)
    return _genai_client

class PredictionService:
    """NutriCoach AI chat business logic."""

    @classmethod
    def list_sessions(cls, user_id: str) -> list:
        """Fetch all sessions for user (cached 30s)."""
        cache_key = app_cache.key_coach_sessions(user_id)
        cached = app_cache.get(cache_key)
        if cached is not None:
            return cached
        result = CoachSessionModel.find_by_user(user_id)
        app_cache.set(cache_key, result, app_cache.TTL_COACH_SESSIONS)
        return result

    @classmethod
    def create_session(cls, user_id: str, title: str = "New Consultation") -> dict:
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

        # Build nutrition context
        nutrition_context = f"""
        [DATA NUTRISI PENGGUNA HARI INI]
        - Target Kalori Harian (BMR): {nutrition['target_calories']} kkal
        - Kalori Terkonsumsi: {nutrition['total_cal']} kkal
        - Protein: {nutrition['total_protein']} g
        - Karbohidrat: {nutrition['total_carbs']} g
        - Lemak: {nutrition['total_fat']} g
        Jika pengguna bertanya soal "analisis nutrisi hari ini" atau konsumsi mereka, JAWAB BERDASARKAN DATA INI.
        Beritahu mereka apa yang kurang atau berlebih.
        """

        system_prompt = _SYSTEM_PROMPT_TEMPLATE.format(nutrition_context=nutrition_context)
        
        # Build chat history context
        history_context = ""
        for msg in messages[-5:]:  # Last 5 messages for context
            role = "AI" if msg["sender"] == "ai" else "User"
            history_context += f"{role}: {msg['message']}\n"
            
        full_prompt = f"{system_prompt}\n\nRiwayat percakapan:\n{history_context}\n\nPesan pengguna: {message}\n\nJawaban Anda:"

        # Priority: 9Router -> Gemini -> OpenRouter
        router_messages = [
            {"role": "system", "content": f"{system_prompt}\n\nRiwayat percakapan:\n{history_context}"},
            {"role": "user", "content": message},
        ]
        ai_reply = None
        errors = []

        if is_ninerouter_configured():
            ai_reply = call_ninerouter(router_messages, max_tokens=300, timeout=25, reasoning_effort="minimal")
            if not ai_reply:
                errors.append("9Router gagal merespons.")

        gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not ai_reply and gemini_key:
            ai_reply = cls._call_gemini(full_prompt, gemini_key)
            if not ai_reply:
                errors.append("Gemini gagal merespons.")

        openrouter_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
        if not ai_reply and openrouter_key:
            ai_reply = call_openrouter(router_messages, max_tokens=300, timeout=15)
            if not ai_reply:
                errors.append("OpenRouter gagal merespons.")

        if not ai_reply:
            raise RuntimeError(
                " | ".join(errors)
                if errors
                else "Belum ada AI provider yang dikonfigurasi (isi NINEROUTER_API_KEY di backend/.env)."
            )

        # Append automatic disclaimer
        disclaimer = "Rekomendasi ini berdasarkan data konsumsi dan goal kamu. Untuk kondisi kesehatan khusus, disarankan konsultasi dengan Nutritionist."
        ai_reply = f"{ai_reply.strip()}\n\n{disclaimer}"

        # Check if consultation is needed
        needs_consultation = any(t in message.lower() for t in _CONSULTATION_TRIGGERS)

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
        created_msgs = fut_msgs.result()
        updated_session = fut_sess.result() or session
        messages.extend(created_msgs)
        app_cache.set(detail_key, {"session": updated_session, "messages": messages}, app_cache.TTL_COACH_MESSAGES)
        app_cache.delete(app_cache.key_coach_sessions(user_id))

        return {
            "reply": ai_reply,
            "needs_consultation": needs_consultation,
            "session": updated_session,
        }

    @classmethod
    def _build_nutrition_context(cls, user_id) -> dict:
        """Gather user profile and today's nutrition data, checking cache first."""
        now_utc = datetime.now(timezone.utc)
        today_wib = now_utc.astimezone(WIB).strftime("%Y-%m-%d")

        # Fast path: in-memory cached dashboard summary (instant <0.1ms)
        dash_cached = app_cache.get(app_cache.key_dashboard(user_id, today_wib))
        if dash_cached:
            return {
                "target_calories": dash_cached.get("target_calories", 2000),
                "total_cal": dash_cached.get("total_calories", 0),
                "total_protein": dash_cached.get("total_protein", 0),
                "total_carbs": dash_cached.get("total_carbs", 0),
                "total_fat": dash_cached.get("total_fat", 0),
            }

        target_calories = 2000

        profile = app_cache.get(app_cache.key_profile(user_id)) if user_id else None
        if not profile and user_id:
            raw_user = UserModel.find_by_id(user_id)
            if raw_user:
                profile = {k: v for k, v in raw_user.items() if k not in ("password", "token")}
        if profile:
            tdee = ProfileService.calculate_tdee(profile)
            target_calories = profile.get("daily_calorie_target") or tdee or 2000

        # Get today's food records (WIB timezone) without joining heavy image blobs
        yesterday_utc = (now_utc - timedelta(days=1)).isoformat()

        food_rows = FoodRecordModel.find_by_user(
            user_id,
            order="recorded_at.desc",
            extra_params={"recorded_at": f"gte.{yesterday_utc}"},
            limit=100,
            include_images=False,
        )

        total_cal = 0
        total_protein = 0
        total_carbs = 0
        total_fat = 0
        for f in food_rows:
            if AnalysisService._get_local_date_str(f.get("recorded_at", "")) == today_wib:
                total_cal += float(f.get("calories") or 0)
                total_protein += float(f.get("protein") or 0)
                total_carbs += float(f.get("carbs") or 0)
                total_fat += float(f.get("fat") or 0)

        return {
            "target_calories": target_calories,
            "total_cal": total_cal,
            "total_protein": total_protein,
            "total_carbs": total_carbs,
            "total_fat": total_fat,
        }

    @classmethod
    def _call_gemini(cls, full_prompt: str, api_key: str) -> str | None:
        """Call Gemini API directly using fast gemini-3.5-flash-lite with token limit."""
        client = _get_genai_client(api_key)
        try:
            response = client.models.generate_content(
                model="gemini-3.5-flash-lite",
                contents=full_prompt,
                config=genai_types.GenerateContentConfig(max_output_tokens=300),
            )
            if response and response.text:
                return response.text.strip()
        except Exception as e:
            logger.warning("[Gemini failed]: %s", e)
        return None
