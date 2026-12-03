BEGIN;

CREATE TABLE IF NOT EXISTS public.order_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    sender_role text NOT NULL CHECK (sender_role IN ('pembeli', 'tenant')),
    message_text text NOT NULL CHECK (
        NULLIF(pg_catalog.btrim(message_text), '') IS NOT NULL
        AND pg_catalog.char_length(message_text) <= 1000
    ),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS order_messages_order_created_idx
    ON public.order_messages (order_id, created_at, id);

ALTER TABLE public.order_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_messages FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_subscribe_to_order_chat(p_topic text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_token text;
BEGIN
    IF p_topic IS NULL OR pg_catalog.left(p_topic, 11) <> 'chat:order-' THEN
        RETURN false;
    END IF;

    v_token := pg_catalog.substr(p_topic, 12);
    IF v_token !~ '^SK-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$' THEN
        RETURN false;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.orders
        WHERE orders.token_pesanan = v_token
    );
END;
$$;

REVOKE ALL ON FUNCTION public.can_subscribe_to_order_chat(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_subscribe_to_order_chat(text) TO anon, authenticated;

DROP POLICY IF EXISTS order_chat_private_broadcast_select ON realtime.messages;
CREATE POLICY order_chat_private_broadcast_select
    ON realtime.messages
    FOR SELECT
    TO anon, authenticated
    USING (public.can_subscribe_to_order_chat(realtime.topic()));

CREATE OR REPLACE FUNCTION public.broadcast_order_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_token text;
BEGIN
    SELECT orders.token_pesanan
    INTO v_token
    FROM public.orders
    WHERE orders.id = NEW.order_id;

    IF v_token IS NOT NULL THEN
        PERFORM realtime.send(
            pg_catalog.jsonb_build_object(
                'id', NEW.id,
                'sender_role', NEW.sender_role,
                'message_text', NEW.message_text,
                'created_at', NEW.created_at
            ),
            'new_message',
            'chat:order-' || v_token,
            true
        );
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS order_messages_broadcast_insert ON public.order_messages;
CREATE TRIGGER order_messages_broadcast_insert
    AFTER INSERT ON public.order_messages
    FOR EACH ROW
    EXECUTE FUNCTION public.broadcast_order_message();

CREATE OR REPLACE FUNCTION public.get_order_messages(p_token text)
RETURNS TABLE (
    id uuid,
    sender_role text,
    message_text text,
    created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_token text;
    v_order_id uuid;
BEGIN
    v_token := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_token, '')));
    IF v_token !~ '^SK-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$' THEN
        RETURN;
    END IF;

    SELECT orders.id
    INTO v_order_id
    FROM public.orders
    WHERE orders.token_pesanan = v_token;
    IF NOT FOUND THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT messages.id, messages.sender_role, messages.message_text, messages.created_at
    FROM public.order_messages AS messages
    WHERE messages.order_id = v_order_id
    ORDER BY messages.created_at, messages.id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_order_messages(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_order_messages(text) TO anon, authenticated;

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
        IF auth.uid() IS NULL OR NOT EXISTS (
            SELECT 1
            FROM public.tenants
            WHERE tenants.id = v_tenant_id
                AND tenants.pemilik_id = auth.uid()
        ) THEN
            RETURN pg_catalog.jsonb_build_object('success', false, 'message', 'Akun ini tidak berhak mengirim sebagai tenant.');
        END IF;
    ELSIF auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1
        FROM public.tenants
        WHERE tenants.id = v_tenant_id
            AND tenants.pemilik_id = auth.uid()
    ) THEN
        RETURN pg_catalog.jsonb_build_object('success', false, 'message', 'Tenant tidak dapat mengirim sebagai pembeli.');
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

COMMIT;
