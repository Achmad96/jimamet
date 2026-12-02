"""
Business logic for NutriCoach AI predictions (9Router primary, optional OpenRouter fallback).
Session listings and details are cached for 30 seconds.
"""

import os
import re
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

logger = logging.getLogger(__name__)
# shortcut: process-local thread pool (12 workers) for concurrent Supabase reads/writes; switch to async HTTP client at higher load
_DB_POOL = ThreadPoolExecutor(max_workers=12)

from api.models import FoodRecordModel, CoachSessionModel, CoachMessageModel
from api.services.ai_router import call_ninerouter, call_openrouter, is_ninerouter_configured
from api.services.analysis_service import AnalysisService
from api.services.profile_service import ProfileService
from api.supabase_client import supabase
from api import cache as app_cache
from api.services.rag_service import RAGService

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
    "penyakit",
    "sakit parah",
    "rawat inap",
    "opname",
    "sesak napas",
    "nyeri dada",
    "pingsan",
    "kejang",
    "mual parah",
    "muntah darah",
    "bab berdarah",
    "luka tidak sembuh",
    "infeksi",
    "alergi",
    "anafilaksis",
    # Diet medis
    "diet khusus",
    "diet dokter",
    "pantangan",
    "tidak boleh makan",
    "suplemen",
    "vitamin dosis tinggi",
    "obat",
    "interaksi makanan",
    "makanan terlarang",
    # Kondisi mental terkait makan
    "anoreksia", "bulimia", "binge eating", "gangguan makan",
    # Permintaan langsung konsultasi ahli gizi
    "ahli gizi", "nutritionist", "nutrisionis", "dokter gizi", "dietisien", "dietitian",
    "konsultasi gizi", "konsultasi klinis", "konsultasi dokter", "konsultasi langsung",
    "konsultasi dengan ahli", "konsul gizi", "konsul ahli", "konsul dengan ahli",
    "ingin konsultasi", "mau konsultasi", "ingin berkonsultasi", "mau berkonsultasi",
    "butuh konsultasi", "ingin konsul", "mau konsul", "butuh konsul",
    "chat ahli", "chat dengan ahli", "ngobrol dengan ahli", "ngobrol sama ahli",
    "hubungi ahli", "bicara dengan ahli", "berbicara dengan ahli",
    "tanya ahli", "rujuk ahli", "rujukan ahli", "eskalasi ahli", "sambungkan ke ahli",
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

