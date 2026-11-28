"""
Lightweight pure-Python dual-channel TF-IDF (word 1-2 grams + char_wb 3-5 grams)
Cosine Similarity service for Indonesian Food Nutrition CSV lookup.
Replaces scikit-learn/scipy (~55 MB) with zero external ML dependencies.
"""

from collections import Counter
import csv
import logging
import math
import os
import re
import threading
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)


class _SparseTfidfIndex:
    """Sublinear TF + smooth IDF + L2-normalized sparse cosine index (matches sklearn defaults)."""

    def __init__(self, mode: str, ngram_range: tuple[int, int]):
        self.mode = mode  # "word" | "char_wb"
        self.ngram_range = ngram_range
        self.idf: Dict[str, float] = {}
        self.doc_vectors: List[Dict[str, float]] = []

    def _extract_terms(self, text: str) -> List[str]:
        lo, hi = self.ngram_range
        if self.mode == "word":
            tokens = re.findall(r"(?u)\b\w\w+\b", text)
            terms = []
            for n in range(lo, hi + 1):
                if n == 1:
                    terms.extend(tokens)
                else:
                    terms.extend(" ".join(tokens[i : i + n]) for i in range(len(tokens) - n + 1))
            return terms

        # char_wb: pad each whitespace-delimited token with spaces on both sides
        terms = []
        for tok in text.split():
            padded = f" {tok} "
            length = len(padded)
            for n in range(lo, hi + 1):
                if n <= length:
                    terms.extend(padded[i : i + n] for i in range(length - n + 1))
        return terms

    def _vectorize(self, text: str) -> Dict[str, float]:
        counts = Counter(self._extract_terms(text))
        vec: Dict[str, float] = {}
        norm_sq = 0.0
        for term, cnt in counts.items():
            idf_val = self.idf.get(term)
            if idf_val is None:
                continue
            w = (1.0 + math.log(cnt)) * idf_val
            vec[term] = w
            norm_sq += w * w
        if norm_sq > 0.0:
            inv_norm = 1.0 / math.sqrt(norm_sq)
            for k in vec:
                vec[k] *= inv_norm
        return vec

    def fit(self, corpus: List[str]) -> None:
        n_docs = len(corpus)
        df: Counter[str] = Counter()
        for doc in corpus:
            for term in set(self._extract_terms(doc)):
                df[term] += 1
        self.idf = {term: math.log((1.0 + n_docs) / (1.0 + freq)) + 1.0 for term, freq in df.items()}
        self.doc_vectors = [self._vectorize(doc) for doc in corpus]

    def cosine_scores(self, query: str) -> List[float]:
        q_vec = self._vectorize(query)
        if not q_vec:
            return [0.0] * len(self.doc_vectors)
        q_items = q_vec.items()
        return [sum(qw * d_vec.get(term, 0.0) for term, qw in q_items) for d_vec in self.doc_vectors]


