"""
Django management command to initialize `pgvector` schema and synchronize RAG embeddings:
    python manage.py sync_rag --apply-schema
"""

import os
from urllib.parse import urlparse
from django.core.management.base import BaseCommand, CommandError

from api.services.rag_service import RAGService


class Command(BaseCommand):
    help = "Apply optional pgvector SQL migration and synchronize Gemini RAG embeddings to Supabase & local cache."

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply-schema",
            action="store_true",
            help="Apply sql/rag_pgvector_migration.sql directly to PostgreSQL via DATABASE_URL before syncing.",
        )
        parser.add_argument(
            "--force-reembed",
            action="store_true",
            help="Recompute all Gemini embeddings even if local cache matches.",
        )
        parser.add_argument(
            "--limit",
            type=int,
            default=None,
            help="Optional cap on newly embedded documents in this run (e.g. 90 for instant Free-Tier batch).",
        )

    def _apply_pgvector_migration(self):
        import psycopg2

        db_url = (os.getenv("DATABASE_URL") or "").strip().strip('"').strip("'")
        password = os.getenv("DATABASE_PASSWORD") or ""
        if not db_url:
            raise CommandError("DATABASE_URL is not configured in .env; cannot run --apply-schema.")

        parsed = urlparse(db_url)
        sql_path = os.path.join(RAGService.BASE_DIR, "sql", "rag_pgvector_migration.sql")
        if not os.path.exists(sql_path):
            raise CommandError(f"Migration file not found: {sql_path}")

        with open(sql_path, "r", encoding="utf-8") as f:
            sql = f.read()

        conn = psycopg2.connect(
            host=parsed.hostname,
            port=parsed.port or 5432,
            dbname=(parsed.path or "/postgres").lstrip("/"),
            user=parsed.username or "postgres",
            password=password or parsed.password,
            connect_timeout=15,
        )
        try:
            conn.autocommit = True
            with conn.cursor() as cur:
                cur.execute(sql)
            self.stdout.write(self.style.SUCCESS("Applied sql/rag_pgvector_migration.sql successfully."))
        finally:
            conn.close()

    def handle(self, *args, **options):
        if options["apply_schema"]:
            try:
                self._apply_pgvector_migration()
            except Exception as exc:
                self.stdout.write(
                    self.style.WARNING(
                        f"Direct PostgreSQL schema migration skipped ({exc}). "
                        "Run backend/sql/rag_pgvector_migration.sql in Supabase Dashboard -> SQL Editor "
                        "to enable remote pgvector; proceeding with local 768-dim dense index + REST sync."
                    )
                )

        self.stdout.write("Synchronizing RAG embeddings (768-dim gemini-embedding-001)...")
        summary = RAGService.sync_to_pgvector(
            force_reembed=options["force_reembed"],
            max_new_embeddings=options["limit"],
        )
        self.stdout.write(
            self.style.SUCCESS(
                f"RAG Sync Complete: total={summary['total_documents']}, "
                f"newly_embedded={summary['newly_embedded_count']}, "
                f"upserted_pgvector={summary['upserted_count']}, "
                f"pgvector_synced={summary['pgvector_synced']}"
            )
        )
        if summary.get("pgvector_error"):
            self.stdout.write(
                self.style.WARNING(f"Note: pgvector upsert reported: {summary['pgvector_error']}")
            )
