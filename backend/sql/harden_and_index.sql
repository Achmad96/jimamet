-- ═══════════════════════════════════════════════════════════════════════════
-- Non-destructive hardening & indexing migration for live Supabase databases.
-- Run safely in Supabase Dashboard -> SQL Editor without dropping tables.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Remove overly permissive public RLS policies (service_role bypasses RLS automatically)
DROP POLICY IF EXISTS "Enable all for API" ON public.users;
DROP POLICY IF EXISTS "Enable all for API" ON public.daily_summary;
DROP POLICY IF EXISTS "Enable all for API" ON public.images;
DROP POLICY IF EXISTS "Enable all for API" ON public.food_records;
DROP POLICY IF EXISTS "Enable all for API" ON public.recommendations;
DROP POLICY IF EXISTS "Enable all for API" ON public.nutritionists;
DROP POLICY IF EXISTS "Enable all for API" ON public.consultations;
DROP POLICY IF EXISTS "Enable all for API" ON public.consultation_messages;
DROP POLICY IF EXISTS "Enable all for API" ON public.coach_sessions;
DROP POLICY IF EXISTS "Enable all for API" ON public.coach_messages;

-- 2. Add fiber column to food_records and handled_by_id UUID ownership to consultations
ALTER TABLE public.food_records ADD COLUMN IF NOT EXISTS fiber DECIMAL DEFAULT 0;
ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS handled_by_id UUID REFERENCES public.nutritionists(id) ON DELETE SET NULL;

-- 3. Add secondary indexes for paginated & sorted queries
CREATE INDEX IF NOT EXISTS idx_users_token ON public.users (token) WHERE token IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_images_user_uploaded ON public.images (user_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_food_records_user_recorded ON public.food_records (user_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultations_user_created ON public.consultations (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultations_status_created ON public.consultations (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultation_messages_cid_sent ON public.consultation_messages (consultation_id, sent_at ASC);
CREATE INDEX IF NOT EXISTS idx_coach_sessions_user_updated ON public.coach_sessions (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_coach_messages_sid_sent ON public.coach_messages (session_id, sent_at ASC);