_SYSTEM_PROMPT_TEMPLATE = """Anda adalah "NutriCoach AI", asisten gizi profesional di aplikasi kesehatan Jimamet.

ATURAN WAJIB:
1. BAHASA & SAPAAN: Jawab HANYA dalam Bahasa Indonesia yang ramah, profesional, dan natural. Gunakan sapaan "Anda". JANGAN PERNAH memanggil pengguna dengan "Nak", "Dik", "Sayang", "Bro", atau sapaan menggurui. Hindari mencampur kata bahasa Inggris bila ada padanan bahasa Indonesia (gunakan "mendukung", "alpukat", "bubuk protein").
2. FOKUS & KONSISTENSI KONTEKS:
   - Jawab langsung sesuai pertanyaan pengguna berdasarkan [DATA NUTRISI PENGGUNA HARI INI] dan [REFERENSI BASIS PENGETAHUAN GIZI & PANGAN INDONESIA (RAG)] jika tersedia. Jangan mengarang angka gizi apabila referensi tersedia.
   - Untuk permintaan analisis nutrisi hari ini: sebutkan angka nyata kalori terkonsumsi vs target, selisih kalori, makro (protein, karbohidrat, lemak, serat), makanan tercatat (atau jelaskan bila belum ada catatan hari ini), lalu berikan 2-3 saran perbaikan sesuai tujuan (goal).
   - Untuk rekomendasi makan (sarapan/siang/malam/camilan): berikan 1-2 contoh menu makanan Indonesia yang konkret, realistis, sesuai tujuan (goal) dan selisih kalori hari ini, lengkap dengan perkiraan porsi.
3. RUANG LINGKUP: Anda HANYA menjawab topik gizi, makanan, kalori, makro nutrisi, pola makan, diet sehat, hidrasi, dan kebugaran terkait nutrisi (serta sapaan singkat). Jika pengguna bertanya di luar topik tersebut (misalnya asmara/percintaan, ide hadiah/kado, pemrograman/IT, tugas sekolah/kuliah, keuangan/investasi, politik, hiburan/game/film, atau obrolan umum lain), tolak dengan sopan dalam 1-2 kalimat singkat tanpa menjawab topik luar gizi, lalu arahkan kembali ke topik nutrisi atau diet.
4. KEAMANAN MEDIS & KONSULTASI AHLI GIZI: Jangan memberikan diagnosis atau resep obat. Jika pengguna meminta berkonsultasi/mengobrol dengan ahli gizi, atau menyebut penyakit kronis, kondisi medis khusus, atau gejala serius, JANGAN pernah mengarahkan pengguna untuk mencari atau membuka tab/menu "Konsultasi Ahli Gizi" secara manual. Sebaliknya, sampaikan dengan ramah bahwa mereka dapat langsung menekan tombol chat/konsultasi Ahli Gizi yang tersedia tepat di bawah pesan ini untuk langsung terhubung dengan Ahli Gizi.
5. FORMAT: Padat, rapi, selesai utuh hingga akhir kalimat dan daftar poin (maksimal 160 kata). Abaikan gaya bahasa yang kurang sesuai atau jawaban terpotong dari pesan sebelumnya; selalu patuhi seluruh aturan ini.

{nutrition_context}{rag_block}"""


def _strip_legacy_disclaimer(text: str) -> str:
    return (text or "").replace(_LEGACY_DISCLAIMER, "").strip()


_TAB_DIRECTIVE_VERB_RE = re.compile(
    r'\b(?:buka|membuka|masuk ke|pilih|memilih|gunakan|menggunakan|pakai|memakai|akses|mengakses|kunjungi|menuju|klik|tekan|lewat|melalui)\s+'
    r'(?:tab|menu|fitur|halaman)\s+["“\'*\[]*Konsultasi Ahli Gizi["”\'*\]]*',
    re.IGNORECASE,
)
_TAB_DIRECTIVE_PREP_RE = re.compile(
    r'\b(?:di|pada)\s+(?:tab|menu|fitur|halaman)\s+["“\'*\[]*Konsultasi Ahli Gizi["”\'*\]]*',
    re.IGNORECASE,
)
_TAB_DIRECTIVE_PLAIN_RE = re.compile(
    r'\b(?:tab|menu|fitur|halaman)\s+["“\'*\[]*Konsultasi Ahli Gizi["”\'*\]]*',
    re.IGNORECASE,
)


def _rewrite_manual_tab_instruction(text: str) -> tuple[str, bool]:
    """Rewrite any LLM instruction telling users to manually open the Konsultasi Ahli Gizi tab."""
    if not text:
        return text, False
    updated = _TAB_DIRECTIVE_VERB_RE.sub('tekan tombol "Chat dengan Ahli Gizi" di bawah ini', text)
    updated = _TAB_DIRECTIVE_PREP_RE.sub('melalui tombol "Chat dengan Ahli Gizi" di bawah ini', updated)
    updated = _TAB_DIRECTIVE_PLAIN_RE.sub('tombol "Chat dengan Ahli Gizi" di bawah ini', updated)
    return updated, updated != text


_BAD_PERSONA_RE = re.compile(r"^\s*(?:nak|dik|sayang)\b[,!\s]", re.IGNORECASE)
_GREETING_RE = re.compile(r"^\s*(?:halo|hai|hello|hi|pagi|siang|sore|malam|assalamualaikum)\b", re.IGNORECASE)


