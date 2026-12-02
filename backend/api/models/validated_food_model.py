"""Data access layer for nutritionist-validated foods and patient food requests."""

from contextlib import closing
from datetime import datetime, timezone
import logging
import os
import re
import sqlite3
import threading
import uuid

from django.conf import settings

from api import cache as app_cache
from api.supabase_client import supabase

logger = logging.getLogger(__name__)
_FALLBACK_SENTINEL = object()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize_food_key(name: str) -> str:
    """Normalize punctuation, underscores, hyphens, and whitespace for canonical matching."""
    cleaned = re.sub(r"[^\w]+", " ", (name or "").replace("_", " ").lower(), flags=re.UNICODE)
    return re.sub(r"\s+", " ", cleaned).strip()


def _is_missing_table_error(exc: Exception) -> bool:
    msg = str(exc)
    return (
        "PGRST205" in msg
        or "42P01" in msg
        or "(404)" in msg
        or ("validated_foods" in msg and ("Could not find" in msg or "does not exist" in msg))
    )


def _is_unique_violation(exc: Exception) -> bool:
    if isinstance(exc, sqlite3.IntegrityError):
        return True
    msg = str(exc).lower()
    return "23505" in msg or "(409)" in msg or "duplicate key" in msg or "unique constraint" in msg


