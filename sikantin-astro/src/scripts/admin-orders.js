import { db, requireAdmin, setEmptyRow, setMessage } from './admin-common.js';

const message = document.getElementById('message');
const table = document.getElementById('adminOrdersTable');
const statusNames = table.dataset.orderStatuses.split('|');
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

function appendTextCell(row, value, className = 'px-5 py-4 text-slate-700') {
    const cell = row.insertCell();
    cell.className = className;
    cell.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
    return cell;
}

function renderOrders(orders) {
    if (orders.length === 0) {
        setEmptyRow(table, 6, 'Belum ada pesanan pada status ini.');
        return;
    }

    table.replaceChildren();
    orders.forEach((order) => {
        const row = table.insertRow();
        const orderNumber = order.nomor_pesanan || '—';
        const queueNumber = order.nomor_antrean || '—';
        appendTextCell(row, `${orderNumber} / ${queueNumber}`);
        appendTextCell(row, order.nama_mahasiswa || 'Pembeli');

        const tenantRelation = Array.isArray(order.tenants) ? order.tenants[0] : order.tenants;
        appendTextCell(row, tenantRelation?.nama_tenant || 'Tenant tidak ditemukan');

        const amount = Number(order.total);
        appendTextCell(
            row,
            Number.isFinite(amount) ? currencyFormatter.format(amount) : '—',
        );
        appendTextCell(row, order.created_at ? dateFormatter.format(new Date(order.created_at)) : '—');

        const statusCell = row.insertCell();
        statusCell.className = 'px-5 py-4';
        const badge = document.createElement('span');
        badge.className = `inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${statusClasses[order.status] || 'bg-slate-100 text-slate-700'}`;
        badge.textContent = order.status;
        statusCell.append(badge);
    });
}

async function fetchOrders() {
    const pageSize = 500;
    const orders = [];
    let offset = 0;

    while (true) {
        const { data, error } = await db
            .from('orders')
            .select('id, nomor_pesanan, nomor_antrean, nama_mahasiswa, total, created_at, status, tenants(nama_tenant)')
            .in('status', statusNames)
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .range(offset, offset + pageSize - 1);
        if (error) throw new Error(`Gagal memuat pesanan: ${error.message}`);

        orders.push(...data);
        if (data.length < pageSize) return orders;
        offset += pageSize;
    }
}

async function initialize() {
    const adminUser = await requireAdmin(message);
    if (!adminUser) return;

    try {
        const orders = await fetchOrders();
        renderOrders(orders);
    } catch (error) {
        setEmptyRow(table, 6, 'Data pesanan tidak dapat ditampilkan.');
        setMessage(message, error.message, true);
    }
}

initialize();
