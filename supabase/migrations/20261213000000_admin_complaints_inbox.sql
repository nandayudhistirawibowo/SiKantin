BEGIN;

CREATE TABLE IF NOT EXISTS public.complaints (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    nama_guest text,
    kategori text NOT NULL CHECK (kategori IN ('Website', 'Antrean', 'Lainnya')),
    subjek text NOT NULL CHECK (
        NULLIF(pg_catalog.btrim(subjek), '') IS NOT NULL
        AND pg_catalog.char_length(subjek) <= 200
    ),
    pesan text NOT NULL CHECK (
        NULLIF(pg_catalog.btrim(pesan), '') IS NOT NULL
        AND pg_catalog.char_length(pesan) <= 5000
    ),
    status text NOT NULL DEFAULT 'Baru'
        CHECK (status IN ('Baru', 'Diproses', 'Selesai')),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT complaints_guest_name_check CHECK (
        nama_guest IS NULL
        OR (
            NULLIF(pg_catalog.btrim(nama_guest), '') IS NOT NULL
            AND pg_catalog.char_length(nama_guest) <= 120
        )
    ),
    CONSTRAINT complaints_sender_check CHECK (
        user_id IS NULL
        OR nama_guest IS NULL
    )
);

CREATE INDEX IF NOT EXISTS complaints_created_at_idx
    ON public.complaints (created_at DESC, id);
CREATE INDEX IF NOT EXISTS complaints_user_id_created_at_idx
    ON public.complaints (user_id, created_at DESC)
    WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS complaints_kategori_created_at_idx
    ON public.complaints (kategori, created_at DESC);

CREATE TABLE IF NOT EXISTS public.complaint_replies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_id uuid NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
    admin_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    pesan text NOT NULL CHECK (
        NULLIF(pg_catalog.btrim(pesan), '') IS NOT NULL
        AND pg_catalog.char_length(pesan) <= 5000
    ),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS complaint_replies_complaint_created_idx
    ON public.complaint_replies (complaint_id, created_at, id);

ALTER TABLE public.complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaint_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints REPLICA IDENTITY FULL;

REVOKE ALL ON TABLE public.complaints FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.complaint_replies FROM PUBLIC, anon, authenticated;

GRANT INSERT (user_id, nama_guest, kategori, subjek, pesan)
    ON TABLE public.complaints TO anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON TABLE public.complaints TO authenticated;
GRANT SELECT, INSERT ON TABLE public.complaint_replies TO authenticated;

DROP POLICY IF EXISTS complaints_insert_guest ON public.complaints;
CREATE POLICY complaints_insert_guest
    ON public.complaints
    FOR INSERT
    TO anon
    WITH CHECK (
        user_id IS NULL
        AND nama_guest IS NOT NULL
    );

DROP POLICY IF EXISTS complaints_insert_student ON public.complaints;
CREATE POLICY complaints_insert_student
    ON public.complaints
    FOR INSERT
    TO authenticated
    WITH CHECK (
        user_id = (SELECT auth.uid())
        AND nama_guest IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.profiles AS profile
            WHERE profile.id = (SELECT auth.uid())
              AND profile.peran = 'mahasiswa'
        )
    );

DROP POLICY IF EXISTS complaints_select_student_own ON public.complaints;
CREATE POLICY complaints_select_student_own
    ON public.complaints
    FOR SELECT
    TO authenticated
    USING (
        user_id = (SELECT auth.uid())
        AND EXISTS (
            SELECT 1
            FROM public.profiles AS profile
            WHERE profile.id = (SELECT auth.uid())
              AND profile.peran = 'mahasiswa'
        )
    );

DROP POLICY IF EXISTS complaints_select_admin ON public.complaints;
CREATE POLICY complaints_select_admin
    ON public.complaints
    FOR SELECT
    TO authenticated
    USING (public.is_admin());

DROP POLICY IF EXISTS complaints_update_admin ON public.complaints;
CREATE POLICY complaints_update_admin
    ON public.complaints
    FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS complaints_delete_admin ON public.complaints;
CREATE POLICY complaints_delete_admin
    ON public.complaints
    FOR DELETE
    TO authenticated
    USING (public.is_admin());

DROP POLICY IF EXISTS complaint_replies_select_admin ON public.complaint_replies;
CREATE POLICY complaint_replies_select_admin
    ON public.complaint_replies
    FOR SELECT
    TO authenticated
    USING (public.is_admin());

DROP POLICY IF EXISTS complaint_replies_insert_admin ON public.complaint_replies;
CREATE POLICY complaint_replies_insert_admin
    ON public.complaint_replies
    FOR INSERT
    TO authenticated
    WITH CHECK (
        admin_id = (SELECT auth.uid())
        AND public.is_admin()
    );

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication
        WHERE pubname = 'supabase_realtime'
    ) THEN
        EXECUTE 'CREATE PUBLICATION supabase_realtime';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'complaints'
    ) THEN
        EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.complaints';
    END IF;
END;
$$;

COMMIT;
