BEGIN;

ALTER TABLE public.security_audit_logs
    ADD COLUMN IF NOT EXISTS severity text NOT NULL DEFAULT 'info',
    ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS user_agent text,
    ADD COLUMN IF NOT EXISTS actor_role text;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_constraint
        WHERE conname = 'security_audit_logs_severity_check'
          AND conrelid = 'public.security_audit_logs'::regclass
    ) THEN
        ALTER TABLE public.security_audit_logs
            ADD CONSTRAINT security_audit_logs_severity_check
            CHECK (severity IN ('info', 'warn', 'high', 'critical'));
    END IF;
END;
$$;

UPDATE public.security_audit_logs
SET severity = COALESCE(severity, 'info'),
    metadata = COALESCE(metadata, '{}'::jsonb)
WHERE severity IS NULL OR metadata IS NULL;

COMMENT ON COLUMN public.security_audit_logs.actor_role IS
    'Application actor role; chat sender events may use pembeli or tenant.';

CREATE INDEX IF NOT EXISTS security_audit_logs_created_at_idx
    ON public.security_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS security_audit_logs_severity_idx
    ON public.security_audit_logs (severity);
CREATE INDEX IF NOT EXISTS security_audit_logs_action_idx
    ON public.security_audit_logs (action);

GRANT INSERT, SELECT ON TABLE public.security_audit_logs TO service_role;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_publication
        WHERE pubname = 'supabase_realtime'
    ) AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'security_audit_logs'
    ) THEN
        ALTER PUBLICATION supabase_realtime
            ADD TABLE public.security_audit_logs;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_role text;
