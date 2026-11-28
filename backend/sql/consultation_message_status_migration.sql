-- ═══════════════════════════════════════════════════════════════════════════
-- MIGRATION: WhatsApp-style status & read_at on consultation_messages
-- Safe to run on existing Supabase database (does NOT drop tables/data).
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE public.consultation_messages
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'sent';

ALTER TABLE public.consultation_messages
    ADD COLUMN IF NOT EXISTS read_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE public.consultation_messages
    DROP CONSTRAINT IF EXISTS consultation_messages_status_check;

ALTER TABLE public.consultation_messages
    ADD CONSTRAINT consultation_messages_status_check
    CHECK (status IN ('pending', 'sent', 'delivered', 'read'));
