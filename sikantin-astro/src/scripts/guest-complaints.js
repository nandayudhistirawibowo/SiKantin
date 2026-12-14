import { db } from './supabase.js';

const form = document.getElementById('guestComplaintForm');
const formSection = document.getElementById('guestComplaintFormSection');
const successSection = document.getElementById('guestComplaintSuccess');
const formMessage = document.getElementById('guestComplaintFormMessage');
const submitButton = document.getElementById('guestComplaintSubmit');

function showFormMessage(text, isError) {
    formMessage.textContent = text;
    formMessage.className = `rounded-lg p-3 text-sm sm:col-span-2 ${
        isError ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'
    }`;
}

async function getFunctionErrorDetails(error) {
    const response = error?.context instanceof Response ? error.context.clone() : null;
    let responseBody;
    if (response) {
        try {
            responseBody = await response.json();
        } catch {
            responseBody = null;
        }
    }

    return {
        status: response?.status || error?.context?.status,
        message: responseBody?.error || responseBody?.message || error?.message,
        retryAfter: response?.headers.get('Retry-After'),
    };
}

function getRetryMinutes(details) {
    const messageMinutes = /coba lagi dalam\s+(\d+)\s+menit/i.exec(details.message || '')?.[1];
    if (messageMinutes) return Math.max(1, Number(messageMinutes));

    const retryAfterSeconds = Number(details.retryAfter);
    return Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? Math.max(1, Math.ceil(retryAfterSeconds / 60))
        : 1;
}

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submitButton.disabled = true;
    formMessage.classList.add('hidden');

    const values = new FormData(form);
    try {
        const { data, error } = await db.functions.invoke('create-guest-complaint', {
            body: {
                nama: String(values.get('nama_guest') || '').trim(),
                kategori: String(values.get('kategori') || ''),
                subjek: String(values.get('subjek') || '').trim(),
                pesan: String(values.get('pesan') || '').trim(),
            },
        });
        if (error) {
            const details = await getFunctionErrorDetails(error);
            if (details.status === 429) {
                const minutes = getRetryMinutes(details);
                showFormMessage(
                    `Terlalu banyak laporan dikirim. Coba lagi dalam ${minutes} menit.`,
                    true,
                );
                return;
            }
            if (details.status === 400) {
                showFormMessage(details.message || 'Data laporan tidak valid.', true);
                return;
            }
            throw new Error(details.message || 'Laporan gagal dikirim.');
        }
        if (data?.ok !== true || typeof data.complaint_id !== 'string') {
            throw new Error('Respons pengiriman laporan tidak valid.');
        }

        formSection.classList.add('hidden');
        successSection.classList.remove('hidden');
        successSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (error) {
        showFormMessage(error instanceof Error ? error.message : String(error), true);
    } finally {
        submitButton.disabled = false;
    }
});