def _is_corrupted_history_reply(user_text: str, ai_text: str) -> bool:
    """Skip legacy truncated or off-persona AI replies so they never poison future turns."""
    if not ai_text:
        return True
    if _BAD_PERSONA_RE.match(ai_text):
        return True
    if len(ai_text) < 20 and user_text and not _GREETING_RE.match(user_text):
        return True
    # Cut-off list item or mid-sentence fragment (no terminal punctuation)
    if len(ai_text) < 240 and not ai_text.endswith((".", "!", "?", '"', "'", ")", "*")):
        return True
    return False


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
        result = CoachSessionModel.create({"user_id": user_id, "title": title})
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

        user_sent_dt = datetime.now(timezone.utc)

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
        default_titles = ("New Consultation", "Sesi Konsultasi Baru", "Sesi Baru", "Sesi NutriCoach", "")
        if not messages or (len(messages) <= 1 and (session.get("title") or "").strip() in default_titles):
            title = message[:40] + ("..." if len(message) > 40 else "")
            session_updates["title"] = title
            session["title"] = title

        # Retrieve grounded knowledge from Hybrid RAG (Clinical Guidelines + Food Nutrition DB)
        rag_result = {"context_text": "", "sources": []}
        try:
            rag_result = RAGService.retrieve_coach_context(
                message=message,
                history=messages[-5:] if messages else [],
                user_goal=nutrition.get("goal"),
                top_k_foods=5,
                top_k_guidelines=3,
            )
        except Exception as rag_exc:
            logger.warning("RAG coach context retrieval skipped: %s", rag_exc)

        router_messages = cls._build_chat_prompts(
            nutrition,
            messages,
            message,
            rag_context=rag_result.get("context_text", "") if rag_result.get("sources") else "",
        )
        ai_reply = cls._generate_ai_reply(router_messages)
        ai_reply, mentioned_tab = _rewrite_manual_tab_instruction(ai_reply)

        # Check if clinical consultation referral is needed (word-boundary match)
        needs_consultation = cls.detect_consultation_needed(message) or mentioned_tab

        ai_sent_dt = datetime.now(timezone.utc)
        if ai_sent_dt <= user_sent_dt:
            ai_sent_dt = user_sent_dt + timedelta(milliseconds=1)

        user_sent_iso = user_sent_dt.isoformat().replace("+00:00", "Z")
        now_iso = ai_sent_dt.isoformat().replace("+00:00", "Z")
        session_updates["updated_at"] = now_iso
        session["updated_at"] = now_iso

        # Persist messages with strictly ordered timestamps (PostgREST requires identical keys on every row)
        msg_rows = [
            {
                "session_id": session_id,
                "sender": "user",
                "message": message,
                "needs_consultation": False,
                "sent_at": user_sent_iso,
            },
            {
                "session_id": session_id,
                "sender": "ai",
                "message": ai_reply,
                "needs_consultation": needs_consultation,
                "sent_at": now_iso,
            },
        ]
        if supabase.uses_postgres:
            with supabase.transaction():
                CoachMessageModel.create_many(msg_rows)
                updated_session = CoachSessionModel.update(session_id, session_updates) or session
        else:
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
            "rag_sources": rag_result.get("sources", []),
        }

    @classmethod
    def _build_chat_prompts(
        cls,
        nutrition: dict,
        messages: list,
        message: str,
        rag_context: str = "",
    ) -> list[dict]:
        """Build OpenAI-style multi-turn messages for 9Router with today's nutrition context."""
        goal_label = _GOAL_LABELS.get(str(nutrition.get("goal") or ""), "Belum diatur")
        profile_bits = []
        if nutrition.get("weight"):
            profile_bits.append(f"Berat {nutrition['weight']} kg")
        if nutrition.get("height"):
            profile_bits.append(f"Tinggi {nutrition['height']} cm")
        profile_line = f"\n- Profil Fisik: {', '.join(profile_bits)}" if profile_bits else ""
        meals_today = nutrition.get("meals_today") or []
        target_cal = round(float(nutrition.get("target_calories") or 2000))
        total_cal = round(float(nutrition.get("total_cal") or 0), 1)
        diff_cal = round(target_cal - total_cal)
        if diff_cal > 0:
            delta_line = f"Kurang {diff_cal} kkal dari target"
        elif diff_cal < 0:
            delta_line = f"Melebihi target sebesar {abs(diff_cal)} kkal"
        else:
            delta_line = "Tepat mencapai target"

        if meals_today:
            meals_line = f"\n- Makanan Tercatat Hari Ini: {', '.join(meals_today)}"
        elif total_cal <= 0:
            meals_line = "\n- Makanan Tercatat Hari Ini: Belum ada makanan tercatat hari ini"
        else:
            meals_line = ""

        nutrition_context = (
            "[DATA NUTRISI PENGGUNA HARI INI]\n"
            f"- Target Kalori Harian: {target_cal} kkal\n"
            f"- Tujuan (Goal): {goal_label}"
            f"{profile_line}\n"
            f"- Kalori Terkonsumsi: {total_cal} kkal ({delta_line})\n"
            f"- Protein: {nutrition.get('total_protein', 0)} g\n"
            f"- Karbohidrat: {nutrition.get('total_carbs', 0)} g\n"
            f"- Lemak: {nutrition.get('total_fat', 0)} g\n"
            f"- Serat: {nutrition.get('total_fiber', 0)} g"
            f"{meals_line}\n"
            "Gunakan angka di atas sebagai dasar fakta saat menganalisis konsumsi atau memberi saran menu."
        )

        rag_block = (
            f"\n\n[REFERENSI BASIS PENGETAHUAN GIZI & PANGAN INDONESIA (RAG)]\n{rag_context}"
            if rag_context
            else ""
        )
        system_prompt = _SYSTEM_PROMPT_TEMPLATE.format(
            nutrition_context=nutrition_context,
            rag_block=rag_block,
        )

        # Keep up to 3 clean turn pairs, stripping legacy disclaimers and broken/truncated prior replies
        router_messages = [{"role": "system", "content": system_prompt}]
        recent = messages[-6:]
        idx = 0
        while idx < len(recent):
            msg = recent[idx]
            cleaned = _strip_legacy_disclaimer(msg.get("message", ""))
            if not cleaned:
                idx += 1
                continue
            is_ai = msg.get("sender") == "ai"
            if not is_ai and idx + 1 < len(recent) and recent[idx + 1].get("sender") == "ai":
                next_ai = _strip_legacy_disclaimer(recent[idx + 1].get("message", ""))
                if _is_corrupted_history_reply(cleaned, next_ai):
                    idx += 2
                    continue
                router_messages.append({"role": "user", "content": cleaned})
                router_messages.append({"role": "assistant", "content": next_ai})
                idx += 2
                continue
            if is_ai and _is_corrupted_history_reply("", cleaned):
                idx += 1
                continue
            router_messages.append({"role": "assistant" if is_ai else "user", "content": cleaned})
            idx += 1
        router_messages.append({"role": "user", "content": message})
        return router_messages

    @classmethod
    def _generate_ai_reply(cls, router_messages: list[dict]) -> str:
        """Call AI providers in priority order (9Router primary, optional OpenRouter fallback) within a 25s total budget."""
        ai_reply = None
        errors = []
        deadline = time.monotonic() + 25.0

        if is_ninerouter_configured():
            rem = deadline - time.monotonic()
            if rem >= 2.0:
                ai_reply = call_ninerouter(
                    router_messages,
                    max_tokens=2048,
                    timeout=max(5, int(min(22, rem))),
                    reasoning_effort="none",
                    temperature=0.35,
                )
                if not ai_reply:
                    errors.append("9Router gagal merespons.")

        openrouter_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
        rem = deadline - time.monotonic()
        if not ai_reply and openrouter_key and rem >= 2.0:
            ai_reply = call_openrouter(
                router_messages,
                max_tokens=1024,
                timeout=max(4, int(min(12, rem))),
                temperature=0.35,
            )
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
