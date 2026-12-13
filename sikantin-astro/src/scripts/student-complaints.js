import { db } from './supabase.js';

const form = document.getElementById('studentComplaintForm');
const formMessage = document.getElementById('studentComplaintFormMessage');
const submitButton = document.getElementById('studentComplaintSubmit');
const complaintList = document.getElementById('studentComplaintList');
const detailTitle = document.getElementById('studentComplaintDetailTitle');
const detailMeta = document.getElementById('studentComplaintDetailMeta');
const detail = document.getElementById('studentComplaintDetail');
const unreadBadge = document.getElementById('studentComplaintUnreadBadge');
const realtimeStatus = document.getElementById('studentComplaintRealtimeStatus');
const pageMessage = document.getElementById('studentShellMessage');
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

let studentUser;
let complaints = [];
let selectedComplaintId;
let realtimeChannel;
let refreshTimer;
let detailRequest = 0;
let disposed = false;
const unreadComplaintIds = new Set();

function createTextElement(tagName, className, text) {
    const element = document.createElement(tagName);
    element.className = className;
    element.textContent = text;
    return element;
}

function showPageMessage(text, isError = true) {
    pageMessage.textContent = text;
    pageMessage.className = `mb-5 rounded-xl border p-4 text-sm ${
        isError
            ? 'border-rose-200 bg-rose-50 text-rose-700'
            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
    }`;
}

function showFormMessage(text, isError) {
    formMessage.textContent = text;
    formMessage.className = `rounded-lg p-3 text-sm sm:col-span-2 ${
        isError ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'
    }`;
}

function setRealtimeMessage(text, isError = false) {
    realtimeStatus.textContent = text;
    realtimeStatus.className = `mt-4 text-xs ${isError ? 'text-rose-700' : 'text-slate-500'}`;
}

function updateUnreadBadge() {
    if (unreadComplaintIds.size === 0) {
        unreadBadge.textContent = '';
        unreadBadge.classList.add('hidden');
        return;
    }
    unreadBadge.textContent = `${unreadComplaintIds.size} balasan baru`;
    unreadBadge.classList.remove('hidden');
}

function renderComplaintList() {
    complaintList.replaceChildren();
    if (complaints.length === 0) {
        complaintList.append(
            createTextElement('p', 'rounded-lg px-3 py-5 text-sm text-slate-500', 'Anda belum mengirim laporan.'),
        );
        return;
    }

    complaints.forEach((complaint) => {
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
        topLine.append(createTextElement('span', 'min-w-0 truncate text-sm font-extrabold text-slate-900', complaint.subjek));
        const status = createTextElement(
            'span',
            `shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${statusClasses[complaint.status] || 'bg-slate-100 text-slate-700'}`,
            complaint.status,
        );
        topLine.append(status);
        if (unreadComplaintIds.has(complaint.id)) {
            const dot = createTextElement('span', 'h-2.5 w-2.5 shrink-0 rounded-full bg-rose-600', '');
            dot.setAttribute('aria-label', 'Balasan baru');
            topLine.append(dot);
        }

        button.append(topLine);
        button.append(createTextElement('span', 'mt-2 block text-xs text-slate-500', complaint.kategori));
        button.append(createTextElement('time', 'mt-1 block text-xs text-slate-500', dateFormatter.format(new Date(complaint.created_at))));
        complaintList.append(button);
    });
}

