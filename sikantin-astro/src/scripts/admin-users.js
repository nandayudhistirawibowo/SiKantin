import {
    addButton,
    appendActionCell,
    appendCell,
    clearMessage,
    closeDialog,
    db,
    openDialog,
    requireAdmin,
    setEmptyRow,
    setMessage,
} from './admin-common.js';

const message = document.getElementById('message');
const userModal = document.getElementById('userModal');
const createUserForm = document.getElementById('createUserForm');
const editUserForm = document.getElementById('editUserForm');
let adminUser;
let profiles = [];

function renderUsers() {
    const table = document.getElementById('studentsTable');
    if (!profiles.length) {
        setEmptyRow(table, 5, 'Belum ada data user.');
        return;
    }

    table.replaceChildren();
    profiles.forEach((profile) => {
        const row = table.insertRow();
        appendCell(row, profile.nama);
        appendCell(row, profile.nim);
        appendCell(row, profile.no_telepon);
        appendCell(row, profile.peran);
        appendActionCell(row, (actions) => {
            addButton(actions, 'Edit', () => openUserEdit(profile));
            if (profile.peran === 'mahasiswa') {
                addButton(actions, 'Reset Password', () => resetStudentPassword(profile), true);
            }
            if (profile.peran !== 'admin' && profile.id !== adminUser.id) {
                addButton(actions, 'Hapus', () => deleteUser(profile), true);
            }
        });
    });
}

async function loadProfiles() {
    const { data, error } = await db
        .from('profiles')
        .select('id, nama, nim, no_telepon, peran')
        .order('nama');
    if (error) {
        setMessage(message, `Gagal memuat user: ${error.message}`, true);
        return;
    }
    profiles = data;
    renderUsers();
}

function updateNewUserRoleFields() {
    const isTenant = document.getElementById('newUserRole').value === 'pemilik_tenant';
    const identifier = document.getElementById('userIdentifier');
    const phoneField = document.getElementById('newUserPhoneField');
    const nameField = document.getElementById('newUserNameField');
    const passwordField = document.getElementById('newUserPasswordField');
    const passwordInput = document.getElementById('newUserPassword');
    document.getElementById('userIdentifierLabel').firstChild.textContent = isTenant ? 'Email' : 'NIM';
    document.getElementById('identifierHelp').textContent = isTenant
        ? 'Pemilik tenant login menggunakan email ini. Nama akun dan data tenant awal dibuat otomatis, lalu data tenant dapat dilengkapi dari tabel Kelola Tenant.'
        : 'Akun mahasiswa login menggunakan NIM. Password awal sama dengan NIM dan wajib diganti setelah login.';
    identifier.type = isTenant ? 'email' : 'text';
    identifier.inputMode = isTenant ? 'email' : 'numeric';
    if (isTenant) identifier.removeAttribute('pattern');
    else identifier.pattern = '[0-9]{6,20}';
    identifier.placeholder = isTenant ? 'nama@email.com' : '';
    identifier.value = '';
    nameField.classList.toggle('hidden', isTenant);
    nameField.classList.toggle('block', !isTenant);
    document.getElementById('newUserName').required = !isTenant;
    passwordField.classList.toggle('hidden', !isTenant);
    passwordField.classList.toggle('block', isTenant);
    passwordInput.required = isTenant;
    passwordInput.disabled = !isTenant;
    passwordInput.value = '';
    phoneField.classList.toggle('hidden', !isTenant);
    document.getElementById('newUserPhone').disabled = !isTenant;
}

function openUserEdit(profile) {
    editUserForm.reset();
    clearMessage(document.getElementById('userEditMessage'));
    document.getElementById('editUserId').value = profile.id;
    document.getElementById('editUserName').value = profile.nama || '';
    document.getElementById('editUserPhone').value = profile.no_telepon || '';
    document.getElementById('editUserNim').value = profile.nim || '';
    document.getElementById('editUserNimField').classList.toggle('hidden', profile.peran !== 'mahasiswa');
    openDialog(document.getElementById('userEditModal'), document.getElementById('editUserName'));
}

async function deleteUser(profile) {
    if (profile.peran === 'admin' || profile.id === adminUser.id) {
        setMessage(message, 'Akun admin atau akun yang sedang digunakan tidak dapat dihapus.', true);
        return;
    }
    if (!window.confirm(`Hapus akun ${profile.nama || profile.id}? Tindakan ini tidak dapat dibatalkan.`)) return;
    const { data, error } = await db.functions.invoke('manage-user', {
        body: { action: 'delete', user_id: profile.id }
    });
    if (error || data?.error) {
        setMessage(message, `User gagal dihapus: ${error?.message || data.error}`, true);
        return;
    }
    setMessage(message, data?.message || 'User berhasil dihapus.', false);
    await loadProfiles();
}

