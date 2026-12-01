BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE public.iv_access_pin_settings (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    enabled boolean NOT NULL DEFAULT false,
    pin_hash text CHECK (pin_hash ~ '^[0-9a-f]{64}$'),
    pin_salt text CHECK (pin_salt ~ '^[0-9a-f]{32}$'),
    version uuid NOT NULL DEFAULT gen_random_uuid(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    CHECK (NOT enabled OR (pin_hash IS NOT NULL AND pin_salt IS NOT NULL))
);
INSERT INTO public.iv_access_pin_settings(id) VALUES (true);
CREATE TABLE public.iv_pin_attempts (
    bucket text PRIMARY KEY,
    window_start timestamptz NOT NULL,
    attempts integer NOT NULL CHECK (attempts > 0)
);
CREATE INDEX iv_pin_attempts_window_idx ON public.iv_pin_attempts(window_start);
CREATE TABLE public.iv_pin_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    changed_at timestamptz NOT NULL DEFAULT now(),
    changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    action text NOT NULL CHECK (action IN ('set', 'disable'))
);
ALTER TABLE public.iv_access_pin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iv_pin_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iv_pin_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.iv_access_pin_settings, public.iv_pin_attempts, public.iv_pin_audit FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.iv_pin_audit_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.iv_access_pin_settings, public.iv_pin_attempts, public.iv_pin_audit TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.iv_pin_audit_id_seq TO service_role;
CREATE POLICY service_only ON public.iv_access_pin_settings FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY service_only ON public.iv_pin_attempts FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY service_only ON public.iv_pin_audit FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE FUNCTION public.iv_pin_update(p_enabled boolean, p_hash text, p_salt text, p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
    IF p_actor IS NULL OR p_enabled IS NULL THEN RAISE EXCEPTION 'Verified editor required'; END IF;
    UPDATE public.iv_access_pin_settings SET enabled=p_enabled,
        pin_hash=CASE WHEN p_enabled THEN p_hash ELSE NULL END,
        pin_salt=CASE WHEN p_enabled THEN p_salt ELSE NULL END,
        version=gen_random_uuid(), updated_at=clock_timestamp(), updated_by=p_actor WHERE id=true;
    INSERT INTO public.iv_pin_audit(changed_by,action) VALUES (p_actor, CASE WHEN p_enabled THEN 'set' ELSE 'disable' END);
    RETURN jsonb_build_object('enabled',p_enabled);
END; $$;
REVOKE ALL ON FUNCTION public.iv_pin_update(boolean,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.iv_pin_update(boolean,text,text,uuid) TO service_role;

CREATE FUNCTION public.iv_pin_attempt(p_client_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE t timestamptz := clock_timestamp(); n integer; started timestamptz;
BEGIN
    IF p_client_key IS NULL OR p_client_key !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid bucket'; END IF;
    DELETE FROM public.iv_pin_attempts WHERE window_start < t - interval '1 day';
    -- Lock the global bucket first to make concurrent limits atomic and bound total work.
    INSERT INTO public.iv_pin_attempts VALUES ('global',t,1)
    ON CONFLICT(bucket) DO UPDATE SET
        attempts=CASE WHEN public.iv_pin_attempts.window_start <= t-interval '1 minute' THEN 1 ELSE public.iv_pin_attempts.attempts+1 END,
        window_start=CASE WHEN public.iv_pin_attempts.window_start <= t-interval '1 minute' THEN t ELSE public.iv_pin_attempts.window_start END
    RETURNING attempts,window_start INTO n,started;
    IF n>30 THEN RETURN jsonb_build_object('allowed',false,'retry_after',greatest(1,ceil(extract(epoch FROM started+interval '1 minute'-t)))); END IF;
    INSERT INTO public.iv_pin_attempts VALUES (p_client_key,t,1)
    ON CONFLICT(bucket) DO UPDATE SET
        attempts=CASE WHEN public.iv_pin_attempts.window_start <= t-interval '1 minute' THEN 1 ELSE public.iv_pin_attempts.attempts+1 END,
        window_start=CASE WHEN public.iv_pin_attempts.window_start <= t-interval '1 minute' THEN t ELSE public.iv_pin_attempts.window_start END
    RETURNING attempts,window_start INTO n,started;
    RETURN jsonb_build_object('allowed',n<=5,'retry_after',CASE WHEN n<=5 THEN 0 ELSE greatest(1,ceil(extract(epoch FROM started+interval '1 minute'-t))) END);
END; $$;
REVOKE ALL ON FUNCTION public.iv_pin_attempt(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.iv_pin_attempt(text) TO service_role;
COMMIT;