class NutritionRetrievalService:
    """
    Information Retrieval (IR) service using dual-channel TF-IDF (word + char n-grams)
    and Cosine Similarity against the Indonesian Food Nutrition database.
    """

    BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

    _CANDIDATE_PATHS = [
        os.path.join(os.path.dirname(BASE_DIR), "indonesian_foods_nutrition.csv"),
        os.path.join(BASE_DIR, "indonesian_foods_nutrition.csv"),
        os.path.join(os.path.dirname(os.path.dirname(BASE_DIR)), "indonesian_foods_nutrition.csv"),
    ]

    _STOP_DESCRIPTORS = {
        "masakan", "segar", "mentah", "kering", "rebus", "kukus",
        "dengan", "dan", "rasa", "ala", "var", "sedang", "asli",
    }

    _lock = threading.Lock()
    _is_initialized = False
    _records: List[Dict[str, Any]] = []
    _cleaned_corpus: List[str] = []
    _exact_index: Dict[str, int] = {}
    _word_index: Optional[_SparseTfidfIndex] = None
    _char_index: Optional[_SparseTfidfIndex] = None
    _active_csv_path: Optional[str] = None

    @classmethod
    def _find_csv_path(cls) -> Optional[str]:
        for path in cls._CANDIDATE_PATHS:
            if os.path.exists(path):
                return path
        return None

    @classmethod
    def _clean_text(cls, text: str, remove_descriptors: bool = True) -> str:
        if not text:
            return ""
        text = text.lower().replace("_", " ").replace("-", " ")
        text = re.sub(r"[^\w\s]", " ", text)
        tokens = text.split()
        if remove_descriptors:
            filtered = [t for t in tokens if t not in cls._STOP_DESCRIPTORS]
            if filtered:
                tokens = filtered
        return " ".join(tokens).strip()

    @classmethod
    def _parse_val(cls, val_str: Any) -> float:
        if not val_str:
            return 0.0
        match = re.search(r"[\d\.]+", str(val_str))
        return float(match.group()) if match else 0.0

    @classmethod
    def initialize(cls, csv_path: Optional[str] = None) -> bool:
        """Load nutrition CSV and build in-memory pure-Python TF-IDF indexes."""
        with cls._lock:
            if cls._is_initialized and not csv_path:
                return True

            path = csv_path or cls._find_csv_path()
            if not path or not os.path.exists(path):
                logger.error("[NutritionRetrieval] CSV database not found. Checked: %s", cls._CANDIDATE_PATHS)
                return False

            try:
                records: List[Dict[str, Any]] = []
                cleaned_corpus: List[str] = []
                exact_index: Dict[str, int] = {}

                with open(path, newline="", encoding="utf-8") as csvfile:
                    for row in csv.DictReader(csvfile):
                        food_name = row.get("food_name", "").strip()
                        if not food_name or food_name.lower() == "unknown":
                            continue
                        cleaned = cls._clean_text(food_name)
                        if not cleaned:
                            continue

                        idx = len(records)
                        records.append({
                            "food_name": food_name,
                            "energy_100g": cls._parse_val(row.get("energy")),
                            "fat_100g": cls._parse_val(row.get("total_fat")),
                            "carbs_100g": cls._parse_val(row.get("total_carbohydrates")),
                            "protein_100g": cls._parse_val(row.get("protein")),
                            "raw_row": row,
                        })
                        cleaned_corpus.append(cleaned)
                        exact_index.setdefault(cleaned, idx)

                if not records:
                    logger.warning("[NutritionRetrieval] No valid records loaded from %s", path)
                    return False

                word_index = _SparseTfidfIndex("word", (1, 2))
                word_index.fit(cleaned_corpus)
                char_index = _SparseTfidfIndex("char_wb", (3, 5))
                char_index.fit(cleaned_corpus)

                cls._records = records
                cls._cleaned_corpus = cleaned_corpus
                cls._exact_index = exact_index
                cls._word_index = word_index
                cls._char_index = char_index
                cls._active_csv_path = path
                cls._is_initialized = True

                logger.info("[NutritionRetrieval] Indexed %d food records from '%s' (pure-Python TF-IDF).", len(records), path)
                return True
            except Exception as e:
                logger.error("[NutritionRetrieval] Failed to initialize TF-IDF index: %s", e)
                return False

    @classmethod
    def retrieve(
        cls,
        food_query: str,
        threshold: float = 0.40,
        word_weight: float = 0.55,
        char_weight: float = 0.45,
    ) -> Optional[Dict[str, Any]]:
        if not cls._is_initialized and not cls.initialize():
            return None

        clean_query = cls._clean_text(food_query)
        if not clean_query:
            return None

        # 1. O(1) exact match on cleaned name
        exact_idx = cls._exact_index.get(clean_query)
        if exact_idx is not None:
            return {
                **cls._records[exact_idx],
                "similarity_score": 1.0,
                "query": food_query,
                "clean_query": clean_query,
                "match_type": "exact",
            }

        # 2. Dual-channel TF-IDF cosine similarity + Indonesian head-noun bonus
        try:
            sim_word = cls._word_index.cosine_scores(clean_query)
            sim_char = cls._char_index.cosine_scores(clean_query)
            query_first_token = clean_query.split()[0]

            best_idx = 0
            best_score = -1.0
            for idx, corpus_text in enumerate(cls._cleaned_corpus):
                score = (word_weight * sim_word[idx]) + (char_weight * sim_char[idx])
                if corpus_text.startswith(clean_query):
                    score += 0.15
                elif corpus_text.startswith(query_first_token):
                    score += 0.08
                if score > best_score:
                    best_score = score
                    best_idx = idx

            if best_score < threshold:
                return None

            return {
                **cls._records[best_idx],
                "similarity_score": round(best_score, 4),
                "query": food_query,
                "clean_query": clean_query,
                "match_type": "tfidf_cosine",
            }
        except Exception as e:
            logger.error("[NutritionRetrieval] Retrieval error for '%s': %s", food_query, e)
            return None

    @classmethod
    def retrieve_top_k(
        cls,
        food_query: str,
        k: int = 3,
        threshold: float = 0.20,
    ) -> List[Dict[str, Any]]:
        if not cls._is_initialized and not cls.initialize():
            return []

        clean_query = cls._clean_text(food_query)
        if not clean_query:
            return []

        try:
            sim_word = cls._word_index.cosine_scores(clean_query)
            sim_char = cls._char_index.cosine_scores(clean_query)
            scored = [
                ((0.55 * sim_word[i]) + (0.45 * sim_char[i]), i)
                for i in range(len(cls._records))
            ]
            scored.sort(key=lambda item: item[0], reverse=True)
            results = []
            for score, idx in scored[:k]:
                if score >= threshold:
                    results.append({
                        **cls._records[idx],
                        "similarity_score": round(score, 4),
                        "query": food_query,
                    })
            return results
        except Exception as e:
            logger.error("[NutritionRetrieval] top-k retrieval error: %s", e)
            return []
