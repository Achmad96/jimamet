-- ═══════════════════════════════════════════════════════════════════════════
-- SCHEMA V2.2: Full English naming + UUID user IDs + Storage bucket
-- Run in Supabase Dashboard -> SQL Editor (for a NEW or full-reset project)
-- WARNING: This drops ALL existing tables and recreates them.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Drop all old tables (CASCADE removes FK dependencies)
DROP TABLE IF EXISTS public.coach_messages CASCADE;
DROP TABLE IF EXISTS public.coach_sessions CASCADE;
DROP TABLE IF EXISTS public.validated_foods CASCADE;
DROP TABLE IF EXISTS public.coachbot_history CASCADE;
DROP TABLE IF EXISTS public.consultation_messages CASCADE;
DROP TABLE IF EXISTS public.chat_konsultasi CASCADE;
DROP TABLE IF EXISTS public.consultations CASCADE;
DROP TABLE IF EXISTS public.konsultasi CASCADE;
DROP TABLE IF EXISTS public.recommendations CASCADE;
DROP TABLE IF EXISTS public.recommendation CASCADE;
DROP TABLE IF EXISTS public.food_records CASCADE;
DROP TABLE IF EXISTS public.food_analysis CASCADE;
DROP TABLE IF EXISTS public.images CASCADE;
DROP TABLE IF EXISTS public.image CASCADE;
DROP TABLE IF EXISTS public.daily_summary CASCADE;
DROP TABLE IF EXISTS public.history CASCADE;
DROP TABLE IF EXISTS public.nutritionists CASCADE;
DROP TABLE IF EXISTS public.ahli_gizi CASCADE;
DROP TABLE IF EXISTS public.users CASCADE;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. Users (UUID primary key)
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE public.users (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username             TEXT UNIQUE NOT NULL,
    full_name            TEXT NOT NULL DEFAULT '',
    age                  INTEGER DEFAULT NULL,
    height               DECIMAL DEFAULT NULL,
    weight               DECIMAL DEFAULT NULL,
    gender               TEXT DEFAULT 'male',
    activity_level       TEXT DEFAULT 'moderate',
    goal                 TEXT DEFAULT 'maintain',
    email                TEXT UNIQUE NOT NULL,
    password             TEXT NOT NULL,
    daily_calorie_target DECIMAL DEFAULT 2000
);

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. Images
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE public.images (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    file_path   TEXT NOT NULL,
    uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. Food Records
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE public.food_records (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    image_id    UUID REFERENCES public.images(id) ON DELETE SET NULL,
    food_name   TEXT NOT NULL,
    calories    DECIMAL DEFAULT 0,
    protein     DECIMAL DEFAULT 0,
    fat         DECIMAL DEFAULT 0,
    carbs       DECIMAL DEFAULT 0,
    fiber       DECIMAL DEFAULT 0,
    sugar       DECIMAL DEFAULT 0,
    recorded_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. Nutritionists
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE public.nutritionists (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name      TEXT NOT NULL,
    username       TEXT NOT NULL UNIQUE,
    password       TEXT NOT NULL,
    email          TEXT NOT NULL UNIQUE,
    specialization TEXT DEFAULT 'Clinical Nutrition',
    license_number TEXT DEFAULT '',
    created_at     TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. Consultations (NutriCoach -> Nutritionist referral)
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE public.consultations (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    coach_message      TEXT NOT NULL,
    status             TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'completed', 'cancelled')),
    nutritionist_notes TEXT DEFAULT '',
    handled_by         TEXT DEFAULT '',
    handled_by_id      UUID REFERENCES public.nutritionists(id) ON DELETE SET NULL,
    created_at         TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. Consultation Messages (User <-> Nutritionist chat)
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE public.consultation_messages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    consultation_id UUID NOT NULL REFERENCES public.consultations(id) ON DELETE CASCADE,
    sender          TEXT NOT NULL CHECK (sender IN ('user', 'nutritionist')),
    message         TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('pending', 'sent', 'delivered', 'read')),
    read_at         TIMESTAMP WITH TIME ZONE,
    edited_at       TIMESTAMP WITH TIME ZONE,
    sent_at         TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. Coach Sessions (NutriCoach AI conversation sessions)
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE public.coach_sessions (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    title      TEXT NOT NULL DEFAULT 'New Consultation',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. Coach Messages (individual messages within a coach session)
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE public.coach_messages (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id         UUID NOT NULL REFERENCES public.coach_sessions(id) ON DELETE CASCADE,
    sender             TEXT NOT NULL CHECK (sender IN ('user', 'ai')),
    message            TEXT NOT NULL,
    needs_consultation BOOLEAN DEFAULT FALSE,
    sent_at            TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ═══════════════════════════════════════════════════════════════════════════
-- 10. Validated Foods (Nutritionist-validated catalog & patient requests)
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE public.validated_foods (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    food_name        TEXT NOT NULL,
    calories_100g    DECIMAL NOT NULL DEFAULT 0,
    protein_100g     DECIMAL NOT NULL DEFAULT 0,
    carbs_100g       DECIMAL NOT NULL DEFAULT 0,
    fat_100g         DECIMAL NOT NULL DEFAULT 0,
    fiber_100g       DECIMAL NOT NULL DEFAULT 0,
    sugar_100g       DECIMAL NOT NULL DEFAULT 0,
    serving_grams    DECIMAL NOT NULL DEFAULT 100,
    status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    requested_by     UUID REFERENCES public.users(id) ON DELETE SET NULL,
    requester_name   TEXT NOT NULL DEFAULT '',
    request_notes    TEXT NOT NULL DEFAULT '',
    validated_by     TEXT NOT NULL DEFAULT '',
    rejection_reason TEXT NOT NULL DEFAULT '',
    created_at       TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at       TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ═══════════════════════════════════════════════════════════════════════════
-- 11. Enable Row Level Security for all tables
-- ═══════════════════════════════════════════════════════════════════════════
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nutritionists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultation_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coach_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coach_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.validated_foods ENABLE ROW LEVEL SECURITY;

-- Policies: intentionally NONE for anon/authenticated roles.
-- Backend uses the Supabase service_role key, which bypasses RLS automatically.
-- Leaving RLS enabled with no public policies blocks direct client/anon access.

-- ═══════════════════════════════════════════════════════════════════════════
-- 12. Secondary Indexes for production scale
-- ═══════════════════════════════════════════════════════════════════════════
CREATE INDEX idx_images_user_uploaded ON public.images (user_id, uploaded_at DESC);
CREATE INDEX idx_food_records_user_recorded ON public.food_records (user_id, recorded_at DESC);
CREATE INDEX idx_consultations_user_created ON public.consultations (user_id, created_at DESC);
CREATE INDEX idx_consultations_status_created ON public.consultations (status, created_at DESC);
CREATE INDEX idx_consultation_messages_cid_sent ON public.consultation_messages (consultation_id, sent_at ASC);
CREATE INDEX idx_coach_sessions_user_updated ON public.coach_sessions (user_id, updated_at DESC);
CREATE INDEX idx_coach_messages_sid_sent ON public.coach_messages (session_id, sent_at ASC);
CREATE INDEX idx_validated_foods_status_updated ON public.validated_foods (status, updated_at DESC);
CREATE INDEX idx_validated_foods_status_created ON public.validated_foods (status, created_at DESC);
CREATE INDEX idx_validated_foods_requested_by ON public.validated_foods (requested_by, created_at DESC);
CREATE UNIQUE INDEX idx_validated_foods_approved_unique
    ON public.validated_foods ((trim(regexp_replace(lower(food_name), '[^a-z0-9]+', ' ', 'g'))))
    WHERE status = 'approved';
CREATE UNIQUE INDEX idx_validated_foods_pending_user_unique
    ON public.validated_foods (requested_by, (trim(regexp_replace(lower(food_name), '[^a-z0-9]+', ' ', 'g'))))
    WHERE status = 'pending' AND requested_by IS NOT NULL;

-- ═══════════════════════════════════════════════════════════════════════════
-- 13. Supabase Storage bucket for food photos (public read, service_role write)
-- ═══════════════════════════════════════════════════════════════════════════
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'food-images',
    'food-images',
    true,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ═══════════════════════════════════════════════════════════════════════════
-- 14. RAG Vector Store (optional pgvector 768-dim embeddings)
-- ═══════════════════════════════════════════════════════════════════════════
CREATE EXTENSION IF NOT EXISTS vector;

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

CREATE INDEX IF NOT EXISTS rag_documents_doc_type_idx ON public.rag_documents (doc_type);
CREATE INDEX IF NOT EXISTS rag_documents_embedding_hnsw_idx ON public.rag_documents USING hnsw (embedding vector_cosine_ops);

ALTER TABLE public.rag_documents ENABLE ROW LEVEL SECURITY;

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

-- Refresh PostgREST schema cache immediately so new tables are visible right away
NOTIFY pgrst, 'reload schema';

-- ═══════════════════════════════════════════════════════════════════════════
-- 15. Nutritionist accounts
-- Production: create real nutritionist accounts with unique PBKDF2 hashes:
--   python -c "from django.contrib.auth.hashers import make_password; print(make_password('PasswordKuat!'))"
-- Local development only: run backend/sql/seed_dev.sql separately.
-- ═══════════════════════════════════════════════════════════════════════════
