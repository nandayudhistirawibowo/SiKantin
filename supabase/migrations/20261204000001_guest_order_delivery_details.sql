BEGIN;

CREATE OR REPLACE FUNCTION public.lookup_guest_order_with_queue(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_order record;
    v_items jsonb;
BEGIN
    IF p_token IS NULL
        OR p_token !~* '^SK-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$'
    THEN
        RETURN NULL;
    END IF;

    SELECT
        orders.id,
        orders.nomor_pesanan,
        orders.nomor_antrean,
        orders.token_pesanan,
        orders.status,
        orders.tipe_pesanan,
        orders.alamat_antar,
        orders.waktu_diinginkan,
        orders.total,
        orders.created_at,
        orders.completed_at,
        tenants.nama_tenant,
        tenant_reviews.rating AS review_rating,
        tenant_reviews.feedback_text
    INTO v_order
    FROM public.orders
    JOIN public.tenants ON tenants.id = orders.tenant_id
    LEFT JOIN public.tenant_reviews ON tenant_reviews.order_id = orders.id
    WHERE orders.token_pesanan = pg_catalog.upper(pg_catalog.btrim(p_token));

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT COALESCE(
        pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
                'menu_item_id', order_items.menu_item_id,
                'nama_menu', order_items.nama_menu,
                'jumlah', order_items.jumlah,
                'subtotal', order_items.subtotal,
                'add_ons', order_items.add_ons
            )
            ORDER BY order_items.nama_menu
        ),
        '[]'::jsonb
    )
    INTO v_items
    FROM public.order_items
    WHERE order_items.order_id = v_order.id;

    RETURN pg_catalog.jsonb_build_object(
        'order',
        pg_catalog.jsonb_build_object(
            'id', v_order.id,
            'token_pesanan', v_order.token_pesanan,
            'nomor_pesanan', v_order.nomor_pesanan,
            'nomor_antrean', v_order.nomor_antrean,
            'tenant_nama', v_order.nama_tenant,
            'tenants', pg_catalog.jsonb_build_object('nama_tenant', v_order.nama_tenant),
            'status', v_order.status,
            'tipe_pesanan', v_order.tipe_pesanan,
            'alamat_antar', v_order.alamat_antar,
            'waktu_diinginkan', v_order.waktu_diinginkan,
            'total', v_order.total,
            'created_at', v_order.created_at,
            'completed_at', v_order.completed_at,
            'review_rating', v_order.review_rating,
            'feedback_text', v_order.feedback_text,
            'items', v_items,
            'order_items', v_items
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_guest_order_with_queue(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_guest_order_with_queue(text) TO anon, authenticated;

COMMIT;
