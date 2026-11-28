"""
Shared OpenAI-compatible AI router client (9Router primary, OpenRouter fallback).
"""

import base64
import logging
import os
import threading

import requests

logger = logging.getLogger(__name__)

_thread_local = threading.local()

DEFAULT_NINEROUTER_BASE_URL = "http://127.0.0.1:20128/v1"
DEFAULT_NINEROUTER_MODEL = "jimamet-ai"
DEFAULT_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
DEFAULT_OPENROUTER_MODEL = "google/gemini-2.5-flash"


def _get_session() -> requests.Session:
    session = getattr(_thread_local, "session", None)
    if session is None:
        session = requests.Session()
        _thread_local.session = session
    return session


def _resolve_completions_url(base_url: str) -> str:
    cleaned = base_url.strip().rstrip("/")
    if cleaned.endswith("/chat/completions"):
        return cleaned
    return f"{cleaned}/chat/completions"


def _extract_text(payload: dict) -> str | None:
    choices = payload.get("choices") or []
    if not choices:
        return None
    content = (choices[0].get("message") or {}).get("content")
    if isinstance(content, str):
        text = content.strip()
        return text or None
    if isinstance(content, list):
        parts = [
            part.get("text", "")
            for part in content
            if isinstance(part, dict) and part.get("type") == "text"
        ]
        text = "".join(parts).strip()
        return text or None
    return None


def _attach_image(messages: list[dict], image_bytes: bytes) -> list[dict]:
    b64 = base64.b64encode(image_bytes).decode("ascii")
    image_part = {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}}

    copied = [dict(msg) for msg in messages]
    for idx in range(len(copied) - 1, -1, -1):
        if copied[idx].get("role") == "user":
            content = copied[idx].get("content", "")
            text_str = content if isinstance(content, str) else ""
            copied[idx]["content"] = [{"type": "text", "text": text_str}, image_part]
            return copied

    copied.append({"role": "user", "content": [{"type": "text", "text": ""}, image_part]})
    return copied


def call_openai_chat(
    base_url: str,
    api_key: str,
    model: str,
    messages: list[dict],
    *,
    max_tokens: int | None = None,
    timeout: int = 20,
    image_bytes: bytes | None = None,
    reasoning_effort: str | None = None,
    provider_name: str = "9Router",
) -> str | None:
    """Call an OpenAI-compatible chat completions endpoint with text-only fallback."""
    url = _resolve_completions_url(base_url)
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    def _post(req_messages: list[dict], effort: str | None) -> str | None:
        body: dict = {"model": model, "messages": req_messages, "stream": False}
        if max_tokens is not None:
            body["max_tokens"] = max_tokens
        if effort:
            body["reasoning_effort"] = effort
        resp = _get_session().post(url, headers=headers, json=body, timeout=timeout)
        resp.raise_for_status()
        return _extract_text(resp.json())

    def _send(req_messages: list[dict]) -> str | None:
        try:
            return _post(req_messages, reasoning_effort)
        except requests.HTTPError as e:
            # Some providers/models reject reasoning_effort with 400/422; retry once without it.
            status = getattr(e.response, "status_code", None)
            if reasoning_effort and status in (400, 422):
                logger.warning("[%s] Rejected reasoning_effort=%s (%s), retrying default.", provider_name, reasoning_effort, status)
                return _post(req_messages, None)
            raise

    if image_bytes:
        try:
            text = _send(_attach_image(messages, image_bytes))
            if text:
                return text
            logger.warning("[%s] Multimodal response empty, retrying text-only.", provider_name)
        except Exception as e:
            logger.warning("[%s] Multimodal call failed (%s), retrying text-only.", provider_name, e)

    try:
        return _send(messages)
    except Exception as e:
        logger.error("[%s ERROR] %s: %s", provider_name, type(e).__name__, e)
        return None


def is_ninerouter_configured() -> bool:
    return bool(os.environ.get("NINEROUTER_API_KEY", "").strip())


def call_ninerouter(
    messages: list[dict],
    *,
    max_tokens: int | None = None,
    timeout: int = 25,
    image_bytes: bytes | None = None,
    reasoning_effort: str | None = None,
) -> str | None:
    """Call local 9Router gateway if NINEROUTER_API_KEY is configured."""
    api_key = os.environ.get("NINEROUTER_API_KEY", "").strip()
    if not api_key:
        return None
    base_url = os.environ.get("NINEROUTER_BASE_URL", DEFAULT_NINEROUTER_BASE_URL).strip() or DEFAULT_NINEROUTER_BASE_URL
    model = os.environ.get("NINEROUTER_MODEL", DEFAULT_NINEROUTER_MODEL).strip() or DEFAULT_NINEROUTER_MODEL
    return call_openai_chat(
        base_url,
        api_key,
        model,
        messages,
        max_tokens=max_tokens,
        timeout=timeout,
        image_bytes=image_bytes,
        reasoning_effort=reasoning_effort,
        provider_name="9Router",
    )


def call_openrouter(
    messages: list[dict],
    *,
    max_tokens: int | None = None,
    timeout: int = 15,
    image_bytes: bytes | None = None,
) -> str | None:
    """Call OpenRouter fallback endpoint if OPENROUTER_API_KEY is configured."""
    api_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if not api_key:
        return None
    base_url = os.environ.get("OPENROUTER_BASE_URL", DEFAULT_OPENROUTER_BASE_URL).strip() or DEFAULT_OPENROUTER_BASE_URL
    model = os.environ.get("OPENROUTER_MODEL", DEFAULT_OPENROUTER_MODEL).strip() or DEFAULT_OPENROUTER_MODEL
    return call_openai_chat(
        base_url,
        api_key,
        model,
        messages,
        max_tokens=max_tokens,
        timeout=timeout,
        image_bytes=image_bytes,
        provider_name="OpenRouter",
    )
