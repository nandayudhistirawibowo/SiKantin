BEGIN;

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS waktu_diinginkan timestamptz NULL;

COMMENT ON COLUMN public.orders.waktu_diinginkan
    IS 'Estimasi waktu pengambilan atau pengantaran yang dipilih pembeli (WIB).';

COMMIT;
