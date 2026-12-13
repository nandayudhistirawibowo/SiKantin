import { db, requireAdmin, setEmptyRow, setMessage, clearMessage } from './admin-common.js';

const pageMessage = document.getElementById('message');
const timeFilter = document.getElementById('filterTime');
const tenantFilter = document.getElementById('filterTenant');
const tenantList = document.getElementById('tenantList');
const summaryTable = document.getElementById('reportSummaryTable');
const detailTable = document.getElementById('reportTable');
const downloadButton = document.getElementById('downloadReportBtn');
const tenantsByOption = new Map();
let latestRequest = 0;

const currencyFormatter = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
});
const dateFormatter = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
});

function jakartaDateKey(value) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(value);
    const values = Object.fromEntries(parts.map(({ type, value: partValue }) => [type, partValue]));
    return `${values.year}-${values.month}-${values.day}`;
}

function shiftDateKey(dateKey, days) {
    const [year, month, day] = dateKey.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function monthStartKey(year, monthIndex) {
    return new Date(Date.UTC(year, monthIndex, 1)).toISOString().slice(0, 10);
}

function getDateRange(filterValue) {
    const today = jakartaDateKey(new Date());
    if (filterValue === 'all') return null;
    if (filterValue === 'today') {
        return { start: today, end: shiftDateKey(today, 1) };
    }
    if (filterValue === 'yesterday') {
        const yesterday = shiftDateKey(today, -1);
        return { start: yesterday, end: today };
    }
    if (filterValue === 'last-week') {
        const [year, month, day] = today.split('-').map(Number);
        const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
        const daysFromMonday = (weekday + 6) % 7;
        const thisMonday = shiftDateKey(today, -daysFromMonday);
        return { start: shiftDateKey(thisMonday, -7), end: thisMonday };
    }
    if (filterValue === 'last-month') {
        const [year, month] = today.split('-').map(Number);
        const thisMonth = monthStartKey(year, month - 1);
        const previousMonthDate = new Date(Date.UTC(year, month - 2, 1));
        const previousMonth = monthStartKey(previousMonthDate.getUTCFullYear(), previousMonthDate.getUTCMonth());
        return { start: previousMonth, end: thisMonth };
    }
    if (filterValue === 'last-year') {
        const year = Number(today.slice(0, 4));
        return { start: `${year - 1}-01-01`, end: `${year}-01-01` };
    }
    throw new Error('Filter waktu tidak dikenal.');
}

function getTenantIds() {
    const value = tenantFilter.value.trim();
    if (!value || value.toLocaleLowerCase('id-ID') === 'semua tenant'.toLocaleLowerCase('id-ID')) {
        return null;
    }
    const tenantId = tenantsByOption.get(value.toLocaleLowerCase('id-ID'));
    if (!tenantId) {
        throw new Error('Pilih tenant dari daftar saran, atau gunakan “Semua Tenant”.');
    }
    return [tenantId];
}

function formatWibDate(timestamp) {
    return dateFormatter.format(new Date(timestamp));
}

function boundaryTimestamp(dateKey) {
    return `${dateKey}T00:00:00+07:00`;
}

async function fetchCompletedOrders(dateRange, tenantIds) {
    const pageSize = 500;
    const orders = [];
    let offset = 0;

    while (true) {
        let query = db
            .from('orders')
            .select('id, created_at, tenant_id, nomor_antrean, total, tenants(nama_tenant)')
            .eq('status', 'Selesai')
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .range(offset, offset + pageSize - 1);

        if (dateRange) {
            query = query
                .gte('created_at', boundaryTimestamp(dateRange.start))
                .lt('created_at', boundaryTimestamp(dateRange.end));
        }
        if (tenantIds) query = query.in('tenant_id', tenantIds);

        const { data, error } = await query;
        if (error) throw new Error(`Gagal memuat laporan: ${error.message}`);
        orders.push(...data);
        if (data.length < pageSize) break;
        offset += pageSize;
    }

    return orders;
}

function renderReport(orders) {
    document.getElementById('orderCount').textContent = String(orders.length);
    const totalRevenue = orders.reduce((sum, order) => {
        const amount = Number(order.total);
        if (!Number.isFinite(amount)) throw new Error('Ada total pesanan yang tidak valid pada data laporan.');
        return sum + amount;
    }, 0);
    document.getElementById('totalRevenue').textContent = currencyFormatter.format(totalRevenue);

    summaryTable.replaceChildren();
    detailTable.replaceChildren();
    if (orders.length === 0) {
        setEmptyRow(summaryTable, 4, 'Tidak ada pesanan selesai pada filter ini.');
        setEmptyRow(detailTable, 4, 'Tidak ada pesanan selesai pada filter ini.');
        return;
    }

    const grouped = new Map();
    orders.forEach((order) => {
        const relation = Array.isArray(order.tenants) ? order.tenants[0] : order.tenants;
        const tenantName = relation?.nama_tenant || 'Tenant tidak ditemukan';
        const dateKey = jakartaDateKey(new Date(order.created_at));
        const groupKey = `${dateKey}|${order.tenant_id}`;
        const amount = Number(order.total);
        const current = grouped.get(groupKey);
        if (current) {
            current.orderCount += 1;
            current.revenue += amount;
        } else {
            grouped.set(groupKey, { dateKey, tenantName, orderCount: 1, revenue: amount });
        }

        const row = detailTable.insertRow();
        row.dataset.reportRow = 'true';
        [formatWibDate(order.created_at), tenantName, order.nomor_antrean || '—', currencyFormatter.format(amount)]
            .forEach((value) => {
                const cell = row.insertCell();
                cell.className = 'px-5 py-4 text-slate-700';
                cell.textContent = value;
            });
    });

    [...grouped.values()].forEach((item) => {
        const row = summaryTable.insertRow();
        [
            formatWibDate(`${item.dateKey}T12:00:00+07:00`),
            item.tenantName,
            String(item.orderCount),
            currencyFormatter.format(item.revenue),
        ].forEach((value) => {
            const cell = row.insertCell();
            cell.className = 'px-5 py-4 text-slate-700';
            cell.textContent = value;
        });
    });
}

function exportVisibleDetails() {
    const headers = [...document.querySelectorAll('#reportTable thead th')]
        .map((cell) => cell.textContent.trim());
    const rows = [...detailTable.querySelectorAll('tr[data-report-row]')]
        .map((row) => [...row.cells].map((cell) => cell.textContent.trim()));
    const csvValue = (value) => {
        const text = String(value);
        const safeText = /^[\t\r\n ]*[=+\-@]/.test(text) ? `'${text}` : text;
        return `"${safeText.replace(/"/g, '""')}"`;
    };
    const csv = [headers, ...rows].map((row) => row.map(csvValue).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Laporan_SiKantin_${jakartaDateKey(new Date())}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function refreshReport() {
    const requestId = ++latestRequest;
    downloadButton.disabled = true;
    try {
        const tenantIds = getTenantIds();
        const range = getDateRange(timeFilter.value);
        pageMessage.textContent = 'Memuat laporan...';
        pageMessage.className = 'rounded-lg bg-blue-50 p-3 text-sm text-blue-700';
        const orders = await fetchCompletedOrders(range, tenantIds);
        if (requestId !== latestRequest) return;
        renderReport(orders);
        clearMessage(pageMessage);
    } catch (error) {
        if (requestId !== latestRequest) return;
        setEmptyRow(summaryTable, 4, 'Data laporan tidak dapat ditampilkan.');
        setEmptyRow(detailTable, 4, 'Data laporan tidak dapat ditampilkan.');
        document.getElementById('orderCount').textContent = '—';
        document.getElementById('totalRevenue').textContent = '—';
        setMessage(pageMessage, error.message, true);
    } finally {
        if (requestId === latestRequest) downloadButton.disabled = false;
    }
}

async function initialize() {
    try {
        const adminUser = await requireAdmin(pageMessage);
        if (!adminUser) return;

        const { data, error } = await db.from('tenants').select('id, nama_tenant').order('nama_tenant');
        if (error) throw new Error(`Gagal memuat daftar tenant: ${error.message}`);

        const nameCounts = new Map();
        data.forEach((tenant) => {
            const key = tenant.nama_tenant.trim().toLocaleLowerCase('id-ID');
            nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
        });
        data.forEach((tenant) => {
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

        timeFilter.addEventListener('change', refreshReport);
        tenantFilter.addEventListener('change', refreshReport);
        downloadButton.addEventListener('click', exportVisibleDetails);
        await refreshReport();
    } catch (error) {
        setEmptyRow(summaryTable, 4, 'Data laporan tidak dapat ditampilkan.');
        setEmptyRow(detailTable, 4, 'Data laporan tidak dapat ditampilkan.');
        setMessage(pageMessage, error.message, true);
    }
}

initialize();
