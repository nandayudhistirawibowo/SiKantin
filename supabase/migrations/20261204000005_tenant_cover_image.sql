BEGIN;

ALTER TABLE public.tenants
    ADD COLUMN IF NOT EXISTS foto_url text NULL;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'tenant-covers',
    'tenant-covers',
    true,
    5242880,
    ARRAY['image/png', 'image/jpeg', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS tenant_covers_public_read ON storage.objects;
CREATE POLICY tenant_covers_public_read
    ON storage.objects
    FOR SELECT
    TO public
    USING (bucket_id = 'tenant-covers');

DROP POLICY IF EXISTS tenant_covers_tenant_insert ON storage.objects;
CREATE POLICY tenant_covers_tenant_insert
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'tenant-covers'
        AND EXISTS (
            SELECT 1
            FROM public.tenants AS tenant
            WHERE public.is_tenant_owner(tenant.id)
              AND name ~ ('^' || tenant.id::text || '-[0-9]+[.](png|jpg|jpeg|webp)$')
        )
    );

DROP POLICY IF EXISTS tenant_covers_tenant_update ON storage.objects;
CREATE POLICY tenant_covers_tenant_update
    ON storage.objects
    FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'tenant-covers'
        AND EXISTS (
            SELECT 1
            FROM public.tenants AS tenant
            WHERE public.is_tenant_owner(tenant.id)
              AND name ~ ('^' || tenant.id::text || '-[0-9]+[.](png|jpg|jpeg|webp)$')
        )
    )
    WITH CHECK (
        bucket_id = 'tenant-covers'
        AND EXISTS (
            SELECT 1
            FROM public.tenants AS tenant
            WHERE public.is_tenant_owner(tenant.id)
              AND name ~ ('^' || tenant.id::text || '-[0-9]+[.](png|jpg|jpeg|webp)$')
        )
    );

DROP POLICY IF EXISTS tenant_covers_tenant_delete ON storage.objects;
CREATE POLICY tenant_covers_tenant_delete
    ON storage.objects
    FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'tenant-covers'
        AND EXISTS (
            SELECT 1
            FROM public.tenants AS tenant
            WHERE public.is_tenant_owner(tenant.id)
              AND name ~ ('^' || tenant.id::text || '-[0-9]+[.](png|jpg|jpeg|webp)$')
        )
    );

COMMIT;
