BEGIN;

-- Store security events that can be recorded inside a transaction that will commit.
CREATE TABLE IF NOT EXISTS public.security_audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid,
    action text NOT NULL,
    table_name text NOT NULL,
    ip_address inet,
    created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.security_audit_logs IS
    'Security events recorded by database triggers and guarded RPCs.';
COMMENT ON COLUMN public.security_audit_logs.ip_address IS
    'Database connection address; behind Supabase/PostgREST this may be a proxy address or NULL, not the end-user IP.';

ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.security_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.security_audit_logs TO authenticated;

-- Remove every existing policy on the protected application tables before rebuilding the policy set.
DO $$
DECLARE
    existing_policy record;
BEGIN
    FOR existing_policy IN
        SELECT schemaname, tablename, policyname
        FROM pg_catalog.pg_policies
        WHERE schemaname = 'public'
          AND tablename IN (
              'profiles',
              'tenants',
              'menu_items',
              'orders',
              'order_items',
              'order_messages',
              'security_audit_logs'
          )
    LOOP
        EXECUTE pg_catalog.format(
            'DROP POLICY IF EXISTS %I ON %I.%I',
            existing_policy.policyname,
            existing_policy.schemaname,
            existing_policy.tablename
        );
    END LOOP;
END;
$$;

-- Enable RLS on every table whose policies are replaced by this migration.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;

-- Identify a tenant owner using the authenticated profile and tenant ownership relation.
CREATE OR REPLACE FUNCTION public.is_tenant_owner(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT auth.uid() IS NOT NULL
       AND EXISTS (
            SELECT 1
            FROM public.tenants AS tenant
            JOIN public.profiles AS profile
              ON profile.id = tenant.pemilik_id
            WHERE tenant.id = p_tenant_id
              AND tenant.pemilik_id = auth.uid()
              AND profile.peran = 'pemilik_tenant'
       );
$$;

REVOKE ALL ON FUNCTION public.is_tenant_owner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_tenant_owner(uuid) TO authenticated;

-- Log and neutralize profile ID/role escalation attempts without aborting the transaction.
-- Reverting the sensitive field lets the audit row commit; no attempted role value is applied.
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
        INSERT INTO public.security_audit_logs (user_id, action, table_name, ip_address)
        VALUES (
            auth.uid(),
            'PROFILE_ID_CHANGE_BLOCKED',
            'public.profiles',
            inet_client_addr()
        );
        NEW.id := OLD.id;
    END IF;

    IF NEW.peran IS DISTINCT FROM OLD.peran
       AND NOT public.is_admin() THEN
        INSERT INTO public.security_audit_logs (user_id, action, table_name, ip_address)
        VALUES (
            auth.uid(),
            'PROFILE_ROLE_CHANGE_BLOCKED',
            'public.profiles',
            inet_client_addr()
        );
        NEW.peran := OLD.peran;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_profile_role_escalation ON public.profiles;
CREATE TRIGGER prevent_profile_role_escalation
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_profile_role_escalation();

-- Profiles are private to the profile owner and administrators; self-service updates cannot change IDs or roles.
DROP POLICY IF EXISTS profiles_select_self_or_admin ON public.profiles;
CREATE POLICY profiles_select_self_or_admin
    ON public.profiles
    FOR SELECT
    TO authenticated
    USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS profiles_insert_self_or_admin ON public.profiles;
CREATE POLICY profiles_insert_self_or_admin
    ON public.profiles
    FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_admin()
        OR (id = auth.uid() AND peran = 'mahasiswa')
    );

DROP POLICY IF EXISTS profiles_update_self_or_admin ON public.profiles;
CREATE POLICY profiles_update_self_or_admin
    ON public.profiles
    FOR UPDATE
    TO authenticated
    USING (id = auth.uid() OR public.is_admin())
    WITH CHECK (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS profiles_delete_admin ON public.profiles;
CREATE POLICY profiles_delete_admin
    ON public.profiles
    FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- Tenant records are publicly readable; only administrators create/delete tenants and owners update their own record.
DROP POLICY IF EXISTS tenants_select_public ON public.tenants;
CREATE POLICY tenants_select_public
    ON public.tenants
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS tenants_insert_admin ON public.tenants;
CREATE POLICY tenants_insert_admin
    ON public.tenants
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS tenants_update_owner_or_admin ON public.tenants;
CREATE POLICY tenants_update_owner_or_admin
    ON public.tenants
    FOR UPDATE
    TO authenticated
    USING (public.is_admin() OR public.is_tenant_owner(id))
    WITH CHECK (public.is_admin() OR public.is_tenant_owner(id));

DROP POLICY IF EXISTS tenants_delete_admin ON public.tenants;
CREATE POLICY tenants_delete_admin
    ON public.tenants
    FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- Public users can read available menu items; owners and administrators can also read unavailable items.
DROP POLICY IF EXISTS menu_items_select_public ON public.menu_items;
CREATE POLICY menu_items_select_public
    ON public.menu_items
    FOR SELECT
    TO anon
    USING (tersedia IS TRUE);

DROP POLICY IF EXISTS menu_items_select_authenticated ON public.menu_items;
CREATE POLICY menu_items_select_authenticated
    ON public.menu_items
    FOR SELECT
    TO authenticated
    USING (
        tersedia IS TRUE
        OR public.is_admin()
        OR public.is_tenant_owner(tenant_id)
    );

DROP POLICY IF EXISTS menu_items_insert_owner_or_admin ON public.menu_items;
CREATE POLICY menu_items_insert_owner_or_admin
    ON public.menu_items
    FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_admin()
        OR public.is_tenant_owner(tenant_id)
    );

