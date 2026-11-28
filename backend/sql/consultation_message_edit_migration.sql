-- ═══════════════════════════════════════════════════════════════════════════
-- MIGRATION: Add edited_at column on consultation_messages for 15-minute edits
-- Safe to run on existing Supabase database (does NOT drop tables/data).
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE public.consultation_messages
    ADD COLUMN IF NOT EXISTS edited_at TIMESTAMP WITH TIME ZONE;
