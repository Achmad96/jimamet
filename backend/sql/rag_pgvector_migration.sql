-- ═══════════════════════════════════════════════════════════════════════════
-- RAG PGVECTOR MIGRATION: Semantic Vector Store + Hybrid Retrieval Support
-- Run in Supabase SQL Editor or via: python manage.py sync_rag --apply-schema
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Unified RAG Document Store (Indonesian Food Nutrition + Clinical Guidelines)
CREATE TABLE IF NOT EXISTS public.rag_documents (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doc_key     TEXT UNIQUE NOT NULL,
    doc_type    TEXT NOT NULL CHECK (doc_type IN ('food_nutrition', 'clinical_guideline')),
    title       TEXT NOT NULL,
    content     TEXT NOT NULL,
    metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
    embedding   vector(768),
    updated_at  TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. Indexes for fast cosine vector search & metadata filtering
CREATE INDEX IF NOT EXISTS rag_documents_doc_type_idx
    ON public.rag_documents (doc_type);

CREATE INDEX IF NOT EXISTS rag_documents_embedding_hnsw_idx
    ON public.rag_documents
    USING hnsw (embedding vector_cosine_ops);

-- 4. Row Level Security (consistent with full_schema.sql service role access)
ALTER TABLE public.rag_documents ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'rag_documents'
          AND policyname = 'Enable all for API'
    ) THEN
        CREATE POLICY "Enable all for API" ON public.rag_documents FOR ALL USING (true);
    END IF;
END
$$;

-- 5. Cosine Similarity Search RPC for Supabase REST / PostgREST
CREATE OR REPLACE FUNCTION public.match_rag_documents(
    query_embedding vector(768),
    match_threshold float DEFAULT 0.30,
    match_count int DEFAULT 6,
    filter_doc_type text DEFAULT NULL
)
RETURNS TABLE (
    id uuid,
    doc_key text,
    doc_type text,
    title text,
    content text,
    metadata jsonb,
    similarity float
)
LANGUAGE sql STABLE
AS $$
    SELECT
        rd.id,
        rd.doc_key,
        rd.doc_type,
        rd.title,
        rd.content,
        rd.metadata,
        1 - (rd.embedding <=> query_embedding) AS similarity
    FROM public.rag_documents rd
    WHERE rd.embedding IS NOT NULL
      AND (filter_doc_type IS NULL OR rd.doc_type = filter_doc_type)
      AND (1 - (rd.embedding <=> query_embedding)) >= match_threshold
    ORDER BY rd.embedding <=> query_embedding ASC
    LIMIT match_count;
$$;

-- 6. Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
