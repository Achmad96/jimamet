-- ===========================================================================
-- LOCAL DEVELOPMENT SEED ONLY - DO NOT RUN IN PRODUCTION
-- Creates a sample nutritionist account for local testing.
-- Generate real production hashes with:
--   python -c "from django.contrib.auth.hashers import make_password; print(make_password('...'))"
-- ===========================================================================

INSERT INTO public.nutritionists (full_name, username, password, email, specialization, license_number)
VALUES (
    'Dr. Sarah Amelia, S.Gz',
    'drsarah',
    'pbkdf2_sha256$1200000$zaJwxP9K0f2q2n2UKeiSsU$ZpKu+UgNF89wGlW4LVrAmtRRWuaLSyEAXTaOgHQKN0Y=',
    'sarah.amelia@jimamet.id',
    'Clinical Nutrition & Dietetics',
    'STR-GZ-2024-001'
) ON CONFLICT (username) DO NOTHING;
