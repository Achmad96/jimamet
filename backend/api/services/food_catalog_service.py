"""Service for searching validated food catalog, patient food requests, and nutritionist validation."""

import re
from typing import Any

from api.models.validated_food_model import ValidatedFoodModel, normalize_food_key
from api.services.nutrition_retrieval_service import NutritionRetrievalService

MAX_PENDING_REQUESTS_PER_USER = 10


def _parse_bounded_float(raw: Any, field_label: str, lo: float, hi: float, default: float | None = None) -> float:
    if raw is None or raw == "":
        if default is not None:
            return default
        raise ValueError(f"{field_label} wajib diisi.")
    try:
        val = float(str(raw).replace(",", "."))
    except (TypeError, ValueError):
        raise ValueError(f"{field_label} harus berupa angka yang valid.")
    if not (lo <= val <= hi):
        raise ValueError(f"{field_label} harus berada di antara {lo:g} sampai {hi:g}.")
    return round(val, 1)


def _format_catalog_row(row: dict) -> dict:
    return {
        "id": str(row.get("id", "")),
        "food_name": row.get("food_name", ""),
        "calories_100g": round(float(row.get("calories_100g") or 0), 1),
        "protein_100g": round(float(row.get("protein_100g") or 0), 1),
        "carbs_100g": round(float(row.get("carbs_100g") or 0), 1),
        "fat_100g": round(float(row.get("fat_100g") or 0), 1),
        "fiber_100g": round(float(row.get("fiber_100g") or 0), 1),
        "sugar_100g": round(float(row.get("sugar_100g") or 0), 1),
        "serving_grams": max(10, round(float(row.get("serving_grams") or 100))),
        "source": "nutritionist",
        "validated_by": row.get("validated_by") or "Ahli Gizi Klinis",
    }


def _format_request_row(row: dict) -> dict:
    return {
        **_format_catalog_row(row),
        "status": row.get("status", "pending"),
        "requested_by": str(row["requested_by"]) if row.get("requested_by") else None,
        "requester_name": row.get("requester_name") or "",
        "request_notes": row.get("request_notes") or "",
        "rejection_reason": row.get("rejection_reason") or "",
        "created_at": row.get("created_at") or "",
        "updated_at": row.get("updated_at") or "",
    }


