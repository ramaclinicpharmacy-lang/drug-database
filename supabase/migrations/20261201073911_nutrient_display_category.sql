BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.nutrient_ranking
    ADD COLUMN category_key text
    CONSTRAINT nutrient_ranking_category_key_valid
    CHECK (category_key IN ('macros', 'vitamins', 'minerals', 'specials'));
COMMENT ON COLUMN public.nutrient_ranking.category_key IS
    'Shared comparison display group; NULL retains the source group. Does not modify label values or units.';
COMMIT;
