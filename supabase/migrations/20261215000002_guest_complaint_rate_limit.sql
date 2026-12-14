BEGIN;

REVOKE INSERT ON TABLE public.complaints FROM anon;
REVOKE INSERT (user_id, nama_guest, kategori, subjek, pesan, status)
    ON TABLE public.complaints FROM anon;

DROP POLICY IF EXISTS complaints_insert_guest ON public.complaints;

GRANT INSERT ON TABLE public.complaints TO service_role;

CREATE INDEX IF NOT EXISTS complaints_created_at_idx
    ON public.complaints (created_at DESC);

COMMIT;
