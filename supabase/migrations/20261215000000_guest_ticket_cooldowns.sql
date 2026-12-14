BEGIN;

CREATE TABLE IF NOT EXISTS public.guest_ticket_cooldowns (
    fingerprint text PRIMARY KEY
        CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
    last_created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    CHECK (expires_at > last_created_at)
);

CREATE INDEX IF NOT EXISTS guest_ticket_cooldowns_expires_at_idx
    ON public.guest_ticket_cooldowns (expires_at);

ALTER TABLE public.guest_ticket_cooldowns ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.guest_ticket_cooldowns FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.guest_ticket_cooldowns TO service_role;

CREATE OR REPLACE FUNCTION public.claim_guest_ticket_cooldown(p_fingerprint text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_now timestamptz := pg_catalog.clock_timestamp();
    v_created_expires_at timestamptz;
    v_existing_expires_at timestamptz;
    v_retry_after_seconds integer;
BEGIN
    IF p_fingerprint IS NULL OR p_fingerprint !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION USING
            ERRCODE = '22023',
            MESSAGE = 'Fingerprint tiket tidak valid.';
    END IF;

    DELETE FROM public.guest_ticket_cooldowns
    WHERE expires_at <= v_now;

    INSERT INTO public.guest_ticket_cooldowns (fingerprint, last_created_at, expires_at)
    VALUES (p_fingerprint, v_now, v_now + interval '10 minutes')
    ON CONFLICT (fingerprint) DO UPDATE
    SET last_created_at = EXCLUDED.last_created_at,
        expires_at = EXCLUDED.expires_at
    WHERE public.guest_ticket_cooldowns.expires_at <= v_now
    RETURNING expires_at INTO v_created_expires_at;

    IF v_created_expires_at IS NOT NULL THEN
        RETURN pg_catalog.jsonb_build_object(
            'allowed', true,
            'retry_after_seconds', 0
        );
    END IF;

    SELECT cooldown.expires_at
    INTO v_existing_expires_at
    FROM public.guest_ticket_cooldowns AS cooldown
    WHERE cooldown.fingerprint = p_fingerprint;

    v_retry_after_seconds := GREATEST(
        1,
        pg_catalog.ceil(EXTRACT(epoch FROM (v_existing_expires_at - v_now)))::integer
    );

    RETURN pg_catalog.jsonb_build_object(
        'allowed', false,
        'retry_after_seconds', v_retry_after_seconds
    );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_guest_ticket_cooldown(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_guest_ticket_cooldown(text) TO service_role;

COMMIT;
