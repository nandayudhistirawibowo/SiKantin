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

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submitButton.disabled = true;
    formMessage.classList.add('hidden');

    const values = new FormData(form);
    try {
        const { error } = await db.from('complaints').insert({
            user_id: null,
            nama_guest: String(values.get('nama_guest') || '').trim(),
            kategori: String(values.get('kategori') || ''),
            subjek: String(values.get('subjek') || '').trim(),
            pesan: String(values.get('pesan') || '').trim(),
            status: 'Baru',
        });
        if (error) throw new Error(`Laporan gagal dikirim: ${error.message}`);

        formSection.classList.add('hidden');
        successSection.classList.remove('hidden');
        successSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (error) {
        showFormMessage(error instanceof Error ? error.message : String(error), true);
    } finally {
        submitButton.disabled = false;
    }
});
