BEGIN;

ALTER TABLE public.menu_items
    ADD COLUMN IF NOT EXISTS deskripsi text NULL;

DROP POLICY IF EXISTS menu_images_tenant_insert ON storage.objects;
CREATE POLICY menu_images_tenant_insert
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'menu-images'
        AND EXISTS (
            SELECT 1
            FROM public.tenants AS tenant
            WHERE tenant.id::text = (storage.foldername(name))[1]
              AND public.is_tenant_owner(tenant.id)
        )
    );

DROP POLICY IF EXISTS menu_images_tenant_update ON storage.objects;
CREATE POLICY menu_images_tenant_update
    ON storage.objects
    FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'menu-images'
        AND EXISTS (
            SELECT 1
            FROM public.tenants AS tenant
            WHERE tenant.id::text = (storage.foldername(name))[1]
              AND public.is_tenant_owner(tenant.id)
        )
    )
    WITH CHECK (
        bucket_id = 'menu-images'
        AND EXISTS (
            SELECT 1
            FROM public.tenants AS tenant
            WHERE tenant.id::text = (storage.foldername(name))[1]
              AND public.is_tenant_owner(tenant.id)
        )
    );

DROP POLICY IF EXISTS menu_images_tenant_delete ON storage.objects;
CREATE POLICY menu_images_tenant_delete
    ON storage.objects
    FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'menu-images'
        AND EXISTS (
            SELECT 1
            FROM public.tenants AS tenant
            WHERE tenant.id::text = (storage.foldername(name))[1]
              AND public.is_tenant_owner(tenant.id)
        )
    );

COMMIT;
