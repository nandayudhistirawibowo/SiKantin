BEGIN;

CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
    bucket_key text PRIMARY KEY
        CHECK (pg_catalog.char_length(bucket_key) BETWEEN 1 AND 512),
    window_start timestamptz NOT NULL,
    count integer NOT NULL CHECK (count > 0),
    expires_at timestamptz NOT NULL,
    CHECK (expires_at > window_start)
);

CREATE INDEX IF NOT EXISTS rate_limit_buckets_expires_at_idx
    ON public.rate_limit_buckets (expires_at);

ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.rate_limit_buckets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.rate_limit_buckets TO service_role;

CREATE OR REPLACE FUNCTION public.consume_rate_limit(
    p_bucket_key text,
    p_limit integer,
    p_window_seconds integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_now timestamptz := pg_catalog.clock_timestamp();
    v_count integer;
    v_expires_at timestamptz;
    v_allowed boolean;
    v_retry_after_seconds integer;
BEGIN
    IF p_bucket_key IS NULL
       OR pg_catalog.btrim(p_bucket_key) = ''
       OR pg_catalog.char_length(p_bucket_key) > 512
       OR p_limit IS NULL
       OR p_limit < 1
       OR p_limit >= 2147483647
       OR p_window_seconds IS NULL
       OR p_window_seconds < 1 THEN
        RAISE EXCEPTION USING
            ERRCODE = '22023',
            MESSAGE = 'Parameter rate limit tidak valid.';
    END IF;

    INSERT INTO public.rate_limit_buckets AS bucket (
        bucket_key,
        window_start,
        count,
        expires_at
    )
    VALUES (
        p_bucket_key,
        v_now,
        1,
        v_now + pg_catalog.make_interval(secs => p_window_seconds)
    )
    ON CONFLICT (bucket_key) DO UPDATE
    SET window_start = CASE
            WHEN bucket.expires_at <= v_now THEN v_now
            ELSE bucket.window_start
        END,
        count = CASE
            WHEN bucket.expires_at <= v_now THEN 1
            WHEN bucket.count <= p_limit THEN bucket.count + 1
            ELSE bucket.count
        END,
        expires_at = CASE
            WHEN bucket.expires_at <= v_now
                THEN v_now + pg_catalog.make_interval(secs => p_window_seconds)
            ELSE bucket.expires_at
        END
    RETURNING bucket.count, bucket.expires_at
    INTO v_count, v_expires_at;

    v_allowed := v_count <= p_limit;
    v_retry_after_seconds := CASE
        WHEN v_allowed THEN 0
        ELSE GREATEST(
            1,
            pg_catalog.ceil(EXTRACT(epoch FROM (v_expires_at - v_now)))::integer
        )
    END;

    RETURN pg_catalog.jsonb_build_object(
        'allowed', v_allowed,
        'remaining', GREATEST(0, p_limit - v_count),
        'retry_after_seconds', v_retry_after_seconds
    );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_rate_limit(text, integer, integer)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(text, integer, integer)
    TO service_role;

CREATE OR REPLACE FUNCTION public.cleanup_expired_rate_limits()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_deleted integer;
BEGIN
    DELETE FROM public.rate_limit_buckets
    WHERE expires_at < pg_catalog.clock_timestamp();

    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_rate_limits()
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_rate_limits()
    TO service_role;

COMMIT;