function renderReplies(replies) {
    if (!replies.length) {
        const emptyState = createTextElement(
            'p',
            'rounded-lg bg-slate-50 p-4 text-sm text-slate-500',
            'Belum ada balasan dari Admin.',
        );
        emptyState.dataset.repliesSection = 'true';
        detail.append(emptyState);
        return;
    }

    const replySection = document.createElement('section');
    replySection.className = 'space-y-3 border-t border-slate-100 pt-4';
    replySection.dataset.repliesSection = 'true';
    replySection.append(createTextElement('h3', 'font-extrabold text-slate-900', 'Balasan Admin'));
    replies.forEach((reply) => {
        const article = document.createElement('article');
        article.className = 'rounded-xl border border-blue-100 bg-blue-50/60 p-4';
        const header = document.createElement('div');
        header.className = 'flex flex-wrap items-center justify-between gap-2';
        header.append(createTextElement('span', 'text-xs font-extrabold text-blue-900', 'Admin'));
        header.append(createTextElement('time', 'text-xs text-slate-500', dateFormatter.format(new Date(reply.created_at))));
        article.append(header);
        article.append(createTextElement('p', 'mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700', reply.pesan));
        replySection.append(article);
    });
    detail.append(replySection);
}

async function loadReplies(complaintId, requestId) {
    const { data, error } = await db
        .from('complaint_replies')
        .select('id, complaint_id, admin_id, pesan, created_at')
        .eq('complaint_id', complaintId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true });
    if (error) throw new Error(`Balasan gagal dimuat: ${error.message}`);
    if (requestId !== detailRequest || complaintId !== selectedComplaintId) return;

    detail.querySelector('[data-replies-loading]')?.remove();
    detail.querySelector('[data-replies-section]')?.remove();
    renderReplies(data);
    unreadComplaintIds.delete(complaintId);
    updateUnreadBadge();
    renderComplaintList();
}

async function openComplaint(complaintId) {
    const complaint = complaints.find((item) => item.id === complaintId);
    if (!complaint) return;

    selectedComplaintId = complaintId;
    unreadComplaintIds.delete(complaintId);
    updateUnreadBadge();
    renderComplaintList();
    const requestId = ++detailRequest;
    detailTitle.textContent = complaint.subjek;
    detailMeta.textContent = `${complaint.kategori} · ${dateFormatter.format(new Date(complaint.created_at))}`;
    detail.replaceChildren();

    const status = createTextElement(
        'span',
        `inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${statusClasses[complaint.status] || 'bg-slate-100 text-slate-700'}`,
        complaint.status,
    );
    detail.append(status);
    detail.append(createTextElement('h3', 'text-sm font-extrabold text-slate-900', 'Pesan Anda'));
    detail.append(createTextElement('p', 'whitespace-pre-wrap break-words text-sm leading-6 text-slate-700', complaint.pesan));
    const loading = createTextElement('p', 'text-sm text-slate-500', 'Memuat balasan...');
    loading.dataset.repliesLoading = 'true';
    detail.append(loading);

    try {
        await loadReplies(complaintId, requestId);
    } catch (error) {
        if (requestId === detailRequest) {
            loading.textContent = error.message;
            loading.className = 'text-sm text-rose-700';
        }
    }
}

async function fetchComplaints() {
    const pageSize = 500;
    const items = [];
    let offset = 0;
    while (true) {
        const { data, error } = await db
            .from('complaints')
            .select('id, kategori, subjek, pesan, status, created_at')
            .eq('user_id', studentUser.id)
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .range(offset, offset + pageSize - 1);
        if (error) throw new Error(`Riwayat laporan gagal dimuat: ${error.message}`);
        items.push(...data);
        if (data.length < pageSize) return items;
        offset += pageSize;
    }
}

async function refreshComplaints({ selectNewest = false } = {}) {
    const previousSelection = selectedComplaintId;
    try {
        complaints = await fetchComplaints();
        if (disposed) return;
        if (!complaints.some((item) => item.id === selectedComplaintId)) {
            selectedComplaintId = null;
        }
        renderComplaintList();

        const complaintToShow = selectNewest
            ? complaints[0]
            : complaints.find((item) => item.id === previousSelection);
        if (complaintToShow) {
            await openComplaint(complaintToShow.id);
        } else if (complaints.length) {
            await openComplaint(complaints[0].id);
        } else {
            selectedComplaintId = null;
            detailTitle.textContent = 'Detail Laporan';
            detailMeta.textContent = 'Pilih tiket dari riwayat.';
            detail.replaceChildren(
                createTextElement('p', 'text-sm text-slate-500', 'Isi laporan dan balasan Admin akan muncul di sini.'),
            );
        }
    } catch (error) {
        if (disposed) return;
        complaintList.replaceChildren(
            createTextElement('p', 'rounded-lg px-3 py-5 text-sm text-rose-700', error.message),
        );
    }
}

