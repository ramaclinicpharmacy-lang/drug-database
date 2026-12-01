BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.iv_access_pin_settings
    ADD COLUMN hint text NOT NULL DEFAULT 'เบอร์โทรศัพย์ติดต่อเภสัชกรคลินิก'
    CHECK (char_length(hint) <= 200);
ALTER TABLE public.iv_pin_audit DROP CONSTRAINT iv_pin_audit_action_check;
ALTER TABLE public.iv_pin_audit ADD CONSTRAINT iv_pin_audit_action_check CHECK (action IN ('set', 'disable', 'hint'));
CREATE FUNCTION public.iv_pin_hint_update(p_hint text, p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE saved_hint text;
BEGIN
    IF p_actor IS NULL THEN RAISE EXCEPTION 'Verified editor required'; END IF;
    IF p_hint IS NULL OR char_length(p_hint) > 200 THEN RAISE EXCEPTION 'Invalid hint'; END IF;
    UPDATE public.iv_access_pin_settings SET hint=btrim(p_hint), updated_at=clock_timestamp(), updated_by=p_actor
        WHERE id=true RETURNING hint INTO saved_hint;
    IF NOT FOUND THEN RAISE EXCEPTION 'PIN settings missing'; END IF;
    INSERT INTO public.iv_pin_audit(changed_by,action) VALUES (p_actor,'hint');
    RETURN jsonb_build_object('hint',saved_hint);
END; $$;
REVOKE ALL ON FUNCTION public.iv_pin_hint_update(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.iv_pin_hint_update(text,uuid) TO service_role;
COMMIT;