class ValidatedFoodModel:
    """
    Data access for 'validated_foods' in Supabase.
    # shortcut: falls back to local SQLite until sql/add_validated_foods.sql is applied in Supabase
    """

    TABLE = "validated_foods"
    _sqlite_lock = threading.Lock()
    _sqlite_ready = False
    _use_sqlite_fallback = False

    @classmethod
    def _sqlite_path(cls) -> str:
        override = os.getenv("VALIDATED_FOODS_SQLITE_PATH", "").strip()
        if override:
            return override
        return os.path.join(str(settings.BASE_DIR), "validated_foods.sqlite3")

    @classmethod
    def _get_sqlite_conn(cls) -> sqlite3.Connection:
        conn = sqlite3.connect(cls._sqlite_path(), timeout=10, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        if not cls._sqlite_ready:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS validated_foods (
                    id TEXT PRIMARY KEY,
                    food_name TEXT NOT NULL,
                    name_key TEXT NOT NULL DEFAULT '',
                    calories_100g REAL NOT NULL DEFAULT 0,
                    protein_100g REAL NOT NULL DEFAULT 0,
                    carbs_100g REAL NOT NULL DEFAULT 0,
                    fat_100g REAL NOT NULL DEFAULT 0,
                    fiber_100g REAL NOT NULL DEFAULT 0,
                    sugar_100g REAL NOT NULL DEFAULT 0,
                    serving_grams REAL NOT NULL DEFAULT 100,
                    status TEXT NOT NULL DEFAULT 'pending',
                    requested_by TEXT,
                    requester_name TEXT NOT NULL DEFAULT '',
                    request_notes TEXT NOT NULL DEFAULT '',
                    validated_by TEXT NOT NULL DEFAULT '',
                    rejection_reason TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            cols = {r["name"] for r in conn.execute("PRAGMA table_info(validated_foods)").fetchall()}
            if "name_key" not in cols:
                conn.execute("ALTER TABLE validated_foods ADD COLUMN name_key TEXT NOT NULL DEFAULT ''")
                for row in conn.execute("SELECT id, food_name FROM validated_foods").fetchall():
                    conn.execute(
                        "UPDATE validated_foods SET name_key = ? WHERE id = ?",
                        (normalize_food_key(row["food_name"]), row["id"]),
                    )
            conn.execute(
                """
                CREATE UNIQUE INDEX IF NOT EXISTS idx_vf_sqlite_approved_unique
                ON validated_foods (name_key) WHERE status = 'approved' AND name_key != ''
                """
            )
            conn.execute(
                """
                CREATE UNIQUE INDEX IF NOT EXISTS idx_vf_sqlite_pending_user_unique
                ON validated_foods (requested_by, name_key)
                WHERE status = 'pending' AND requested_by IS NOT NULL AND name_key != ''
                """
            )
            conn.commit()
            cls._sqlite_ready = True
        return conn

    @classmethod
    def _try_supabase(cls, fn):
        if cls._use_sqlite_fallback or (
            not supabase.uses_postgres and (not settings.SUPABASE_REST_URL or not settings.SUPABASE_KEY)
        ):
            return _FALLBACK_SENTINEL
        try:
            return fn()
        except Exception as exc:
            if _is_missing_table_error(exc):
                if not cls._use_sqlite_fallback:
                    logger.warning(
                        "Table 'validated_foods' not yet present in Supabase (%s); using local SQLite store. "
                        "Run backend/sql/add_validated_foods.sql in Supabase SQL Editor for cloud storage.",
                        exc,
                    )
                    cls._use_sqlite_fallback = True
                return _FALLBACK_SENTINEL
            if _is_unique_violation(exc):
                raise ValueError("Makanan dengan nama serupa sudah terdaftar.") from exc
            raise

    @classmethod
    def invalidate_cache(cls) -> None:
        app_cache.delete(app_cache.key_validated_foods_approved())
        app_cache.delete(app_cache.key_validated_foods_counts())
        try:
            from api.services.detection_service import DetectionService

            DetectionService.clear_fast_cache()
        except Exception:
            pass

    @classmethod
    def list_approved(cls, limit: int = 2000) -> list[dict]:
        use_cache = limit >= 2000
        if use_cache:
            cached = app_cache.get(app_cache.key_validated_foods_approved())
            if cached is not None:
                return cached

        def _fetch_paginated() -> list[dict]:
            # Supabase PostgREST caps responses at 1000 rows per call; page through chunks up to limit
            page_size = min(1000, max(1, limit))
            rows: list[dict] = []
            offset = 0
            while len(rows) < limit:
                batch = supabase.select(
                    cls.TABLE,
                    {
                        "status": "eq.approved",
                        "order": "updated_at.desc",
                        "limit": str(min(page_size, limit - len(rows))),
                        "offset": str(offset),
                    },
                )
                rows.extend(batch)
                if len(batch) < page_size:
                    break
                offset += len(batch)
            return rows

        res = cls._try_supabase(_fetch_paginated)
        if res is _FALLBACK_SENTINEL:
            with cls._sqlite_lock, closing(cls._get_sqlite_conn()) as conn:
                cur = conn.execute(
                    "SELECT * FROM validated_foods WHERE status = 'approved' ORDER BY updated_at DESC LIMIT ?",
                    (limit,),
                )
                res = [dict(r) for r in cur.fetchall()]

        if use_cache:
            app_cache.set(app_cache.key_validated_foods_approved(), res, app_cache.TTL_FOOD_CATALOG)
        return res

    @classmethod
    def count_by_status(cls) -> dict[str, int]:
        cached = app_cache.get(app_cache.key_validated_foods_counts())
        if cached is not None:
            return dict(cached)

        counts = {"pending": 0, "approved": 0, "rejected": 0}

        def _fetch_exact_counts() -> dict[str, int]:
            return {
                st: supabase.count(cls.TABLE, {"status": f"eq.{st}"})
                for st in ("pending", "approved", "rejected")
            }

        remote_counts = cls._try_supabase(_fetch_exact_counts)
        if remote_counts is not _FALLBACK_SENTINEL:
            counts.update(remote_counts)
        else:
            with cls._sqlite_lock, closing(cls._get_sqlite_conn()) as conn:
                for r in conn.execute("SELECT status, COUNT(*) AS cnt FROM validated_foods GROUP BY status").fetchall():
                    if r["status"] in counts:
                        counts[r["status"]] = int(r["cnt"])

        app_cache.set(app_cache.key_validated_foods_counts(), counts, app_cache.TTL_FOOD_CATALOG)
        return dict(counts)

    @classmethod
    def list_all(cls, status_filter: str | None = None, limit: int = 300) -> list[dict]:
        valid_status = status_filter if status_filter in ("pending", "approved", "rejected") else None

        def _fetch():
            params = {"order": "created_at.desc", "limit": str(limit)}
            if valid_status:
                params["status"] = f"eq.{valid_status}"
            return supabase.select(cls.TABLE, params)

        res = cls._try_supabase(_fetch)
        if res is not _FALLBACK_SENTINEL:
            return res

        with cls._sqlite_lock, closing(cls._get_sqlite_conn()) as conn:
            if valid_status:
                cur = conn.execute(
                    "SELECT * FROM validated_foods WHERE status = ? ORDER BY created_at DESC LIMIT ?",
                    (valid_status, limit),
                )
            else:
                cur = conn.execute(
                    "SELECT * FROM validated_foods ORDER BY created_at DESC LIMIT ?",
                    (limit,),
                )
            return [dict(r) for r in cur.fetchall()]

    @classmethod
    def list_by_requester(cls, user_id: str, limit: int = 100) -> list[dict]:
        res = cls._try_supabase(
            lambda: supabase.select(
                cls.TABLE,
                {"requested_by": f"eq.{user_id}", "order": "created_at.desc", "limit": str(limit)},
            )
        )
        if res is not _FALLBACK_SENTINEL:
            return res

        with cls._sqlite_lock, closing(cls._get_sqlite_conn()) as conn:
            cur = conn.execute(
                "SELECT * FROM validated_foods WHERE requested_by = ? ORDER BY created_at DESC LIMIT ?",
                (str(user_id), limit),
            )
            return [dict(r) for r in cur.fetchall()]

    @classmethod
    def find_by_id(cls, item_id: str) -> dict | None:
        res = cls._try_supabase(lambda: supabase.select(cls.TABLE, {"id": f"eq.{item_id}"}))
        if res is not _FALLBACK_SENTINEL:
            return res[0] if res else None

        with cls._sqlite_lock, closing(cls._get_sqlite_conn()) as conn:
            row = conn.execute("SELECT * FROM validated_foods WHERE id = ?", (str(item_id),)).fetchone()
            return dict(row) if row else None

    @classmethod
    def create(cls, data: dict) -> dict:
        now = _now_iso()
        payload = {
            "food_name": data["food_name"],
            "calories_100g": float(data.get("calories_100g", 0)),
            "protein_100g": float(data.get("protein_100g", 0)),
            "carbs_100g": float(data.get("carbs_100g", 0)),
            "fat_100g": float(data.get("fat_100g", 0)),
            "fiber_100g": float(data.get("fiber_100g", 0)),
            "sugar_100g": float(data.get("sugar_100g", 0)),
            "serving_grams": float(data.get("serving_grams", 100)),
            "status": data.get("status", "pending"),
            "requested_by": str(data["requested_by"]) if data.get("requested_by") else None,
            "requester_name": data.get("requester_name", ""),
            "request_notes": data.get("request_notes", ""),
            "validated_by": data.get("validated_by", ""),
            "rejection_reason": data.get("rejection_reason", ""),
            "created_at": now,
            "updated_at": now,
        }

        res = cls._try_supabase(lambda: supabase.insert(cls.TABLE, payload))
        if res is _FALLBACK_SENTINEL:
            row = {"id": str(uuid.uuid4()), "name_key": normalize_food_key(payload["food_name"]), **payload}
            cols = list(row.keys())
            placeholders = ", ".join("?" for _ in cols)
            try:
                with cls._sqlite_lock, closing(cls._get_sqlite_conn()) as conn:
                    conn.execute(
                        f"INSERT INTO validated_foods ({', '.join(cols)}) VALUES ({placeholders})",
                        [row[c] for c in cols],
                    )
                    conn.commit()
            except sqlite3.IntegrityError as exc:
                raise ValueError("Makanan dengan nama serupa sudah terdaftar.") from exc
            res = row

        cls.invalidate_cache()
        return res

    @classmethod
    def update(cls, item_id: str, data: dict) -> dict:
        updates = {**data, "updated_at": _now_iso()}

        res = cls._try_supabase(lambda: supabase.update(cls.TABLE, {"id": str(item_id)}, updates))
        if res is _FALLBACK_SENTINEL:
            allowed = {
                "food_name",
                "calories_100g",
                "protein_100g",
                "carbs_100g",
                "fat_100g",
                "fiber_100g",
                "sugar_100g",
                "serving_grams",
                "status",
                "validated_by",
                "rejection_reason",
                "request_notes",
                "updated_at",
            }
            filtered = {k: v for k, v in updates.items() if k in allowed}
            if "food_name" in filtered:
                filtered["name_key"] = normalize_food_key(filtered["food_name"])
            set_clause = ", ".join(f"{k} = ?" for k in filtered)
            try:
                with cls._sqlite_lock, closing(cls._get_sqlite_conn()) as conn:
                    cur = conn.execute(
                        f"UPDATE validated_foods SET {set_clause} WHERE id = ?",
                        [*filtered.values(), str(item_id)],
                    )
                    conn.commit()
                    if cur.rowcount == 0:
                        res = {}
                    else:
                        fetched = conn.execute("SELECT * FROM validated_foods WHERE id = ?", (str(item_id),)).fetchone()
                        res = dict(fetched) if fetched else {}
            except sqlite3.IntegrityError as exc:
                raise ValueError("Makanan dengan nama serupa sudah ada di katalog tervalidasi.") from exc

        cls.invalidate_cache()
        return res

    @classmethod
    def delete(cls, item_id: str) -> bool:
        res = cls._try_supabase(lambda: supabase.delete(cls.TABLE, {"id": str(item_id)}))
        if res is _FALLBACK_SENTINEL:
            with cls._sqlite_lock, closing(cls._get_sqlite_conn()) as conn:
                cur = conn.execute("DELETE FROM validated_foods WHERE id = ?", (str(item_id),))
                conn.commit()
                res = cur.rowcount > 0

        cls.invalidate_cache()
        return bool(res)
