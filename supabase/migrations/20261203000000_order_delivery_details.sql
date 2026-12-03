BEGIN;

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS tipe_pesanan text NOT NULL DEFAULT 'ambil',
    ADD COLUMN IF NOT EXISTS alamat_antar text;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'orders_tipe_pesanan_check'
            AND conrelid = 'public.orders'::regclass
    ) THEN
        ALTER TABLE public.orders
            ADD CONSTRAINT orders_tipe_pesanan_check
            CHECK (tipe_pesanan IN ('ambil', 'antar'));
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'orders_alamat_antar_check'
            AND conrelid = 'public.orders'::regclass
    ) THEN
        ALTER TABLE public.orders
            ADD CONSTRAINT orders_alamat_antar_check
            CHECK (
                (tipe_pesanan = 'ambil' AND alamat_antar IS NULL)
                OR (
                    tipe_pesanan = 'antar'
                    AND alamat_antar IS NOT NULL
                    AND NULLIF(pg_catalog.btrim(alamat_antar), '') IS NOT NULL
                    AND pg_catalog.char_length(pg_catalog.btrim(alamat_antar)) <= 1000
                )
            );
    END IF;
END;
$$;

COMMIT;
