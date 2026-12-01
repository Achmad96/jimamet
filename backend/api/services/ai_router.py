"""
Shared OpenAI-compatible AI router client (9Router primary, OpenRouter fallback).
"""

import base64
import logging
import os
import threading
import time

import requests

logger = logging.getLogger(__name__)

_thread_local = threading.local()

DEFAULT_NINEROUTER_BASE_URL = "http://127.0.0.1:20128/v1"
DEFAULT_NINEROUTER_MODEL = "oc/nemotron-3.5-super-vl-free"
DEFAULT_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
DEFAULT_OPENROUTER_MODEL = "google/gemini-2.5-flash"
DEFAULT_MAX_TOKENS = 1024
MAX_RETRY_TOKENS = 2048
MAX_POST_ATTEMPTS = 3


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


def _extract_result(payload: object) -> tuple[str | None, str | None]:
    if not isinstance(payload, dict):
        return None, None
    choices = payload.get("choices")
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        return None, None
    first = choices[0]
    finish_reason = first.get("finish_reason")
    msg = first.get("message")
    content = msg.get("content") if isinstance(msg, dict) else None
    if isinstance(content, str):
        text = content.strip()
        return (text or None), finish_reason
    if isinstance(content, list):
        parts = [
            part.get("text", "")
            for part in content
            if isinstance(part, dict) and part.get("type") == "text"
        ]
        text = "".join(parts).strip()
        return (text or None), finish_reason
    return None, finish_reason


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
    temperature: float | None = None,
    provider_name: str = "9Router",
) -> str | None:
    """Call an OpenAI-compatible chat completions endpoint with text-only and truncation fallbacks."""
    url = _resolve_completions_url(base_url)
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    deadline = time.monotonic() + max(1.0, float(timeout))
    attempts = 0
    effective_max_tokens = DEFAULT_MAX_TOKENS if max_tokens is None else max(1, min(MAX_RETRY_TOKENS, int(max_tokens)))

    def _post(req_messages: list[dict], effort: str | None, tokens: int) -> tuple[str | None, str | None]:
        nonlocal attempts
        if attempts >= MAX_POST_ATTEMPTS:
            raise requests.Timeout("AI router retry attempt budget exceeded")
        remaining = deadline - time.monotonic()
        if remaining < 1.0:
            raise requests.Timeout("AI router shared deadline exceeded")
        attempts += 1
        body: dict = {"model": model, "messages": req_messages, "stream": False, "max_tokens": tokens}
        if effort:
            body["reasoning_effort"] = effort
        if temperature is not None:
            body["temperature"] = temperature
        resp = _get_session().post(url, headers=headers, json=body, timeout=remaining)
        resp.raise_for_status()
        return _extract_result(resp.json())

    def _send(req_messages: list[dict]) -> str | None:
        used_effort = reasoning_effort
        used_tokens = effective_max_tokens
        try:
            text, finish_reason = _post(req_messages, used_effort, used_tokens)
        except requests.HTTPError as e:
            # Some providers/models reject reasoning_effort with 400/422; retry once without it.
            status = getattr(e.response, "status_code", None)
            if used_effort and status in (400, 422):
                logger.warning("[%s] Rejected reasoning_effort=%s (%s), retrying default.", provider_name, used_effort, status)
                used_effort = None
                used_tokens = min(MAX_RETRY_TOKENS, max(used_tokens, DEFAULT_MAX_TOKENS))
                text, finish_reason = _post(req_messages, used_effort, used_tokens)
            else:
                raise

        # Retry once with a larger capped token budget if a reasoning model hits max_tokens mid-reply.
        is_cut_off = finish_reason == "length" and (
            not text or len(text) < 60 or not text.endswith((".", "!", "?", '"', "'", ")", "}"))
        )
        if is_cut_off:
            retry_tokens = MAX_RETRY_TOKENS
            if retry_tokens > used_tokens:
                logger.warning(
                    "[%s] Truncated response (len=%s, max_tokens=%s), retrying with max_tokens=%s.",
                    provider_name,
                    len(text or ""),
                    used_tokens,
                    retry_tokens,
                )
                text, finish_reason = _post(req_messages, used_effort, retry_tokens)

        if finish_reason == "length" and (not text or len(text) < 40):
            logger.warning("[%s] Discarding severely truncated response (len=%s).", provider_name, len(text or ""))
            return None

        return text

    if image_bytes:
        try:
            text = _send(_attach_image(messages, image_bytes))
            if text:
                return text
            logger.warning("[%s] Multimodal response empty, retrying text-only.", provider_name)
        except (requests.Timeout, requests.ConnectionError) as e:
            # Skip text-only retry when the provider itself is unreachable or timed out
            logger.warning("[%s] Multimodal call unreachable/timed out (%s), skipping retry.", provider_name, e)
            return None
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
    temperature: float | None = None,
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
        temperature=temperature,
        provider_name="9Router",
    )


def call_openrouter(
    messages: list[dict],
    *,
    max_tokens: int | None = None,
    timeout: int = 15,
    image_bytes: bytes | None = None,
    temperature: float | None = None,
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
        temperature=temperature,
        provider_name="OpenRouter",
    )
