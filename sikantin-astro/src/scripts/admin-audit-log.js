import { clearMessage, db, requireAdmin, setMessage } from './admin-common.js';

const PAGE_SIZE = 50;
const pageMessage = document.getElementById('message');
const filterForm = document.getElementById('auditFilterForm');
const severityFilter = document.getElementById('auditSeverityFilter');
const actionFilter = document.getElementById('auditActionFilter');
const dateFromFilter = document.getElementById('auditDateFrom');
const dateToFilter = document.getElementById('auditDateTo');
const searchInput = document.getElementById('auditSearch');
const rowsContainer = document.getElementById('auditRows');
const realtimeStatus = document.getElementById('auditRealtimeStatus');
const paginationSummary = document.getElementById('auditPaginationSummary');
const previousButton = document.getElementById('auditPreviousPage');
const nextButton = document.getElementById('auditNextPage');
const resetButton = document.getElementById('auditResetFilters');

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'medium',
});

const severityClasses = {
    info: 'bg-blue-100 text-blue-800',
    warn: 'bg-amber-100 text-amber-800',
    high: 'bg-orange-100 text-orange-800',
    critical: 'bg-rose-100 text-rose-800',
};

let auditRows = [];
let totalCount = 0;
let offset = 0;
let requestSequence = 0;
let realtimeChannel;

function createTextElement(tagName, className, text) {
    const element = document.createElement(tagName);
    element.className = className;
    element.textContent = text;
    return element;
}

function appendCell(row, className, text) {
    const cell = document.createElement('td');
    cell.className = className;
    cell.textContent = text || '—';
    row.append(cell);
    return cell;
}

function getFilters() {
    const fromDate = dateFromFilter.value;
    const toDate = dateToFilter.value;
    let from = null;
    let to = null;

    if (fromDate) from = new Date(`${fromDate}T00:00:00+07:00`).toISOString();
    if (toDate) {
        const [year, month, day] = toDate.split('-').map(Number);
        const nextDay = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
        to = new Date(`${nextDay}T00:00:00+07:00`).toISOString();
    }

    return {
        severity: severityFilter.value || null,
        action: actionFilter.value || null,
        from,
        to,
        search: searchInput.value.trim().slice(0, 200) || null,
    };
}

function matchesCurrentFilters(log) {
    const filters = getFilters();
    if (filters.severity && log.severity !== filters.severity) return false;
    if (filters.action && log.action !== filters.action) return false;

    const createdAt = new Date(log.created_at).getTime();
    if (filters.from && createdAt < new Date(filters.from).getTime()) return false;
    if (filters.to && createdAt >= new Date(filters.to).getTime()) return false;
    if (filters.search) {
        const searchable = [
            log.action,
            log.table_name,
            JSON.stringify(log.metadata || {}),
        ].join(' ').toLocaleLowerCase();
        if (!searchable.includes(filters.search.toLocaleLowerCase())) return false;
    }
    return true;
}

