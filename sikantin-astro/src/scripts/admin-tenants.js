import { formatTenantOperatingHours, isTenantOpenAt } from './tenant-operating-hours.js';
import {
    addButton,
    appendActionCell,
    appendCell,
    clearMessage,
    closeDialog,
    db,
    openDialog,
    populateSelect,
    removeImage,
    requireAdmin,
    setEmptyRow,
    setMessage,
    uploadImage,
    validateImage,
} from './admin-common.js';

const message = document.getElementById('message');
const tenantForm = document.getElementById('tenantForm');
let adminUser;
let profiles = [];
let tenants = [];

function renderTenants() {
    const table = document.getElementById('tenantsTable');
    if (!tenants.length) {
        setEmptyRow(table, 8, 'Belum ada data tenant.');
        return;
    }

    const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
    table.replaceChildren();
    tenants.forEach((tenant) => {
        const row = table.insertRow();
        appendCell(row, tenant.nama_tenant);
        appendCell(row, tenant.lokasi);
        appendCell(row, formatTenantOperatingHours(tenant));
        appendCell(row, tenant.no_telepon);
        const qrisCell = row.insertCell();
        qrisCell.className = 'px-5 py-4';
        if (tenant.qris_image_url) {
            const link = document.createElement('a');
            link.href = tenant.qris_image_url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = 'Lihat QRIS';
            link.className = 'font-bold text-blue-700 hover:underline';
            qrisCell.append(link);
        } else {
            qrisCell.textContent = '—';
        }
        const owner = profileById.get(tenant.pemilik_id);
        appendCell(row, owner?.nama || tenant.pemilik_id);
        const isOpen = isTenantOpenAt(tenant);
        const statusCell = appendCell(row, isOpen ? 'Buka' : 'Tutup', `px-5 py-4 font-bold ${isOpen ? 'text-emerald-700' : 'text-slate-500'}`);
        statusCell.dataset.tenantStatusId = tenant.id;
        appendActionCell(row, (actions) => {
            addButton(actions, 'Edit', () => openTenantEdit(tenant));
            addButton(actions, 'Hapus', () => deleteTenant(tenant), true);
        });
    });
}

async function loadTenants() {
    const [profilesResult, tenantsResult] = await Promise.all([
        db.from('profiles').select('id, nama, peran').order('nama'),
        db.from('tenants')
            .select('id, nama_tenant, lokasi, jam_operasional, jam_buka, jam_tutup, override_until, no_telepon, qris_image_url, pemilik_id, status_buka')
            .order('nama_tenant'),
    ]);

    const errors = [];
    if (profilesResult.error) errors.push(`Gagal memuat user: ${profilesResult.error.message}`);
    else profiles = profilesResult.data;
    if (tenantsResult.error) errors.push(`Gagal memuat tenant: ${tenantsResult.error.message}`);
    else tenants = tenantsResult.data;

    if (!tenantsResult.error) renderTenants();
    if (!profilesResult.error) {
        populateSelect(
            document.getElementById('tenantOwner'),
            profiles.filter((profile) => profile.peran === 'pemilik_tenant'),
            'Pilih pemilik',
            (profile) => profile.id,
            (profile) => profile.nama || profile.id
        );
    }
    if (errors.length) setMessage(message, errors.join(' '), true);
}

function formatTenantTimeInput(value) {
    const time = String(value || '').trim();
    const match = time.match(/^(([01]\d|2[0-3]):[0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/);
    return match ? match[1] : '';
}

function openTenantEdit(tenant) {
    tenantForm.reset();
    clearMessage(document.getElementById('tenantModalMessage'));
    document.getElementById('tenantId').value = tenant.id;
    document.getElementById('tenantModalTitle').textContent = 'Edit Tenant';
    document.getElementById('tenantName').value = tenant.nama_tenant || '';
    document.getElementById('tenantLocation').value = tenant.lokasi || '';
    document.getElementById('tenantHours').value = tenant.jam_operasional || '';
    document.getElementById('tenantOpenTime').value = formatTenantTimeInput(tenant.jam_buka);
    document.getElementById('tenantCloseTime').value = formatTenantTimeInput(tenant.jam_tutup);
    document.getElementById('tenantPhone').value = tenant.no_telepon || '';
    document.getElementById('tenantQrisHelp').textContent = tenant.qris_image_url
        ? 'QRIS sudah tersimpan. Pilih file baru jika ingin menggantinya.'
        : 'Format PNG, JPEG, atau WebP, maksimal 5 MB.';
    populateSelect(
        document.getElementById('tenantOwner'),
        profiles.filter((profile) => profile.peran === 'pemilik_tenant'),
        'Pilih pemilik',
        (profile) => profile.id,
        (profile) => profile.nama || profile.id,
        tenant.pemilik_id
    );
    if (tenant.pemilik_id && !profiles.some((profile) => profile.id === tenant.pemilik_id)) {
        document.getElementById('tenantOwner').add(new Option('Pemilik tidak ditemukan', tenant.pemilik_id));
        document.getElementById('tenantOwner').value = tenant.pemilik_id;
    }
    openDialog(document.getElementById('tenantModal'), document.getElementById('tenantName'));
}

async function deleteTenant(tenant) {
    if (!window.confirm(`Hapus tenant "${tenant.nama_tenant}"? Tenant yang masih dipakai menu atau transaksi tidak dapat dihapus.`)) return;
    const { error } = await db.from('tenants').delete().eq('id', tenant.id);
    if (error) {
        setMessage(message, `Tenant gagal dihapus: ${error.message}`, true);
        return;
    }
    const cleanupError = await removeImage('qris-images', tenant.qris_image_url);
    setMessage(message, cleanupError ? `Tenant terhapus, tetapi ${cleanupError.message}` : 'Tenant berhasil dihapus.', Boolean(cleanupError));
    await loadTenants();
}

document.querySelectorAll('[data-close-modal]').forEach((button) => {
    button.addEventListener('click', () => closeDialog(document.getElementById(button.dataset.closeModal)));
});
document.querySelectorAll('[role="dialog"]').forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) closeDialog(dialog);
    });
});
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        document.querySelectorAll('[role="dialog"]:not(.hidden)').forEach(closeDialog);
    }
});

tenantForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const values = new FormData(tenantForm);
    const id = String(values.get('id') || '');
    if (!id || !tenants.some((tenant) => tenant.id === id)) {
        setMessage(document.getElementById('tenantModalMessage'), 'Tenant tidak ditemukan. Muat ulang halaman dan coba lagi.', true);
        return;
    }
    const file = document.getElementById('tenantQris').files[0];
    const submitButton = document.getElementById('tenantSubmit');
    submitButton.disabled = true;
    let uploadedImage = null;
    try {
        validateImage(file);
        const fields = {
            nama_tenant: String(values.get('nama_tenant') || '').trim(),
            lokasi: String(values.get('lokasi') || '').trim(),
            no_telepon: String(values.get('no_telepon') || '').trim(),
            pemilik_id: String(values.get('pemilik_id') || '')
        };
        const jamBuka = String(values.get('jam_buka') || '').trim();
        const jamTutup = String(values.get('jam_tutup') || '').trim();
        if (Boolean(jamBuka) !== Boolean(jamTutup)) {
            throw new Error('Isi jam buka dan jam tutup, atau kosongkan keduanya.');
        }
        const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
        if ((jamBuka && !timePattern.test(jamBuka)) || (jamTutup && !timePattern.test(jamTutup))) {
            throw new Error('Jam harus menggunakan format 24 jam HH:mm, misalnya 07:00 atau 17:30.');
        }
        if (jamBuka && jamBuka === jamTutup) {
            throw new Error('Jam buka dan jam tutup tidak boleh sama.');
        }
        fields.jam_buka = jamBuka ? `${jamBuka}:00` : null;
        fields.jam_tutup = jamTutup ? `${jamTutup}:00` : null;
        fields.jam_operasional = jamBuka ? `${jamBuka} - ${jamTutup}` : '';
        fields.override_until = null;
        if (file) {
            uploadedImage = await uploadImage(adminUser, 'qris-images', id, file);
            fields.qris_image_url = uploadedImage.url;
        }
        const { error } = await db.from('tenants').update(fields).eq('id', id);
        if (error) throw new Error(`Tenant gagal diperbarui: ${error.message}`);
        const oldImage = tenants.find((tenant) => tenant.id === id)?.qris_image_url;
        const cleanupError = uploadedImage && oldImage ? await removeImage('qris-images', oldImage) : null;
        closeDialog(document.getElementById('tenantModal'));
        setMessage(message, cleanupError ? `Tenant tersimpan, tetapi ${cleanupError.message}` : 'Tenant berhasil diperbarui.', Boolean(cleanupError));
        await loadTenants();
    } catch (error) {
        const cleanupMessages = [];
        if (uploadedImage) {
            const { error: cleanupError } = await db.storage.from('qris-images').remove([uploadedImage.path]);
            if (cleanupError) cleanupMessages.push(`Gambar gagal dibersihkan: ${cleanupError.message}`);
        }
        setMessage(document.getElementById('tenantModalMessage'), [error.message, ...cleanupMessages].join(' '), true);
    } finally {
        submitButton.disabled = false;
    }
});

async function initialize() {
    adminUser = await requireAdmin(message);
    if (!adminUser) return;
    await loadTenants();
    window.setInterval(() => {
        tenants.forEach((tenant) => {
            const statusCell = document.querySelector(`[data-tenant-status-id="${CSS.escape(tenant.id)}"]`);
            if (!statusCell) return;
            const isOpen = isTenantOpenAt(tenant);
            statusCell.textContent = isOpen ? 'Buka' : 'Tutup';
            statusCell.className = `px-5 py-4 font-bold ${isOpen ? 'text-emerald-700' : 'text-slate-500'}`;
        });
    }, 30_000);
}

initialize();