async function resetStudentPassword(profile) {
    if (profile.peran !== 'mahasiswa') return;
    if (!window.confirm(`Reset password ${profile.nama || profile.nim}? Password akan diatur menjadi NIM dan wajib diganti setelah login.`)) return;
    const { data, error } = await db.functions.invoke('admin-reset-password', {
        body: { user_id: profile.id }
    });
    if (error || data?.error) {
        setMessage(message, `Reset password gagal: ${error?.message || data.error}`, true);
        return;
    }
    setMessage(message, `Password ${profile.nama || profile.nim} berhasil diatur menjadi NIM (${data.password}). Mahasiswa wajib menggantinya setelah login.`, false);
}

document.querySelectorAll('[data-password-toggle]').forEach((toggle) => {
    const input = toggle.parentElement.querySelector('input');
    toggle.addEventListener('click', () => {
        const isVisible = input.type === 'password';
        input.type = isVisible ? 'text' : 'password';
        toggle.querySelector('[data-eye-icon]').classList.toggle('hidden', isVisible);
        toggle.querySelector('[data-eye-off-icon]').classList.toggle('hidden', !isVisible);
        toggle.setAttribute('aria-label', isVisible ? 'Sembunyikan password' : 'Tampilkan password');
        toggle.setAttribute('aria-pressed', String(isVisible));
    });
});

document.getElementById('addUserButton').addEventListener('click', () => {
    createUserForm.reset();
    updateNewUserRoleFields();
    clearMessage(document.getElementById('modalMessage'));
    openDialog(userModal, document.getElementById('newUserRole'));
});
document.getElementById('closeUserModalButton').addEventListener('click', () => closeDialog(userModal));
document.getElementById('cancelUserButton').addEventListener('click', () => closeDialog(userModal));
document.getElementById('newUserRole').addEventListener('change', updateNewUserRoleFields);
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

createUserForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!adminUser) return;
    const formData = new FormData(createUserForm);
    const peran = formData.get('peran');
    const identifier = String(formData.get('identifier') || '').trim();
    const body = { peran };
    if (peran === 'mahasiswa') {
        body.nim = identifier;
        body.nama = String(formData.get('nama') || '').trim();
    } else {
        body.email = identifier;
        body.no_telepon = String(formData.get('no_telepon') || '').trim();
        body.password = formData.get('password');
    }
    const submitButton = document.getElementById('createUserSubmit');
    submitButton.disabled = true;
    try {
        const { data, error } = await db.functions.invoke('create-user', { body });
        if (error || data?.error || data?.success === false) {
            setMessage(document.getElementById('modalMessage'), `User gagal dibuat: ${error?.message || data?.error || 'Edge Function menolak permintaan.'}`, true);
            return;
        }
        const modalMessage = document.getElementById('modalMessage');
        if (peran === 'mahasiswa') {
            setMessage(
                modalMessage,
                'Mahasiswa berhasil didaftarkan. Password awal sama dengan NIM; minta mahasiswa menggantinya setelah login.',
                false
            );
        } else {
            setMessage(modalMessage, data?.message || 'User berhasil dibuat.', false);
        }
        await loadProfiles();
    } catch (error) {
        setMessage(document.getElementById('modalMessage'), `User gagal dibuat: ${error.message}`, true);
    } finally {
        submitButton.disabled = false;
    }
});

editUserForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const profile = profiles.find((item) => item.id === document.getElementById('editUserId').value);
    if (!profile) {
        setMessage(document.getElementById('userEditMessage'), 'User tidak ditemukan. Muat ulang halaman dan coba lagi.', true);
        return;
    }
    const values = new FormData(editUserForm);
    const update = {
        nama: String(values.get('nama') || '').trim(),
        no_telepon: String(values.get('no_telepon') || '').trim()
    };
    if (profile.peran === 'mahasiswa') update.nim = String(values.get('nim') || '').trim();
    const submitButton = document.getElementById('editUserSubmit');
    submitButton.disabled = true;
    try {
        const { error } = await db.from('profiles').update(update).eq('id', profile.id);
        if (error) {
            setMessage(document.getElementById('userEditMessage'), `User gagal diperbarui: ${error.message}`, true);
            return;
        }
        closeDialog(document.getElementById('userEditModal'));
        setMessage(message, 'Profil user berhasil diperbarui.', false);
        await loadProfiles();
    } catch (error) {
        setMessage(document.getElementById('userEditMessage'), `User gagal diperbarui: ${error.message}`, true);
    } finally {
        submitButton.disabled = false;
    }
});

async function initialize() {
    adminUser = await requireAdmin(message);
    if (adminUser) await loadProfiles();
}

initialize();