function renderRows() {
    rowsContainer.replaceChildren();
    if (auditRows.length === 0) {
        const row = document.createElement('tr');
        const cell = createTextElement('td', 'px-4 py-8 text-center text-slate-500', 'Tidak ada audit log yang sesuai filter.');
        cell.colSpan = 8;
        row.append(cell);
        rowsContainer.append(row);
    } else {
        auditRows.forEach((log) => {
            const row = document.createElement('tr');
            row.className = 'align-top hover:bg-slate-50';
            appendCell(row, 'whitespace-nowrap px-4 py-3 text-xs text-slate-600', dateFormatter.format(new Date(log.created_at)));
            appendCell(row, 'px-4 py-3 text-xs font-semibold text-slate-700', log.actor_role || '—');
            appendCell(row, 'max-w-64 break-words px-4 py-3 font-bold text-slate-900', log.action);

            const severityCell = document.createElement('td');
            severityCell.className = 'px-4 py-3';
            const severityBadge = createTextElement(
                'span',
                `rounded-full px-2.5 py-1 text-xs font-bold ${severityClasses[log.severity] || 'bg-slate-100 text-slate-700'}`,
                log.severity || '—',
            );
            severityCell.append(severityBadge);
            row.append(severityCell);

            appendCell(row, 'max-w-48 break-words px-4 py-3 text-xs text-slate-600', log.table_name);
            appendCell(row, 'max-w-52 break-all px-4 py-3 font-mono text-[11px] text-slate-600', log.user_id);

            const metadataCell = document.createElement('td');
            metadataCell.className = 'max-w-72 px-4 py-3';
            const details = document.createElement('details');
            details.className = 'max-w-72';
            const summary = createTextElement('summary', 'cursor-pointer text-xs font-semibold text-blue-700', 'Lihat metadata');
            const pre = createTextElement(
                'pre',
                'mt-2 max-h-64 max-w-full overflow-auto whitespace-pre-wrap break-all rounded-lg bg-slate-50 p-2 text-[11px] text-slate-700',
                JSON.stringify(log.metadata || {}, null, 2),
            );
            details.append(summary, pre);
            metadataCell.append(details);
            row.append(metadataCell);

            const userAgentCell = document.createElement('td');
            userAgentCell.className = 'max-w-56 px-4 py-3 text-xs text-slate-600';
            userAgentCell.title = log.user_agent || '';
            userAgentCell.textContent = log.user_agent
                ? `${log.user_agent.slice(0, 64)}${log.user_agent.length > 64 ? '…' : ''}`
                : '—';
            row.append(userAgentCell);

            rowsContainer.append(row);
        });
    }

    const first = totalCount === 0 ? 0 : offset + 1;
    const last = Math.min(offset + auditRows.length, totalCount);
    paginationSummary.textContent = `Menampilkan ${first}–${last} dari ${totalCount} peristiwa`;
    previousButton.disabled = offset === 0;
    nextButton.disabled = offset + PAGE_SIZE >= totalCount;
}

async function loadAuditLogs() {
    const sequence = ++requestSequence;
    const filters = getFilters();
    paginationSummary.textContent = 'Memuat audit log...';
    const { data, error } = await db.rpc('admin_search_security_audit_logs', {
        p_severity: filters.severity,
        p_action: filters.action,
        p_from: filters.from,
        p_to: filters.to,
        p_search: filters.search,
        p_limit: PAGE_SIZE,
        p_offset: offset,
    });
    if (sequence !== requestSequence) return;
    if (error) {
        setMessage(pageMessage, `Gagal memuat audit log: ${error.message}`, true);
        return;
    }

    clearMessage(pageMessage);
    auditRows = Array.isArray(data) ? data : [];
    totalCount = Number(auditRows[0]?.total_count || 0);
    auditRows = auditRows.map(({ total_count, ...log }) => log);
    renderRows();
}

function setRealtimeStatus(text, isError = false) {
    realtimeStatus.textContent = text;
    realtimeStatus.className = `text-xs ${isError ? 'text-rose-600' : 'text-slate-500'}`;
}

function subscribeToAuditLogs() {
    realtimeChannel = db
        .channel('admin-security-audit-logs')
        .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'security_audit_logs' },
            ({ new: log }) => {
                if (!matchesCurrentFilters(log)) return;
                const alreadyListed = auditRows.some((item) => item.id === log.id);
                auditRows = [log, ...auditRows.filter((item) => item.id !== log.id)].slice(0, PAGE_SIZE);
                if (!alreadyListed) totalCount += 1;
                renderRows();
            },
        )
        .subscribe((status) => {
            if (status === 'SUBSCRIBED') setRealtimeStatus('Realtime aktif');
            else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                setRealtimeStatus('Realtime tidak tersedia; muat ulang untuk data terbaru.', true);
            }
        });
}

filterForm.addEventListener('submit', (event) => {
    event.preventDefault();
    offset = 0;
    void loadAuditLogs();
});

resetButton.addEventListener('click', () => {
    filterForm.reset();
    offset = 0;
    void loadAuditLogs();
});

previousButton.addEventListener('click', () => {
    offset = Math.max(0, offset - PAGE_SIZE);
    void loadAuditLogs();
});

nextButton.addEventListener('click', () => {
    if (offset + PAGE_SIZE < totalCount) {
        offset += PAGE_SIZE;
        void loadAuditLogs();
    }
});

let searchTimer;
searchInput.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
        offset = 0;
        void loadAuditLogs();
    }, 350);
});

const adminUser = await requireAdmin(pageMessage);
if (adminUser) {
    await loadAuditLogs();
    subscribeToAuditLogs();
}

window.addEventListener('pagehide', () => {
    window.clearTimeout(searchTimer);
    if (realtimeChannel) void db.removeChannel(realtimeChannel);
});
