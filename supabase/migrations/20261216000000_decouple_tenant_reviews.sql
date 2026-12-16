BEGIN;

ALTER TABLE public.tenant_reviews
    ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid(),
    ADD COLUMN IF NOT EXISTS reviewer_type text NOT NULL DEFAULT 'guest'
        CHECK (reviewer_type IN ('guest', 'mahasiswa')),
    ADD COLUMN IF NOT EXISTS reviewer_nama text NULL,
    ADD COLUMN IF NOT EXISTS order_snapshot jsonb NULL;

UPDATE public.tenant_reviews
SET id = gen_random_uuid()
WHERE id IS NULL;

ALTER TABLE public.tenant_reviews
    ALTER COLUMN id SET NOT NULL;

ALTER TABLE public.tenant_reviews
    DROP CONSTRAINT IF EXISTS tenant_reviews_pkey;

ALTER TABLE public.tenant_reviews
    ADD PRIMARY KEY (id);

ALTER TABLE public.tenant_reviews
    ALTER COLUMN order_id DROP NOT NULL;

ALTER TABLE public.tenant_reviews
    DROP CONSTRAINT IF EXISTS tenant_reviews_order_id_fkey;

ALTER TABLE public.tenant_reviews
    ADD CONSTRAINT tenant_reviews_order_id_fkey
    FOREIGN KEY (order_id)
    REFERENCES public.orders(id)
    ON DELETE SET NULL;

ALTER TABLE public.tenant_reviews
    ADD CONSTRAINT tenant_reviews_order_id_unique UNIQUE (order_id);

UPDATE public.tenant_reviews AS review
SET
    reviewer_type = CASE
        WHEN orders.mahasiswa_id IS NOT NULL THEN 'mahasiswa'
        ELSE 'guest'
    END,
    reviewer_nama = COALESCE(orders.nama_mahasiswa, 'Tamu'),
    order_snapshot = pg_catalog.jsonb_build_object(
        'nomor_pesanan', orders.nomor_pesanan,
        'nomor_antrean', orders.nomor_antrean,
        'tanggal', orders.created_at
    )
FROM public.orders
WHERE orders.id = review.order_id
  AND review.order_id IS NOT NULL;

DROP POLICY IF EXISTS tenant_reviews_select_tenant_owner
    ON public.tenant_reviews;

CREATE POLICY tenant_reviews_select_tenant_owner
    ON public.tenant_reviews
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.tenants
            WHERE tenants.id = tenant_reviews.tenant_id
              AND tenants.pemilik_id = auth.uid()
        )
    );

CREATE OR REPLACE FUNCTION public.submit_guest_order_rating(
    p_token text,
    p_rating integer,
    p_feedback_text text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_order_id uuid;
    v_tenant_id uuid;
    v_status text;
    v_feedback_text text;
    v_mahasiswa_id uuid;
    v_nama_mahasiswa text;
    v_nomor_pesanan text;
    v_nomor_antrean text;
    v_created_at timestamptz;
BEGIN
    IF p_token IS NULL
       OR p_token !~* '^SK-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$' THEN
        RETURN pg_catalog.jsonb_build_object('error', 'Token pesanan tidak valid.');
    END IF;

    IF p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 5 THEN
        RETURN pg_catalog.jsonb_build_object('error', 'Rating harus bernilai 1 sampai 5.');
    END IF;

    v_feedback_text := NULLIF(pg_catalog.btrim(p_feedback_text), '');
    IF v_feedback_text IS NOT NULL AND pg_catalog.char_length(v_feedback_text) > 1000 THEN
        RETURN pg_catalog.jsonb_build_object('error', 'Saran dan masukan maksimal 1000 karakter.');
    END IF;

    SELECT
        orders.id,
        orders.tenant_id,
        orders.status,
        orders.mahasiswa_id,
        orders.nama_mahasiswa,
        orders.nomor_pesanan,
        orders.nomor_antrean,
        orders.created_at
    INTO
        v_order_id,
        v_tenant_id,
        v_status,
        v_mahasiswa_id,
        v_nama_mahasiswa,
        v_nomor_pesanan,
        v_nomor_antrean,
        v_created_at
    FROM public.orders
    WHERE orders.token_pesanan = pg_catalog.upper(pg_catalog.btrim(p_token))
    FOR SHARE;

    IF NOT FOUND THEN
        RETURN pg_catalog.jsonb_build_object('error', 'Pesanan tidak ditemukan.');
    END IF;

    IF v_status IS DISTINCT FROM 'Selesai' THEN
        RETURN pg_catalog.jsonb_build_object('error', 'Rating hanya dapat diberikan setelah pesanan selesai.');
    END IF;

    INSERT INTO public.tenant_reviews (
        order_id,
        tenant_id,
        rating,
        feedback_text,
        reviewer_type,
        reviewer_nama,
        order_snapshot
    )
    VALUES (
        v_order_id,
        v_tenant_id,
        p_rating,
        v_feedback_text,
        CASE WHEN v_mahasiswa_id IS NOT NULL THEN 'mahasiswa' ELSE 'guest' END,
        COALESCE(v_nama_mahasiswa, 'Tamu'),
        pg_catalog.jsonb_build_object(
            'nomor_pesanan', v_nomor_pesanan,
            'nomor_antrean', v_nomor_antrean,
            'tanggal', v_created_at
        )
    )
    ON CONFLICT (order_id)
    DO UPDATE SET
        rating = EXCLUDED.rating,
        feedback_text = CASE
            WHEN p_feedback_text IS NULL THEN tenant_reviews.feedback_text
            ELSE EXCLUDED.feedback_text
        END,
        reviewer_type = EXCLUDED.reviewer_type,
        reviewer_nama = EXCLUDED.reviewer_nama,
        order_snapshot = EXCLUDED.order_snapshot,
        created_at = pg_catalog.now();

    RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'rating', p_rating,
        'feedback_text', v_feedback_text
    );
END;
$$;

COMMIT;
