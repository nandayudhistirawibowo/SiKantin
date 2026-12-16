import { db, requireAdmin, setMessage, clearMessage } from './admin-common.js';

const pageMessage = document.getElementById('message');
const categoryFilter = document.getElementById('complaintCategoryFilter');
const complaintList = document.getElementById('complaintList');
const listPanel = document.getElementById('complaintListPanel');
const detailPanel = document.getElementById('complaintDetailPanel');
const detailTitle = document.getElementById('complaintDetailTitle');
const detailMeta = document.getElementById('complaintDetailMeta');
const detailContent = document.getElementById('complaintDetailContent');
const statusBadge = document.getElementById('complaintStatusBadge');
const deleteComplaintButton = document.createElement('button');
const replySection = document.getElementById('complaintReplySection');
const repliesContainer = document.getElementById('complaintReplies');
const replyForm = document.getElementById('complaintReplyForm');
const replyInput = document.getElementById('complaintReplyInput');
const replyButton = document.getElementById('sendComplaintReplyButton');
const newComplaintBadge = document.getElementById('newComplaintBadge');
const dateFormatter = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
});

const statusClasses = {
    Baru: 'bg-rose-100 text-rose-700',
    Diproses: 'bg-amber-100 text-amber-800',
    Selesai: 'bg-emerald-100 text-emerald-700',
};

let adminUser;
let complaints = [];
let selectedComplaintId = null;
let realtimeChannel;
let refreshTimer;
let detailRequest = 0;
let pageDisposed = false;
const unreadComplaintIds = new Set();

deleteComplaintButton.type = 'button';
deleteComplaintButton.className = 'min-h-11 rounded-lg border border-rose-500/50 px-3 py-2 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50';
deleteComplaintButton.textContent = 'Hapus Keluhan';
detailTitle.parentElement.parentElement.append(deleteComplaintButton);

function updateUnreadBadge() {
    if (unreadComplaintIds.size === 0) {
        newComplaintBadge.textContent = '';
        newComplaintBadge.classList.add('hidden');
        return;
    }
    newComplaintBadge.textContent = `${unreadComplaintIds.size} keluhan baru`;
    newComplaintBadge.classList.remove('hidden');
}

function complaintSender(complaint) {
    if (complaint.user_id) return complaint.profileName || 'Mahasiswa';
    return complaint.nama_guest || 'Akun dihapus';
}

function createTextElement(tagName, className, text) {
    const element = document.createElement(tagName);
    element.className = className;
    element.textContent = text;
    return element;
}

function filteredComplaints() {
    const category = categoryFilter.value;
    return category
        ? complaints.filter((complaint) => complaint.kategori === category)
        : complaints;
}

function renderComplaintList() {
    const visibleComplaints = filteredComplaints();
    complaintList.replaceChildren();
    if (visibleComplaints.length === 0) {
        complaintList.append(
            createTextElement('p', 'rounded-lg px-3 py-5 text-sm text-slate-500', 'Tidak ada keluhan pada kategori ini.'),
        );
        return;
    }

    visibleComplaints.forEach((complaint) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `block w-full rounded-xl border p-3 text-left transition hover:border-blue-300 hover:bg-blue-50 ${
            complaint.id === selectedComplaintId
                ? 'border-blue-300 bg-blue-50'
                : 'border-slate-200 bg-white'
        }`;
        button.setAttribute('aria-pressed', String(complaint.id === selectedComplaintId));
        button.addEventListener('click', () => openComplaint(complaint.id));

        const topLine = document.createElement('div');
        topLine.className = 'flex items-start justify-between gap-2';
        topLine.append(createTextElement('span', 'min-w-0 truncate text-sm font-extrabold text-slate-900', complaintSender(complaint)));

        const category = createTextElement('span', 'shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600', complaint.kategori);
        topLine.append(category);
        if (unreadComplaintIds.has(complaint.id)) {
            const unreadDot = createTextElement('span', 'h-2.5 w-2.5 shrink-0 rounded-full bg-rose-600', '');
            unreadDot.setAttribute('aria-label', 'Keluhan baru belum dibuka');
            topLine.append(unreadDot);
        }

        button.append(topLine);
        button.append(createTextElement('span', 'mt-2 block truncate text-sm font-bold text-slate-800', complaint.subjek));
        button.append(createTextElement(
            'span',
            'mt-1 block text-xs text-slate-500',
            dateFormatter.format(new Date(complaint.created_at)),
        ));
        complaintList.append(button);
    });
}

