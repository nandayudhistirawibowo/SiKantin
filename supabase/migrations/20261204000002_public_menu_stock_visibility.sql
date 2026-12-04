DROP POLICY IF EXISTS menu_items_select_guest ON public.menu_items;
DROP POLICY IF EXISTS menu_items_select_public ON public.menu_items;
DROP POLICY IF EXISTS menu_items_select_authenticated ON public.menu_items;

CREATE POLICY menu_items_select_public
    ON public.menu_items
    FOR SELECT
    TO anon, authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.tenants AS tenant
            WHERE tenant.id = menu_items.tenant_id
        )
    );