DROP POLICY IF EXISTS menu_items_update_owner_or_admin ON public.menu_items;
CREATE POLICY menu_items_update_owner_or_admin
    ON public.menu_items
    FOR UPDATE
    TO authenticated
    USING (
        public.is_admin()
        OR public.is_tenant_owner(tenant_id)
    )
    WITH CHECK (
        public.is_admin()
        OR public.is_tenant_owner(tenant_id)
    );

DROP POLICY IF EXISTS menu_items_delete_owner_or_admin ON public.menu_items;
CREATE POLICY menu_items_delete_owner_or_admin
    ON public.menu_items
    FOR DELETE
    TO authenticated
    USING (
        public.is_admin()
        OR public.is_tenant_owner(tenant_id)
    );

-- Students read only their own orders; owners read their tenant's orders; administrators retain oversight.
DROP POLICY IF EXISTS orders_select_student_tenant_or_admin ON public.orders;
CREATE POLICY orders_select_student_tenant_or_admin
    ON public.orders
    FOR SELECT
    TO authenticated
    USING (
        public.is_admin()
        OR public.is_tenant_owner(tenant_id)
        OR (
            mahasiswa_id = auth.uid()
            AND EXISTS (
                SELECT 1
                FROM public.profiles AS profile
                WHERE profile.id = auth.uid()
                  AND profile.peran = 'mahasiswa'
            )
        )
    );

-- Only tenant owners and administrators may update orders; column grants below restrict writable fields.
DROP POLICY IF EXISTS orders_update_tenant_owner_or_admin ON public.orders;
CREATE POLICY orders_update_tenant_owner_or_admin
    ON public.orders
    FOR UPDATE
    TO authenticated
    USING (
        public.is_admin()
        OR public.is_tenant_owner(tenant_id)
    )
    WITH CHECK (
        public.is_admin()
        OR public.is_tenant_owner(tenant_id)
    );

-- Order details are read only through an order the caller can already access; checkout writes use service role.
DROP POLICY IF EXISTS order_items_select_accessible_order ON public.order_items;
CREATE POLICY order_items_select_accessible_order
    ON public.order_items
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.orders AS parent_order
            WHERE parent_order.id = order_items.order_id
        )
    );

-- Only administrators may read security audit records; writes are made by SECURITY DEFINER triggers/RPCs.
DROP POLICY IF EXISTS security_audit_logs_select_admin ON public.security_audit_logs;
CREATE POLICY security_audit_logs_select_admin
    ON public.security_audit_logs
    FOR SELECT
    TO authenticated
    USING (public.is_admin());

-- Replace broad historical table grants with the minimum privileges needed by the current application.
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;

REVOKE ALL ON TABLE public.tenants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.tenants TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.tenants TO authenticated;

REVOKE ALL ON TABLE public.menu_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.menu_items TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.menu_items TO authenticated;

-- Guest checkout and order writes use service-role Edge Functions; browser roles get no insert or delete access.
REVOKE ALL ON TABLE public.orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.orders TO authenticated;
GRANT UPDATE (status, alasan_pembatalan) ON TABLE public.orders TO authenticated;

-- Browser clients cannot alter order contents after the server-authoritative checkout insert.
REVOKE ALL ON TABLE public.order_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.order_items TO authenticated;

-- Chat table access is RPC-only; the existing SECURITY DEFINER RPCs remain the supported client interface.
REVOKE ALL ON TABLE public.order_messages FROM PUBLIC, anon, authenticated;

REVOKE ALL ON TABLE public.security_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.security_audit_logs TO authenticated;

-- Index the normalized phone/time lookup used by the order-rate trigger.
CREATE INDEX IF NOT EXISTS orders_phone_digits_created_at_idx
    ON public.orders (
        (pg_catalog.regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g')),
        created_at DESC
    );

-- Serialize inserts per normalized phone and reject a fourth committed order in the rolling minute.
CREATE OR REPLACE FUNCTION public.enforce_order_phone_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_phone text;
    v_recent_count bigint;
BEGIN
    v_phone := pg_catalog.regexp_replace(COALESCE(NEW.phone, ''), '[^0-9]', '', 'g');
    IF v_phone = '' THEN
        RAISE EXCEPTION USING
            ERRCODE = '22023',
            MESSAGE = 'Nomor telepon pesanan tidak valid.';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('order-phone:' || v_phone, 0)
    );

    SELECT count(*)
    INTO v_recent_count
    FROM public.orders AS orders
    WHERE pg_catalog.regexp_replace(COALESCE(orders.phone, ''), '[^0-9]', '', 'g') = v_phone
      AND orders.created_at >= pg_catalog.clock_timestamp() - interval '1 minute';

    IF v_recent_count >= 3 THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P0001',
            MESSAGE = 'Terlalu banyak pesanan, tunggu sebentar.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_enforce_phone_rate_limit ON public.orders;
CREATE TRIGGER orders_enforce_phone_rate_limit
    BEFORE INSERT ON public.orders
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_order_phone_rate_limit();

-- Replace the chat sender RPC with a per-order/per-sender-role rolling one-minute limit.
-- The role is the stable bucket because anonymous buyers have no authenticated user ID.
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
        INSERT INTO public.security_audit_logs (user_id, action, table_name, ip_address)
        VALUES (
            auth.uid(),
            'CHAT_RATE_LIMIT_EXCEEDED',
            'public.order_messages',
            inet_client_addr()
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

REVOKE ALL ON FUNCTION public.send_order_message(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_order_message(text, text, text) TO anon, authenticated;

-- RLS denials do not fire row triggers, and an exception rolls back trigger-written audit rows.
-- Record denied SQL statements and order-rate exceptions through Supabase/PostgreSQL server logs or pgaudit.

COMMIT;