function renderReplies(replies) {
    repliesContainer.replaceChildren();
    if (!replies.length) {
        repliesContainer.append(
            createTextElement('p', 'text-sm text-slate-500', 'Belum ada balasan.'),
        );
        return;
    }

    replies.forEach((reply) => {
        const article = document.createElement('article');
        article.className = 'rounded-lg border border-blue-100 bg-blue-50/60 p-3';
        const header = document.createElement('div');
        header.className = 'flex flex-wrap items-center justify-between gap-2';
        header.append(createTextElement('span', 'text-xs font-extrabold text-blue-900', 'Admin'));
        header.append(createTextElement('time', 'text-xs text-slate-500', dateFormatter.format(new Date(reply.created_at))));
        article.append(header);
        article.append(createTextElement('p', 'mt-2 whitespace-pre-wrap break-words text-sm text-slate-700', reply.pesan));
        repliesContainer.append(article);
    });
}

async function loadReplies(complaintId, requestId) {
    const { data, error } = await db
        .from('complaint_replies')
        .select('id, admin_id, pesan, created_at')
        .eq('complaint_id', complaintId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true });
    if (error) throw new Error(`Gagal memuat balasan: ${error.message}`);
    if (requestId === detailRequest && selectedComplaintId === complaintId) renderReplies(data);
}

async function openComplaint(complaintId) {
    const complaint = complaints.find((item) => item.id === complaintId);
    if (!complaint) return;

    selectedComplaintId = complaintId;
    unreadComplaintIds.delete(complaintId);
    updateUnreadBadge();
    renderComplaintList();
    detailPanel.classList.remove('hidden');
    listPanel.classList.add('hidden');

    const requestId = ++detailRequest;
    detailTitle.textContent = complaint.subjek;
    detailMeta.textContent = `${complaintSender(complaint)} · ${complaint.kategori} · ${dateFormatter.format(new Date(complaint.created_at))}`;
    statusBadge.textContent = complaint.status;
    statusBadge.className = `shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${statusClasses[complaint.status] || 'bg-slate-100 text-slate-700'}`;
    statusBadge.classList.remove('hidden');

    detailContent.replaceChildren();
    detailContent.append(createTextElement(
        'p',
        'whitespace-pre-wrap break-words text-sm leading-6 text-slate-700',
        complaint.pesan,
    ));
    replySection.classList.remove('hidden');
    repliesContainer.replaceChildren(createTextElement('p', 'text-sm text-slate-500', 'Memuat balasan...'));
    clearMessage(pageMessage);

    try {
        await loadReplies(complaint.id, requestId);
    } catch (error) {
        if (requestId === detailRequest) {
            repliesContainer.replaceChildren();
            setMessage(pageMessage, error.message, true);
        }
    }
}

function resetComplaintDetail() {
    selectedComplaintId = null;
    detailRequest += 1;
    detailTitle.textContent = 'Detail Keluhan';
    detailMeta.textContent = 'Pilih keluhan dari daftar.';
    statusBadge.classList.add('hidden');
    detailContent.replaceChildren(createTextElement('p', 'text-sm text-slate-500', 'Detail keluhan akan ditampilkan di sini.'));
    repliesContainer.replaceChildren();
    replyInput.value = '';
    replySection.classList.add('hidden');
    detailPanel.classList.add('hidden');
    listPanel.classList.remove('hidden');
    renderComplaintList();
}

async function fetchComplaints() {
    const pageSize = 500;
    const items = [];
    let offset = 0;

    while (true) {
        const { data, error } = await db
            .from('complaints')
            .select('id, user_id, nama_guest, kategori, subjek, pesan, status, created_at')
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .range(offset, offset + pageSize - 1);
        if (error) throw new Error(`Gagal memuat inbox keluhan: ${error.message}`);
        items.push(...data);
        if (data.length < pageSize) break;
        offset += pageSize;
    }

    const userIds = [...new Set(items.map((item) => item.user_id).filter(Boolean))];
    let profileNames = new Map();
    if (userIds.length) {
        const { data: profiles, error } = await db
            .from('profiles')
            .select('id, nama')
            .in('id', userIds);
        if (error) throw new Error(`Gagal memuat nama pengirim: ${error.message}`);
        profileNames = new Map(profiles.map((profile) => [profile.id, profile.nama]));
    }

    return items.map((item) => ({
        ...item,
        profileName: item.user_id ? profileNames.get(item.user_id) : null,
    }));
}

async function refreshComplaints() {
    try {
        const loadedComplaints = await fetchComplaints();
        if (pageDisposed) return;
        complaints = loadedComplaints;
        const selectedStillExists = complaints.some((item) => item.id === selectedComplaintId);
        const selectedVisible = filteredComplaints().some((item) => item.id === selectedComplaintId);
        if (selectedComplaintId && (!selectedStillExists || !selectedVisible)) {
            resetComplaintDetail();
        } else {
            renderComplaintList();
            if (selectedComplaintId) {
                const selected = complaints.find((item) => item.id === selectedComplaintId);
                if (selected) {
                    detailMeta.textContent = `${complaintSender(selected)} · ${selected.kategori} · ${dateFormatter.format(new Date(selected.created_at))}`;
                    statusBadge.textContent = selected.status;
                    statusBadge.className = `shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${statusClasses[selected.status] || 'bg-slate-100 text-slate-700'}`;
                }
            }
        }
        updateUnreadBadge();
        clearMessage(pageMessage);
    } catch (error) {
        if (pageDisposed) return;
        setMessage(pageMessage, error.message, true);
    }
}

