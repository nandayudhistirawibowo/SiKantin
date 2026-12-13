BEGIN;

GRANT INSERT (status) ON TABLE public.complaints TO anon, authenticated;

DROP POLICY IF EXISTS complaints_insert_guest ON public.complaints;
CREATE POLICY complaints_insert_guest
    ON public.complaints
    FOR INSERT
    TO anon
    WITH CHECK (
        user_id IS NULL
        AND nama_guest IS NOT NULL
        AND status = 'Baru'
    );

DROP POLICY IF EXISTS complaints_insert_student ON public.complaints;
CREATE POLICY complaints_insert_student
    ON public.complaints
    FOR INSERT
    TO authenticated
    WITH CHECK (
        user_id = (SELECT auth.uid())
        AND nama_guest IS NULL
        AND status = 'Baru'
        AND EXISTS (
            SELECT 1
            FROM public.profiles AS profile
            WHERE profile.id = (SELECT auth.uid())
              AND profile.peran = 'mahasiswa'
        )
    );

DROP POLICY IF EXISTS complaint_replies_select_student_own ON public.complaint_replies;
CREATE POLICY complaint_replies_select_student_own
    ON public.complaint_replies
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.complaints AS complaint
            WHERE complaint.id = complaint_replies.complaint_id
              AND complaint.user_id = (SELECT auth.uid())
        )
        AND EXISTS (
            SELECT 1
            FROM public.profiles AS profile
            WHERE profile.id = (SELECT auth.uid())
              AND profile.peran = 'mahasiswa'
        )
    );

ALTER TABLE public.complaint_replies REPLICA IDENTITY FULL;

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
          AND tablename = 'complaint_replies'
    ) THEN
        EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.complaint_replies';
    END IF;
END;
$$;

COMMIT;
