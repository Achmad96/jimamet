-- ═══════════════════════════════════════════════════════════════════════════
-- MIGRATION: Consultation status ('active') + handled_by column
-- Safe to run on existing Supabase database (does NOT drop tables/data).
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Ensure handled_by column exists
ALTER TABLE public.consultations
    ADD COLUMN IF NOT EXISTS handled_by TEXT DEFAULT '';

-- 2. Update status CHECK constraint to include 'active' (Sedang Ditangani)
ALTER TABLE public.consultations
    DROP CONSTRAINT IF EXISTS consultations_status_check;

ALTER TABLE public.consultations
    ADD CONSTRAINT consultations_status_check
    CHECK (status IN ('pending', 'active', 'completed', 'cancelled'));

-- 3. Backfill legacy rows where handled_by was already set while status remained 'pending'
UPDATE public.consultations
SET status = 'active'
WHERE status = 'pending'
  AND COALESCE(TRIM(handled_by), '') <> '';
