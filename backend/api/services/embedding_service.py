"""
Gemini Semantic Embedding Service for Jimamet RAG Pipeline.
Generates 768-dimensional L2-normalized vectors using Google Gemini `gemini-embedding-001`
with query caching and batched document embedding.
"""

import os
import re
import time
import logging
from typing import List, Optional

import numpy as np

from api import cache as app_cache

logger = logging.getLogger(__name__)


def _load_genai():
    """Lazily import optional google-genai SDK so CI/VPS stay lightweight when unset."""
    try:
        import google.genai as genai
        from google.genai import types as genai_types

        return genai, genai_types
    except ImportError:
        return None, None


class EmbeddingService:
    """Optional wrapper around Gemini Embeddings API with normalization, batching, and caching."""

    MODEL_NAME = "gemini-embedding-001"
    EMBEDDING_DIM = 768

    @staticmethod
    def _l2_normalize(values: List[float] | np.ndarray) -> List[float]:
        arr = np.asarray(values, dtype=np.float32)
        norm = float(np.linalg.norm(arr))
        if norm > 0.0:
            arr = arr / norm
        return arr.tolist()

    @classmethod
    def embed_query(cls, text: str, use_cache: bool = True) -> Optional[List[float]]:
        """
        Embed a single search query into a 768-dim L2-normalized vector.
        Returns None cleanly if GEMINI_API_KEY is absent, google-genai is uninstalled, or API fails.
        """
        clean = (text or "").strip()
        if not clean:
            return None

        api_key = os.environ.get("GEMINI_API_KEY")
        if not api_key:
            return None

        cache_key = app_cache.key_rag_embedding(clean)
        if use_cache:
            cached = app_cache.get(cache_key)
            if cached is not None:
                return cached

        genai, genai_types = _load_genai()
        if genai is None:
            logger.debug("[EmbeddingService] Optional google-genai package is not installed; skipping dense embedding.")
            return None

        try:
            client = genai.Client(
                api_key=api_key,
                http_options=genai_types.HttpOptions(timeout=10000),
            )
            resp = client.models.embed_content(
                model=cls.MODEL_NAME,
                contents=[clean],
                config=genai_types.EmbedContentConfig(
                    task_type="RETRIEVAL_QUERY",
                    output_dimensionality=cls.EMBEDDING_DIM,
                ),
            )
            if not resp or not getattr(resp, "embeddings", None):
                return None

            vec = cls._l2_normalize(resp.embeddings[0].values)
            if use_cache:
                app_cache.set(cache_key, vec, app_cache.TTL_RAG_EMBEDDING)
            return vec
        except Exception as exc:
            logger.warning("[EmbeddingService] Query embedding failed: %s", exc)
            return None

    @classmethod
    def embed_documents(
        cls,
        texts: List[str],
        batch_size: int = 90,
        max_wait_sec: float = 65.0,
    ) -> Optional[List[List[float]]]:
        """
        Embed a list of corpus documents in batches using `RETRIEVAL_DOCUMENT`.
        Automatically respects Gemini Free-Tier per-minute `retryDelay` windows on 429.
        Returns list of 768-dim normalized vectors or None if API key/SDK is missing or fails.
        """
        if not texts:
            return []

        api_key = os.environ.get("GEMINI_API_KEY")
        if not api_key:
            logger.warning("[EmbeddingService] GEMINI_API_KEY not set; cannot embed documents.")
            return None

        genai, genai_types = _load_genai()
        if genai is None:
            logger.warning("[EmbeddingService] Optional google-genai package is not installed; cannot embed documents.")
            return None

        client = genai.Client(
            api_key=api_key,
            http_options=genai_types.HttpOptions(timeout=25000),
        )
        all_vectors: List[List[float]] = []
        step = max(1, batch_size)

        for start in range(0, len(texts), step):
            batch = texts[start : start + step]
            last_err = None
            batch_vectors: Optional[List[List[float]]] = None

            for attempt in range(4):
                try:
                    resp = client.models.embed_content(
                        model=cls.MODEL_NAME,
                        contents=batch,
                        config=genai_types.EmbedContentConfig(
                            task_type="RETRIEVAL_DOCUMENT",
                            output_dimensionality=cls.EMBEDDING_DIM,
                        ),
                    )
                    if not resp or not getattr(resp, "embeddings", None):
                        raise RuntimeError("Empty embedding response from Gemini.")

                    batch_vectors = [cls._l2_normalize(emb.values) for emb in resp.embeddings]
                    break
                except Exception as exc:
                    last_err = exc
                    err_str = str(exc)
                    if ("503" in err_str or "429" in err_str) and attempt < 3:
                        retry_match = re.search(r"retry in ([\d\.]+)s", err_str, re.IGNORECASE)
                        if retry_match:
                            wait_s = min(max_wait_sec, float(retry_match.group(1)) + 3.0)
                        elif "429" in err_str:
                            wait_s = min(max_wait_sec, 55.0)
                        else:
                            wait_s = (attempt + 1) * 2.0
                        logger.info(
                            "[EmbeddingService] Rate-limit/transient pause on batch %d (attempt %d/4), sleeping %.1fs...",
                            start,
                            attempt + 1,
                            wait_s,
                        )
                        time.sleep(wait_s)
                        continue
                    break

            if batch_vectors is None:
                logger.error("[EmbeddingService] Document batch embedding failed at offset %d: %s", start, last_err)
                return None

            all_vectors.extend(batch_vectors)

        return all_vectors