BEGIN
    SELECT profile.peran
    INTO v_actor_role
    FROM public.profiles AS profile
    WHERE profile.id = auth.uid();

    IF NEW.id IS DISTINCT FROM OLD.id THEN
        INSERT INTO public.security_audit_logs (
            user_id,
            action,
            table_name,
            ip_address,
            severity,
            metadata,
            actor_role
        )
        VALUES (
            auth.uid(),
            'PROFILE_ID_CHANGE_BLOCKED',
            'public.profiles',
            inet_client_addr(),
            'high',
            jsonb_build_object(
                'field', 'id',
                'attempted', NEW.id,
                'blocked', true
            ),
            v_actor_role
        );
        NEW.id := OLD.id;
    END IF;

    IF NEW.peran IS DISTINCT FROM OLD.peran
       AND NOT public.is_admin() THEN
        INSERT INTO public.security_audit_logs (
            user_id,
            action,
            table_name,
            ip_address,
            severity,
            metadata,
            actor_role
        )
        VALUES (
            auth.uid(),
            'PROFILE_ROLE_CHANGE_BLOCKED',
            'public.profiles',
            inet_client_addr(),
            'high',
            jsonb_build_object(
                'field', 'role',
                'attempted', NEW.peran,
                'blocked', true
            ),
            v_actor_role
        );
        NEW.peran := OLD.peran;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.send_order_message(
    p_token text,
    p_message text,
    p_sender_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_token text;
    v_message text;
    v_sender_role text;
    v_order_id uuid;
    v_tenant_id uuid;
    v_message_id uuid;
    v_created_at timestamptz;
    v_recent_count bigint;
BEGIN
    v_token := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_token, '')));
    v_message := pg_catalog.btrim(COALESCE(p_message, ''));
    v_sender_role := pg_catalog.btrim(COALESCE(p_sender_role, ''));

    IF v_token !~ '^SK-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$' THEN
        RETURN pg_catalog.jsonb_build_object('success', false, 'message', 'Token pesanan tidak valid.');
    END IF;
    IF v_sender_role NOT IN ('pembeli', 'tenant') THEN
        RETURN pg_catalog.jsonb_build_object('success', false, 'message', 'Pengirim pesan tidak valid.');
    END IF;
    IF v_message = '' OR pg_catalog.char_length(v_message) > 1000 THEN
        RETURN pg_catalog.jsonb_build_object('success', false, 'message', 'Pesan wajib diisi dan maksimal 1000 karakter.');
    END IF;

    SELECT orders.id, orders.tenant_id
    INTO v_order_id, v_tenant_id
    FROM public.orders
    WHERE orders.token_pesanan = v_token;
    IF NOT FOUND THEN
        RETURN pg_catalog.jsonb_build_object('success', false, 'message', 'Pesanan tidak ditemukan.');
    END IF;

    IF v_sender_role = 'tenant' THEN
        IF NOT public.is_tenant_owner(v_tenant_id) THEN
            RETURN pg_catalog.jsonb_build_object('success', false, 'message', 'Akun ini tidak berhak mengirim sebagai tenant.');
        END IF;
    ELSIF public.is_tenant_owner(v_tenant_id) THEN
        RETURN pg_catalog.jsonb_build_object('success', false, 'message', 'Tenant tidak dapat mengirim sebagai pembeli.');
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(v_order_id::text || ':' || v_sender_role, 0)
    );

    SELECT count(*)
    INTO v_recent_count
    FROM public.order_messages AS messages
    WHERE messages.order_id = v_order_id
      AND messages.sender_role = v_sender_role
      AND messages.created_at >= pg_catalog.clock_timestamp() - interval '1 minute';

    IF v_recent_count >= 5 THEN
        INSERT INTO public.security_audit_logs (
            user_id,
            action,
            table_name,
            ip_address,
            severity,
            metadata,
            actor_role
        )
        VALUES (
            auth.uid(),
            'CHAT_RATE_LIMIT_EXCEEDED',
            'public.order_messages',
            inet_client_addr(),
            'warn',
            jsonb_build_object(
                'bucket', 'chat',
                'sender_role', v_sender_role,
                'order_id', v_order_id
            ),
            v_sender_role
        );
        RETURN pg_catalog.jsonb_build_object(
            'success',
            false,
            'message',
            'Terlalu banyak pesan, tunggu sebentar.'
        );
    END IF;

    INSERT INTO public.order_messages (order_id, sender_role, message_text)
    VALUES (v_order_id, v_sender_role, v_message)
    RETURNING id, created_at INTO v_message_id, v_created_at;

    RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'message', pg_catalog.jsonb_build_object(
            'id', v_message_id,
            'sender_role', v_sender_role,
            'message_text', v_message,
            'created_at', v_created_at
        )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_search_security_audit_logs(
    p_severity text DEFAULT NULL,
    p_action text DEFAULT NULL,
    p_from timestamptz DEFAULT NULL,
    p_to timestamptz DEFAULT NULL,
    p_search text DEFAULT NULL,
    p_limit integer DEFAULT 50,
    p_offset integer DEFAULT 0
)
RETURNS TABLE (
    id uuid,
    user_id uuid,
    action text,
    table_name text,
    ip_address inet,
    created_at timestamptz,
    severity text,
    metadata jsonb,
    user_agent text,
    actor_role text,
    total_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH filtered AS (
        SELECT logs.*
        FROM public.security_audit_logs AS logs
        WHERE (p_severity IS NULL OR logs.severity = p_severity)
          AND (p_action IS NULL OR logs.action = p_action)
          AND (p_from IS NULL OR logs.created_at >= p_from)
          AND (p_to IS NULL OR logs.created_at < p_to)
          AND (
              p_search IS NULL
              OR pg_catalog.strpos(pg_catalog.lower(logs.action), pg_catalog.lower(p_search)) > 0
              OR pg_catalog.strpos(pg_catalog.lower(logs.table_name), pg_catalog.lower(p_search)) > 0
              OR pg_catalog.strpos(pg_catalog.lower(logs.metadata::text), pg_catalog.lower(p_search)) > 0
          )
    )
    SELECT
        filtered.id,
        filtered.user_id,
        filtered.action,
        filtered.table_name,
        filtered.ip_address,
        filtered.created_at,
        filtered.severity,
        filtered.metadata,
        filtered.user_agent,
        filtered.actor_role,
        pg_catalog.count(*) OVER ()
    FROM filtered
    ORDER BY filtered.created_at DESC, filtered.id DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 50)
    OFFSET GREATEST(COALESCE(p_offset, 0), 0);
$$;

REVOKE ALL ON FUNCTION public.admin_search_security_audit_logs(
    text, text, timestamptz, timestamptz, text, integer, integer
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_security_audit_logs(
    text, text, timestamptz, timestamptz, text, integer, integer
) TO authenticated;

COMMIT;
