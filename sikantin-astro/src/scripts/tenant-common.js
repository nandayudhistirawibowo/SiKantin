import { db } from './supabase.js';

let tenantContextPromise;

export function getTenantContext() {
    if (!tenantContextPromise) {
        tenantContextPromise = loadTenantContext();
    }
    return tenantContextPromise;
}

async function loadTenantContext() {
    const { data: { session }, error: sessionError } = await db.auth.getSession();
    if (sessionError) throw new Error(`Gagal memeriksa sesi tenant: ${sessionError.message}`);
    if (!session) {
        window.location.replace('/');
        return null;
    }

    const { data: profile, error: profileError } = await db
        .from('profiles')
        .select('id, peran, nama')
        .eq('id', session.user.id)
        .single();
    if (profileError) throw new Error(`Gagal memuat profil tenant: ${profileError.message}`);
    if (profile.peran !== 'pemilik_tenant') {
        throw new Error('Halaman ini hanya dapat diakses akun pemilik tenant.');
    }

    const { data: tenant, error: tenantError } = await db
        .from('tenants')
        .select('id, nama_tenant, slug, lokasi, jam_operasional, foto_url, status_buka, jam_buka, jam_tutup, override_until')
        .eq('pemilik_id', session.user.id)
        .maybeSingle();
    if (tenantError) throw new Error(`Gagal memuat kantin milik akun ini: ${tenantError.message}`);
    if (!tenant) throw new Error('Belum ada data tenant yang terhubung dengan akun pemilik ini.');
    if (typeof tenant.id !== 'string' || !tenant.id.trim()) {
        throw new Error('Data tenant tidak memiliki ID yang valid.');
    }

    return { session, profile, tenant };
}

export function showTenantShellMessage(text, isError = true) {
    const message = document.getElementById('tenantPageMessage');
    if (!message) return;
    message.textContent = text;
    message.className = `mb-5 rounded-lg p-4 text-sm ${isError
        ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200'
        : 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-200'}`;
}

export { db };
