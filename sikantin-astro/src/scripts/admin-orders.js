import { db, requireAdmin, setEmptyRow, setMessage, clearMessage } from './admin-common.js';

const message = document.getElementById('message');
const statusFilter = document.getElementById('orderStatusFilter');
const tenantFilter = document.getElementById('orderTenantFilter');
const tenantList = document.getElementById('orderTenantList');
const realtimeStatus = document.getElementById('ordersRealtimeStatus');
const table = document.getElementById('adminOrdersTable');
const tenantsByOption = new Map();
let latestRequest = 0;
let refreshTimer;
let realtimeChannel;
let pageDisposed = false;

const statusesByFilter = {
    incoming: ['Menunggu Verifikasi', 'Menunggu'],
    processing: ['Diproses'],
    completed: ['Selesai'],
    cancelled: ['Dibatalkan'],
};
const currencyFormatter = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
});
const dateFormatter = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
});
const statusClasses = {
    'Menunggu Verifikasi': 'bg-amber-50 text-amber-700',
    Menunggu: 'bg-amber-50 text-amber-700',
    Diproses: 'bg-blue-50 text-blue-700',
    Selesai: 'bg-emerald-50 text-emerald-700',
    Dibatalkan: 'bg-rose-50 text-rose-700',
};

function setRealtimeMessage(text, isError = false) {
    realtimeStatus.textContent = text;
    realtimeStatus.className = `mt-4 text-xs ${isError ? 'text-rose-700' : 'text-slate-500'}`;
}

function getSelectedTenantId() {
    const value = tenantFilter.value.trim();
    if (!value || value.toLocaleLowerCase('id-ID') === 'semua tenant') return null;
    const tenantId = tenantsByOption.get(value.toLocaleLowerCase('id-ID'));
    if (!tenantId) throw new Error('Pilih tenant dari daftar saran, atau gunakan “Semua Tenant”.');
    return tenantId;
}

function appendTextCell(row, value, className = 'px-5 py-4 text-slate-700') {
    const cell = row.insertCell();
    cell.className = className;
    cell.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
    return cell;
}

function renderOrders(orders) {
    if (!orders.length) {
        setEmptyRow(table, 6, 'Tidak ada pesanan yang sesuai dengan filter.');
        return;
    }

    table.replaceChildren();
    orders.forEach((order) => {
        const row = table.insertRow();
        appendTextCell(row, order.created_at ? dateFormatter.format(new Date(order.created_at)) : '—');
        appendTextCell(row, `${order.nomor_pesanan || '—'} (${order.nomor_antrean || '—'})`);
        appendTextCell(row, order.nama_mahasiswa || 'Pembeli');

        const tenantRelation = Array.isArray(order.tenants) ? order.tenants[0] : order.tenants;
        appendTextCell(row, tenantRelation?.nama_tenant || 'Tenant tidak ditemukan');

        const amount = Number(order.total);
        appendTextCell(row, Number.isFinite(amount) ? currencyFormatter.format(amount) : '—');

        const statusCell = row.insertCell();
        statusCell.className = 'px-5 py-4';
        const badge = document.createElement('span');
        badge.className = `inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${statusClasses[order.status] || 'bg-slate-100 text-slate-700'}`;
        badge.textContent = order.status || '—';
        statusCell.append(badge);
    });
}

async function fetchOrders(statuses, tenantId) {
    const pageSize = 500;
    const orders = [];
    let offset = 0;

    while (true) {
        let query = db
            .from('orders')
            .select('id, nomor_pesanan, nomor_antrean, nama_mahasiswa, total, created_at, status, tenant_id, tenants(nama_tenant)')
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .range(offset, offset + pageSize - 1);
        if (statuses) query = query.in('status', statuses);
        if (tenantId) query = query.eq('tenant_id', tenantId);

        const { data, error } = await query;
        if (error) throw new Error(`Gagal memuat pesanan: ${error.message}`);
        orders.push(...data);
        if (data.length < pageSize) return orders;
        offset += pageSize;
    }
}

async function refreshOrders() {
    const requestId = ++latestRequest;
    try {
        const tenantId = getSelectedTenantId();
        const selectedStatuses = statusesByFilter[statusFilter.value] || null;
        clearMessage(message);
        const orders = await fetchOrders(selectedStatuses, tenantId);
        if (requestId !== latestRequest) return;
        renderOrders(orders);
    } catch (error) {
        if (requestId !== latestRequest) return;
        setEmptyRow(table, 6, 'Data pesanan tidak dapat ditampilkan.');
        setMessage(message, error.message, true);
    }
}

function scheduleRefresh() {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => {
        refreshOrders();
    }, 200);
}

function addTenantOptions(tenants) {
    const nameCounts = new Map();
    tenants.forEach((tenant) => {
        const key = tenant.nama_tenant.trim().toLocaleLowerCase('id-ID');
        nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
    });
    tenants.forEach((tenant) => {
        const name = tenant.nama_tenant.trim();
        const key = name.toLocaleLowerCase('id-ID');
        const optionValue = nameCounts.get(key) > 1 || key === 'semua tenant'
            ? `${name} (${tenant.id.slice(0, 8)})`
            : name;
        const option = document.createElement('option');
        option.value = optionValue;
        tenantList.append(option);
        tenantsByOption.set(optionValue.toLocaleLowerCase('id-ID'), tenant.id);
    });
}

function subscribeToOrders() {
    realtimeChannel = db
        .channel('admin-orders-monitor')
        .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'orders' },
            () => scheduleRefresh(),
        )
        .subscribe((status, error) => {
            if (pageDisposed) return;
            if (status === 'SUBSCRIBED') {
                setRealtimeMessage('Realtime aktif — daftar diperbarui saat pesanan berubah.');
                scheduleRefresh();
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                const detail = error?.message ? ` ${error.message}` : '';
                setRealtimeMessage(`Realtime gagal tersambung.${detail} Coba muat ulang halaman untuk mencoba kembali.`, true);
            } else if (status === 'CLOSED') {
                setRealtimeMessage('Koneksi realtime tertutup. Muat ulang halaman untuk menyambungkan kembali.', true);
            }
        });
}

async function initialize() {
    const adminUser = await requireAdmin(message);
    if (!adminUser) return;

    try {
        const { data: tenants, error } = await db.from('tenants').select('id, nama_tenant').order('nama_tenant');
        if (error) throw new Error(`Gagal memuat daftar tenant: ${error.message}`);
        addTenantOptions(tenants);

        statusFilter.addEventListener('change', refreshOrders);
        tenantFilter.addEventListener('change', refreshOrders);
        await refreshOrders();
        subscribeToOrders();
    } catch (error) {
        setEmptyRow(table, 6, 'Data pesanan tidak dapat ditampilkan.');
        setMessage(message, error.message, true);
        setRealtimeMessage('Realtime belum tersambung karena halaman gagal diinisialisasi.', true);
    }
}

window.addEventListener('pagehide', () => {
    pageDisposed = true;
    window.clearTimeout(refreshTimer);
    if (realtimeChannel) db.removeChannel(realtimeChannel);
});

initialize();