class FoodCatalogService:
    """Unified manual food catalog search + patient request -> nutritionist validation workflow."""

    @classmethod
    def find_approved_match(cls, food_label: str) -> dict | None:
        """Exact normalized match in nutritionist-validated catalog for camera/manual lookup."""
        target = normalize_food_key(food_label)
        if not target:
            return None
        for row in ValidatedFoodModel.list_approved():
            if normalize_food_key(row.get("food_name", "")) == target:
                return _format_catalog_row(row)
        return None

    @classmethod
    def search_catalog(cls, query: str, limit: int = 15) -> list[dict]:
        """Search nutritionist-validated foods first, then 539 curated Indonesian CSV foods."""
        cap = max(1, min(40, int(limit)))
        q_norm = normalize_food_key(query)
        q_tokens = [t for t in q_norm.split() if len(t) >= 2]

        approved_rows = ValidatedFoodModel.list_approved()
        matched_custom: list[tuple[float, dict]] = []
        seen_names: set[str] = set()

        for row in approved_rows:
            item = _format_catalog_row(row)
            name_norm = normalize_food_key(item["food_name"])
            if not name_norm:
                continue
            if not q_norm:
                matched_custom.append((1.0, item))
                continue

            score = 0.0
            if name_norm == q_norm:
                score = 2.0
            elif name_norm.startswith(q_norm):
                score = 1.5
            elif q_norm in name_norm:
                score = 1.2
            elif q_tokens:
                hits = sum(1 for tok in q_tokens if tok in name_norm)
                if hits:
                    score = 0.7 * (hits / len(q_tokens))

            if score > 0:
                matched_custom.append((score, item))

        matched_custom.sort(key=lambda pair: pair[0], reverse=True)
        results: list[dict] = []
        for _, item in matched_custom[:cap]:
            seen_names.add(normalize_food_key(item["food_name"]))
            results.append(item)

        if len(results) < cap:
            csv_matches = NutritionRetrievalService.search(query, limit=cap + len(seen_names))
            for csv_row in csv_matches:
                name_norm = normalize_food_key(csv_row["food_name"])
                if not name_norm or name_norm in seen_names:
                    continue
                seen_names.add(name_norm)
                results.append(
                    {
                        "id": f"csv:{name_norm}",
                        "food_name": csv_row["food_name"],
                        "calories_100g": round(float(csv_row.get("energy_100g") or 0), 1),
                        "protein_100g": round(float(csv_row.get("protein_100g") or 0), 1),
                        "carbs_100g": round(float(csv_row.get("carbs_100g") or 0), 1),
                        "fat_100g": round(float(csv_row.get("fat_100g") or 0), 1),
                        "fiber_100g": 0.0,
                        "sugar_100g": 0.0,
                        "serving_grams": 100,
                        "source": "dataset",
                        "validated_by": "Dataset Gizi Terkurasi",
                    }
                )
                if len(results) >= cap:
                    break

        return results

    @classmethod
    def list_requests_for_user(
        cls,
        user,
        status_filter: str | None = None,
        counts_only: bool = False,
    ) -> dict:
        if getattr(user, "role", "user") == "nutritionist":
            counts = {
                **ValidatedFoodModel.count_by_status(),
                "dataset": NutritionRetrievalService.dataset_count(),
            }
            if counts_only:
                return {"items": [], "counts": counts}

            rows = ValidatedFoodModel.list_all(status_filter=status_filter, limit=300)
            return {
                "items": [_format_request_row(r) for r in rows],
                "counts": counts,
            }

        own_rows = ValidatedFoodModel.list_by_requester(str(user.id), limit=100)
        return {"items": [_format_request_row(r) for r in own_rows]}

    @classmethod
    def create_patient_request(cls, user, data: dict) -> dict:
        food_name = re.sub(r"\s+", " ", str(data.get("food_name") or "")).strip()
        target_norm = normalize_food_key(food_name)
        if len(food_name) < 2 or len(food_name) > 120 or len(target_norm) < 2:
            raise ValueError("Nama makanan harus terdiri dari 2 sampai 120 karakter yang valid.")

        notes = str(data.get("request_notes") or "").strip()[:400]

        for approved in ValidatedFoodModel.list_approved():
            if normalize_food_key(approved.get("food_name", "")) == target_norm:
                raise ValueError(f"Makanan '{approved['food_name']}' sudah tersedia di katalog tervalidasi.")

        own_rows = ValidatedFoodModel.list_by_requester(str(user.id), limit=100)
        pending_count = 0
        for own in own_rows:
            if own.get("status") == "pending":
                pending_count += 1
                if normalize_food_key(own.get("food_name", "")) == target_norm:
                    raise ValueError("Permintaan validasi untuk makanan ini sudah diajukan dan sedang diproses Ahli Gizi.")

        if pending_count >= MAX_PENDING_REQUESTS_PER_USER:
            raise ValueError(
                f"Anda sudah memiliki {MAX_PENDING_REQUESTS_PER_USER} pengajuan yang masih menunggu validasi."
            )

        requester_name = (getattr(user, "full_name", "") or getattr(user, "username", "") or "Pasien").strip()
        created = ValidatedFoodModel.create(
            {
                "food_name": food_name,
                "status": "pending",
                "requested_by": str(user.id),
                "requester_name": requester_name,
                "request_notes": notes,
            }
        )
        return _format_request_row(created)

    @classmethod
    def _extract_nutrition_fields(cls, data: dict) -> dict:
        food_name = re.sub(r"\s+", " ", str(data.get("food_name") or "")).strip()
        if len(food_name) < 2 or len(food_name) > 120 or len(normalize_food_key(food_name)) < 2:
            raise ValueError("Nama makanan harus terdiri dari 2 sampai 120 karakter yang valid.")

        calories = _parse_bounded_float(data.get("calories_100g"), "Kalori per 100g", 0, 900)
        protein = _parse_bounded_float(data.get("protein_100g"), "Protein per 100g", 0, 100, 0.0)
        carbs = _parse_bounded_float(data.get("carbs_100g"), "Karbohidrat per 100g", 0, 100, 0.0)
        fat = _parse_bounded_float(data.get("fat_100g"), "Lemak per 100g", 0, 100, 0.0)
        fiber = _parse_bounded_float(data.get("fiber_100g"), "Serat per 100g", 0, 100, 0.0)
        sugar = _parse_bounded_float(data.get("sugar_100g"), "Gula per 100g", 0, 100, 0.0)
        serving = _parse_bounded_float(data.get("serving_grams"), "Porsi standar (gram)", 10, 2000, 100.0)

        if protein + carbs + fat > 105.0:
            raise ValueError("Total protein, karbohidrat, dan lemak tidak boleh melebihi 100 gram per 100g makanan.")
        if sugar > carbs + 1.0:
            raise ValueError("Kandungan gula per 100g tidak boleh melebihi total karbohidrat per 100g.")

        return {
            "food_name": food_name,
            "calories_100g": calories,
            "protein_100g": protein,
            "carbs_100g": carbs,
            "fat_100g": fat,
            "fiber_100g": fiber,
            "sugar_100g": sugar,
            "serving_grams": serving,
        }

    @classmethod
    def create_nutritionist_entry(cls, user, data: dict) -> dict:
        if getattr(user, "role", "user") != "nutritionist":
            raise PermissionError("Hanya Ahli Gizi yang dapat menambahkan katalog tervalidasi.")

        fields = cls._extract_nutrition_fields(data)
        target_norm = normalize_food_key(fields["food_name"])
        for approved in ValidatedFoodModel.list_approved():
            if normalize_food_key(approved.get("food_name", "")) == target_norm:
                raise ValueError(f"Makanan '{approved['food_name']}' sudah ada di katalog tervalidasi.")

        validator = (getattr(user, "full_name", "") or getattr(user, "username", "") or "Ahli Gizi").strip()
        created = ValidatedFoodModel.create(
            {
                **fields,
                "status": "approved",
                "validated_by": validator,
                "request_notes": str(data.get("request_notes") or "").strip()[:400],
            }
        )
        return _format_request_row(created)

    @classmethod
    def review_or_update_entry(cls, user, item_id: str, data: dict) -> dict:
        if getattr(user, "role", "user") != "nutritionist":
            raise PermissionError("Hanya Ahli Gizi yang dapat memvalidasi atau mengubah katalog makanan.")

        existing = ValidatedFoodModel.find_by_id(item_id)
        if not existing:
            raise LookupError("Data makanan tidak ditemukan.")

        action_status = str(data.get("status") or "approved").strip().lower()
        if action_status not in ("approved", "rejected"):
            raise ValueError("Status validasi harus 'approved' atau 'rejected'.")

        validator = (getattr(user, "full_name", "") or getattr(user, "username", "") or "Ahli Gizi").strip()

        if action_status == "rejected":
            reason = str(data.get("rejection_reason") or "").strip()[:300]
            updated = ValidatedFoodModel.update(
                item_id,
                {
                    "status": "rejected",
                    "validated_by": validator,
                    "rejection_reason": reason or "Nama makanan kurang spesifik atau bukan makanan.",
                },
            )
            return _format_request_row(updated or existing)

        merged_input = {**existing, **data}
        fields = cls._extract_nutrition_fields(merged_input)
        target_norm = normalize_food_key(fields["food_name"])
        for approved in ValidatedFoodModel.list_approved():
            if str(approved.get("id")) != str(item_id) and normalize_food_key(approved.get("food_name", "")) == target_norm:
                raise ValueError(f"Makanan '{approved['food_name']}' sudah ada di katalog tervalidasi.")

        updated = ValidatedFoodModel.update(
            item_id,
            {
                **fields,
                "status": "approved",
                "validated_by": validator,
                "rejection_reason": "",
            },
        )
        return _format_request_row(updated or {**existing, **fields, "status": "approved", "validated_by": validator})

    @classmethod
    def delete_entry(cls, user, item_id: str) -> bool:
        existing = ValidatedFoodModel.find_by_id(item_id)
        if not existing:
            raise LookupError("Data makanan tidak ditemukan.")

        if getattr(user, "role", "user") == "nutritionist":
            return ValidatedFoodModel.delete(item_id)

        if str(existing.get("requested_by") or "") != str(user.id):
            raise PermissionError("Anda tidak memiliki akses ke pengajuan makanan ini.")
        if existing.get("status") == "approved":
            raise ValueError("Makanan yang sudah tervalidasi di katalog umum tidak dapat dihapus oleh pasien.")
        return ValidatedFoodModel.delete(item_id)
