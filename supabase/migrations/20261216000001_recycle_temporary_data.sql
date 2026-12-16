BEGIN;

CREATE OR REPLACE FUNCTION public.recycle_temporary_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_retention_days integer := 7;
    v_cutoff timestamptz := pg_catalog.now() - (v_retention_days || ' days')::interval;
    v_orders_deleted integer := 0;
    v_complaints_deleted integer := 0;
    v_buckets_deleted integer := 0;
    v_cooldowns_deleted integer := 0;
BEGIN
    WITH deleted AS (
        DELETE FROM public.orders
        WHERE mahasiswa_id IS NULL
          AND nim_guest IS NULL
          AND status IN ('Selesai', 'Dibatalkan')
          AND created_at < v_cutoff
        RETURNING id
    )
    SELECT count(*) INTO v_orders_deleted FROM deleted;

    WITH deleted AS (
        DELETE FROM public.complaints
        WHERE user_id IS NULL
          AND created_at < v_cutoff
        RETURNING id
    )
    SELECT count(*) INTO v_complaints_deleted FROM deleted;

    WITH deleted AS (
        DELETE FROM public.rate_limit_buckets
        WHERE expires_at < pg_catalog.now()
        RETURNING bucket_key
    )
    SELECT count(*) INTO v_buckets_deleted FROM deleted;

    WITH deleted AS (
        DELETE FROM public.guest_ticket_cooldowns
        WHERE expires_at < pg_catalog.now()
        RETURNING fingerprint
    )
    SELECT count(*) INTO v_cooldowns_deleted FROM deleted;

    RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'retention_days', v_retention_days,
        'cutoff', v_cutoff,
        'orders_deleted', v_orders_deleted,
        'complaints_deleted', v_complaints_deleted,
        'rate_limit_buckets_deleted', v_buckets_deleted,
        'guest_ticket_cooldowns_deleted', v_cooldowns_deleted,
        'ran_at', pg_catalog.now()
    );
END;
$$;

REVOKE ALL ON FUNCTION public.recycle_temporary_data()
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recycle_temporary_data()
    TO service_role;

CREATE OR REPLACE FUNCTION public.admin_recycle_now()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF public.is_admin() IS DISTINCT FROM true THEN
        RETURN pg_catalog.jsonb_build_object(
            'error', 'Hanya admin yang dapat menjalankan recycle.'
        );
    END IF;

    RETURN public.recycle_temporary_data();
END;
$$;

REVOKE ALL ON FUNCTION public.admin_recycle_now()
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_recycle_now()
    TO authenticated;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM cron.job
        WHERE jobname = 'recycle-temporary-data-weekly'
    ) THEN
        PERFORM cron.unschedule('recycle-temporary-data-weekly');
    END IF;

    IF EXISTS (
        SELECT 1
        FROM cron.job
        WHERE jobname = 'recycle-temporary-data'
    ) THEN
        PERFORM cron.unschedule('recycle-temporary-data');
    END IF;

    IF EXISTS (
        SELECT 1
        FROM cron.job
        WHERE jobname = 'cleanup-rate-limit-hourly'
    ) THEN
        PERFORM cron.unschedule('cleanup-rate-limit-hourly');
    END IF;
END;
$$;

SELECT cron.schedule(
    'recycle-temporary-data-weekly',
    '0 20 * * 6',
    $$SELECT public.recycle_temporary_data();$$
);

SELECT cron.schedule(
    'cleanup-rate-limit-hourly',
    '0 * * * *',
    $$SELECT public.cleanup_expired_rate_limits();$$
);

COMMIT;
