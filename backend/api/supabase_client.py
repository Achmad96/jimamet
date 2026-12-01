import logging
import threading
import requests
from django.conf import settings

logger = logging.getLogger(__name__)


class SupabaseClient:
    """REST client for Supabase with thread-local connection pooling."""

    def __init__(self):
        self.base_url = settings.SUPABASE_URL.rstrip("/")
        self.rest_url = settings.SUPABASE_REST_URL.rstrip("/")
        self.api_key = settings.SUPABASE_KEY
        self._local = threading.local()

    @property
    def _session(self) -> requests.Session:
        session = getattr(self._local, "session", None)
        if session is None:
            session = requests.Session()
            session.headers.update(
                {
                    "apikey": self.api_key,
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                    "Prefer": "return=representation",
                }
            )
            self._local.session = session
        return session

    def _url(self, table: str) -> str:
        return f"{self.rest_url}/{table}"

    def _handle_response(self, resp, operation: str, table: str):
        """Handle Supabase response, raising descriptive errors."""
        if not resp.ok:
            try:
                body = resp.json()
                msg = body.get("message", body.get("error", resp.text))
            except Exception:
                msg = resp.text
            logger.error(
                "Supabase %s on '%s' failed (%d): %s",
                operation,
                table,
                resp.status_code,
                msg,
            )
            raise RuntimeError(f"Supabase {operation} on '{table}' failed ({resp.status_code}): {msg}")
        return resp

    def select(self, table: str, params: dict = None) -> list:
        """SELECT rows from a table."""
        resp = self._session.get(
            self._url(table),
            params=params or {},
            timeout=10,
        )
        self._handle_response(resp, "SELECT", table)
        return resp.json()

    def count(self, table: str, params: dict = None) -> int:
        """Return exact PostgREST row count via HEAD + Prefer: count=exact (0 rows transferred)."""
        resp = self._session.head(
            self._url(table),
            params=params or {},
            headers={"Prefer": "count=exact"},
            timeout=10,
        )
        self._handle_response(resp, "COUNT", table)
        content_range = resp.headers.get("Content-Range", "")
        if "/" in content_range:
            total = content_range.rsplit("/", 1)[-1].strip()
            if total.isdigit():
                return int(total)
        return 0

    def insert(self, table: str, data: dict) -> dict:
        """INSERT a single row."""
        resp = self._session.post(
            self._url(table),
            json=data,
            timeout=10,
        )
        self._handle_response(resp, "INSERT", table)
        result = resp.json()
        return result[0] if isinstance(result, list) and result else result

    def insert_many(self, table: str, rows: list[dict]) -> list:
        """INSERT multiple rows in a single PostgREST request."""
        if not rows:
            return []
        resp = self._session.post(
            self._url(table),
            json=rows,
            timeout=10,
        )
        self._handle_response(resp, "INSERT", table)
        result = resp.json()
        return result if isinstance(result, list) else [result]

    def update(self, table: str, match: dict, data: dict) -> dict:
        """UPDATE rows matching filters."""
        params = {k: f"eq.{v}" for k, v in match.items()}
        resp = self._session.patch(
            self._url(table),
            params=params,
            json=data,
            timeout=10,
        )
        self._handle_response(resp, "UPDATE", table)
        result = resp.json()
        if isinstance(result, list):
            if not result:
                logger.warning(
                    "Supabase UPDATE on '%s' matched 0 rows (match=%s)",
                    table,
                    match,
                )
                return {}
            return result[0]
        return result

    def delete(self, table: str, match: dict) -> bool:
        """DELETE rows matching filters."""
        params = {k: f"eq.{v}" for k, v in match.items()}
        resp = self._session.delete(
            self._url(table),
            params=params,
            timeout=10,
        )
        self._handle_response(resp, "DELETE", table)
        return True

    def upload_storage(
        self,
        bucket: str,
        object_path: str,
        data: bytes,
        content_type: str = "image/jpeg",
    ) -> str | None:
        """Upload binary object to Supabase Storage and return its public URL, or None."""
        if not self.base_url or not self.api_key:
            return None
        upload_url = f"{self.base_url}/storage/v1/object/{bucket}/{object_path.lstrip('/')}"
        try:
            resp = self._session.post(
                upload_url,
                data=data,
                headers={
                    "Content-Type": content_type,
                    "x-upsert": "true",
                },
                timeout=10,
            )
            if resp.ok:
                return f"{self.base_url}/storage/v1/object/public/{bucket}/{object_path.lstrip('/')}"
            logger.warning("Supabase Storage upload to '%s/%s' failed (%d): %s", bucket, object_path, resp.status_code, resp.text[:200])
        except Exception as e:
            logger.warning("Supabase Storage upload error: %s", e)
        return None

    def delete_storage(self, bucket: str, object_path: str) -> bool:
        """Delete a binary object from Supabase Storage; logs and returns False on failure."""
        if not self.base_url or not self.api_key or not object_path:
            return False
        delete_url = f"{self.base_url}/storage/v1/object/{bucket}/{object_path.lstrip('/')}"
        try:
            resp = self._session.delete(delete_url, timeout=10)
            if resp.ok or resp.status_code == 404:
                return True
            logger.warning(
                "Supabase Storage delete '%s/%s' failed (%d): %s",
                bucket,
                object_path,
                resp.status_code,
                resp.text[:200],
            )
        except Exception as e:
            logger.warning("Supabase Storage delete error: %s", e)
        return False


# Singleton instance
supabase = SupabaseClient()