function scheduleRefresh(newComplaintId = null) {
    if (newComplaintId) unreadComplaintIds.add(newComplaintId);
    updateUnreadBadge();
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(refreshComplaints, 150);
}

function subscribeToComplaints() {
    realtimeChannel = db
        .channel('admin-complaints-inbox')
        .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'complaints' },
            (payload) => {
                if (payload.eventType === 'INSERT' && payload.new?.id) {
                    scheduleRefresh(payload.new.id);
                    return;
                }
                if (payload.eventType === 'DELETE' && payload.old?.id) {
                    unreadComplaintIds.delete(payload.old.id);
                    if (selectedComplaintId === payload.old.id) resetComplaintDetail();
                }
                scheduleRefresh();
            },
        )
        .subscribe((status, error) => {
            if (pageDisposed) return;
            if (status === 'SUBSCRIBED') {
                setRealtimeMessage('Realtime aktif — keluhan baru akan muncul otomatis.');
                scheduleRefresh();
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                const detail = error?.message ? ` ${error.message}` : '';
                setRealtimeMessage(`Realtime gagal tersambung.${detail}`, true);
            } else if (status === 'CLOSED') {
                setRealtimeMessage('Koneksi realtime tertutup. Muat ulang halaman untuk mencoba kembali.', true);
            }
        });
}

function setRealtimeMessage(text, isError = false) {
    const element = document.getElementById('complaintsRealtimeStatus');
    if (!element) return;
    element.textContent = text;
    element.className = `mt-4 text-xs ${isError ? 'text-rose-700' : 'text-slate-500'}`;
}

categoryFilter.addEventListener('change', () => {
    if (selectedComplaintId && !filteredComplaints().some((item) => item.id === selectedComplaintId)) {
        resetComplaintDetail();
    } else {
        renderComplaintList();
    }
});

document.getElementById('backToComplaintList').addEventListener('click', () => {
    detailPanel.classList.add('hidden');
    listPanel.classList.remove('hidden');
});

deleteComplaintButton.addEventListener('click', async () => {
    if (!adminUser || !selectedComplaintId) return;
    if (!window.confirm('Hapus keluhan ini? Balasan yang sudah dikirim juga akan dihapus. Tindakan ini tidak bisa dibatalkan.')) return;

    const complaintId = selectedComplaintId;
    deleteComplaintButton.disabled = true;
    try {
        const { error } = await db.from('complaints').delete().eq('id', complaintId);
        if (error) {
            setMessage(pageMessage, `Keluhan gagal dihapus: ${error.message}`, true);
            return;
        }

        resetComplaintDetail();
        scheduleRefresh();
        setMessage(pageMessage, 'Keluhan berhasil dihapus.', false);
    } catch (error) {
        setMessage(pageMessage, `Keluhan gagal dihapus: ${error.message}`, true);
    } finally {
        deleteComplaintButton.disabled = false;
    }
});

replyForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!adminUser || !selectedComplaintId) return;

    const pesan = replyInput.value.trim();
    if (!pesan) {
        setMessage(pageMessage, 'Isi balasan sebelum mengirim.', true);
        return;
    }

    replyButton.disabled = true;
    replyInput.disabled = true;
    const repliedComplaintId = selectedComplaintId;
    const requestId = detailRequest;
    try {
        const { error } = await db.from('complaint_replies').insert({
            complaint_id: repliedComplaintId,
            admin_id: adminUser.id,
            pesan,
        });
        if (error) throw new Error(`Balasan gagal disimpan: ${error.message}`);

        replyInput.value = '';
        try {
            await loadReplies(repliedComplaintId, requestId);
            setMessage(pageMessage, 'Balasan berhasil disimpan di inbox.', false);
        } catch (error) {
            setMessage(pageMessage, `Balasan berhasil disimpan, tetapi riwayat balasan gagal dimuat: ${error.message}`, true);
        }
    } catch (error) {
        setMessage(pageMessage, error.message, true);
    } finally {
        replyButton.disabled = false;
        replyInput.disabled = false;
    }
});

window.addEventListener('pagehide', () => {
    pageDisposed = true;
    window.clearTimeout(refreshTimer);
    if (realtimeChannel) db.removeChannel(realtimeChannel);
});

async function initialize() {
    adminUser = await requireAdmin(pageMessage);
    if (!adminUser) return;

    try {
        await refreshComplaints();
        subscribeToComplaints();
    } catch (error) {
        complaintList.replaceChildren(
            createTextElement('p', 'rounded-lg px-3 py-5 text-sm text-slate-500', 'Inbox keluhan tidak dapat dimuat.'),
        );
        setMessage(pageMessage, error.message, true);
        setRealtimeMessage('Realtime belum tersambung karena inbox gagal dimuat.', true);
    }
}

initialize();
