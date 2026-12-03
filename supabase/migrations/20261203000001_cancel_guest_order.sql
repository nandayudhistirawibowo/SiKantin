BEGIN;

DROP FUNCTION IF EXISTS public.cancel_guest_order(text, text);
CREATE FUNCTION public.cancel_guest_order(p_token text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_token text;
    v_reason text;
    v_order_id uuid;
    v_status text;
BEGIN
    v_token := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_token, '')));
    IF v_token !~ '^SK-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$' THEN
        RETURN pg_catalog.jsonb_build_object(
            'success', false,
            'message', 'Token pesanan tidak valid.'
        );
    END IF;

    v_reason := pg_catalog.btrim(COALESCE(p_reason, ''));
    IF v_reason = '' OR pg_catalog.char_length(v_reason) > 500 THEN
        RETURN pg_catalog.jsonb_build_object(
            'success', false,
            'message', 'Alasan pembatalan wajib diisi dan maksimal 500 karakter.'
        );
    END IF;

    SELECT orders.id, orders.status
    INTO v_order_id, v_status
    FROM public.orders
    WHERE orders.token_pesanan = v_token
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN pg_catalog.jsonb_build_object(
            'success', false,
            'message', 'Pesanan tidak ditemukan.'
        );
    END IF;

    IF v_status IS NULL OR v_status NOT IN ('Menunggu Verifikasi', 'Menunggu') THEN
        RETURN pg_catalog.jsonb_build_object(
            'success', false,
            'message', 'Pesanan sudah tidak dapat dibatalkan.'
        );
    END IF;

    UPDATE public.orders
    SET status = 'Dibatalkan',
        alasan_pembatalan = v_reason
    WHERE id = v_order_id;

    RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'status', 'Dibatalkan',
        'message', 'Pesanan berhasil dibatalkan.'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_guest_order(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_guest_order(text, text) TO anon, authenticated;

COMMIT;