function scheduleRefresh(complaintId = null) {
    if (complaintId && complaintId !== selectedComplaintId) {
        unreadComplaintIds.add(complaintId);
        updateUnreadBadge();
        renderComplaintList();
    }
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(async () => {
        if (complaintId && complaintId === selectedComplaintId) {
            try {
                await loadReplies(complaintId, detailRequest);
            } catch (error) {
                showPageMessage(error.message);
            }
        } else {
            await refreshComplaints();
        }
    }, 150);
}

function subscribeToReplies() {
    realtimeChannel = db
        .channel(`student-complaint-replies-${studentUser.id}`)
        .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'complaint_replies' },
            (payload) => {
                if (payload.new?.complaint_id) scheduleRefresh(payload.new.complaint_id);
            },
        )
        .subscribe((status, error) => {
            if (disposed) return;
            if (status === 'SUBSCRIBED') {
                setRealtimeMessage('Realtime aktif — balasan Admin akan muncul otomatis.');
                scheduleRefresh(selectedComplaintId || null);
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                const detailMessage = error?.message ? ` ${error.message}` : '';
                setRealtimeMessage(`Realtime gagal tersambung.${detailMessage}`, true);
            } else if (status === 'CLOSED') {
                setRealtimeMessage('Koneksi realtime tertutup. Muat ulang halaman untuk mencoba kembali.', true);
            }
        });
}

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!studentUser) return;

    const values = new FormData(form);
    submitButton.disabled = true;
    formMessage.classList.add('hidden');
    try {
        const { data, error } = await db.from('complaints').insert({
            user_id: studentUser.id,
            nama_guest: null,
            kategori: String(values.get('kategori') || ''),
            subjek: String(values.get('subjek') || '').trim(),
            pesan: String(values.get('pesan') || '').trim(),
            status: 'Baru',
        }).select('id').single();
        if (error) throw new Error(`Tiket gagal dibuat: ${error.message}`);
        if (!data?.id) throw new Error('Tiket dibuat tetapi ID laporan tidak diterima.');

        form.reset();
        showFormMessage('Tiket berhasil dibuat. Balasan Admin akan tampil di riwayat laporan Anda.', false);
        await refreshComplaints({ selectNewest: false });
        const createdId = data.id;
        if (complaints.some((item) => item.id === createdId)) await openComplaint(createdId);
    } catch (error) {
        showFormMessage(error instanceof Error ? error.message : String(error), true);
    } finally {
        submitButton.disabled = false;
    }
});

function initialize() {
    initializeStudentComplaints().catch((error) => {
        showPageMessage(error instanceof Error ? error.message : String(error));
    });
}

async function initializeStudentComplaints() {
    const { data: { session }, error: sessionError } = await db.auth.getSession();
    if (sessionError) throw new Error(`Sesi mahasiswa gagal dimuat: ${sessionError.message}`);
    if (!session) {
        window.location.replace(`/mahasiswa-login?redirect=${encodeURIComponent(window.location.pathname)}`);
        return;
    }

    const { data: profile, error: profileError } = await db
        .from('profiles')
        .select('peran')
        .eq('id', session.user.id)
        .single();
    if (profileError) throw new Error(`Profil mahasiswa gagal dimuat: ${profileError.message}`);
    if (profile.peran !== 'mahasiswa') throw new Error('Inbox laporan hanya tersedia untuk mahasiswa.');
    studentUser = session.user;

    await refreshComplaints();
    subscribeToReplies();
}

window.addEventListener('pagehide', () => {
    disposed = true;
    window.clearTimeout(refreshTimer);
    if (realtimeChannel) db.removeChannel(realtimeChannel);
});

initialize();
