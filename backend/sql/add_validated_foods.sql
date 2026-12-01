-- Incremental migration: Nutritionist-validated food catalog & patient food requests
-- Run in Supabase Dashboard -> SQL Editor

CREATE TABLE IF NOT EXISTS public.validated_foods (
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

ALTER TABLE public.validated_foods ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_validated_foods_status_updated
    ON public.validated_foods (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_validated_foods_requested_by
    ON public.validated_foods (requested_by, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_validated_foods_approved_unique
    ON public.validated_foods ((trim(regexp_replace(lower(food_name), '[^a-z0-9]+', ' ', 'g'))))
    WHERE status = 'approved';

CREATE UNIQUE INDEX IF NOT EXISTS idx_validated_foods_pending_user_unique
    ON public.validated_foods (requested_by, (trim(regexp_replace(lower(food_name), '[^a-z0-9]+', ' ', 'g'))))
    WHERE status = 'pending' AND requested_by IS NOT NULL;
