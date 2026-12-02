"""
Lightweight cache utility for Jimamet.
Wraps Django's cache framework with typed helpers and TTL constants.
"""

import hashlib
from django.core.cache import cache, caches

# TTL Constants (seconds)

TTL_AUTH_TOKEN = 300  # 5 min — token → user lookup
TTL_PROFILE = 300  # 5 min — user profile data
TTL_DASHBOARD = 60  # 1 min — dashboard summary
TTL_FOOD_RECORDS = 60  # 1 min — food record listing
TTL_COACH_SESSIONS = 30  # 30s  — coach session listing
TTL_COACH_MESSAGES = 30  # 30s  — messages within a session
TTL_FOOD_CATALOG = 300  # 5 min — approved validated food catalog & status counts
TTL_RAG_EMBEDDING = 3600  # 1 hr — query embedding vector cache
TTL_RAG_SEARCH = 300  # 5 min — hybrid RAG search results


# Key Builders
def _key(prefix: str, *parts) -> str:
    """Build a cache key from prefix and parts."""
    return f"jm:{prefix}:{':'.join(str(p) for p in parts)}"


def token_digest(token: str) -> str:
    """Stable 16-hex-char SHA-256 prefix identifying a signed session token."""
    return hashlib.sha256(token.encode()).hexdigest()[:16]


def key_auth_token(token: str) -> str:
    """Cache key for token auth — hashed for safety."""
    return _key("auth", token_digest(token))


def key_revoked_token(token: str) -> str:
    """Cache key marking a signed token as revoked after logout."""
    return _key("revoked", token_digest(token))


def key_revoked_session_digest(digest: str) -> str:
    """Cache key matching key_revoked_token() from an already-computed token digest."""
    return _key("revoked", digest)


def key_used_ws_token(nonce: str) -> str:
    """Cache key marking a one-time WebSocket ticket nonce as consumed."""
    return _key("wsused", nonce)


def key_profile(user_id) -> str:
    return _key("profile", user_id)


def key_dashboard(user_id, date_str: str) -> str:
    return _key("dash", user_id, date_str)


def key_food_records(user_id) -> str:
    return _key("food", user_id)


def key_coach_sessions(user_id) -> str:
    return _key("csess", user_id)


def key_coach_session_detail(user_id, session_id) -> str:
    return _key("csdet", user_id, session_id)


def key_consultations_list() -> str:
    return _key("consul", "list")


def key_user_consultations(user_id) -> str:
    return _key("consul", "user", user_id)


def key_validated_foods_approved() -> str:
    return _key("vfoods", "approved")


def key_validated_foods_counts() -> str:
    return _key("vfoods", "counts")


def key_rag_embedding(text: str) -> str:
    h = hashlib.sha256(text.strip().lower().encode("utf-8")).hexdigest()[:20]
    return _key("ragemb", h)


def key_rag_search(query: str, doc_type: str = "", top_k: int = 5) -> str:
    raw = f"{query.strip().lower()}|{doc_type or 'all'}|{top_k}"
    h = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:20]
    return _key("ragsrch", h)


# Cache Operations
def get(key: str):
    """Get a value from cache. Returns None on miss."""
    return cache.get(key)


def set(key: str, value, ttl: int):
    """Set a value in cache with TTL in seconds."""
    cache.set(key, value, ttl)


def delete(key: str):
    """Delete a single cache key."""
    cache.delete(key)


def _revocation_store():
    return caches["auth_revocations"]


def revocation_get(key: str):
    """Read from the dedicated revocation cache so normal traffic cannot evict security entries."""
    return _revocation_store().get(key)


def revocation_set(key: str, value, ttl: int):
    """Write to the dedicated revocation cache with TTL in seconds."""
    _revocation_store().set(key, value, ttl)


def revocation_add(key: str, value, ttl: int) -> bool:
    """Atomically insert into the revocation cache; returns False if key already exists."""
    return bool(_revocation_store().add(key, value, ttl))
