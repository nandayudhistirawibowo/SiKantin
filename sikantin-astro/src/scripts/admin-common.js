import { db } from './supabase.js';

let adminPromise;

export function setMessage(element, text, isError) {
    element.textContent = text;
    element.className = `rounded-lg p-3 text-sm ${isError ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`;
}

export function clearMessage(element) {
    element.textContent = '';
    element.className = 'hidden rounded-lg p-3 text-sm';
}

export function requireAdmin(message) {
    if (!adminPromise) {
        adminPromise = (async () => {
            const { data: { session }, error: sessionError } = await db.auth.getSession();
            if (sessionError) {
                setMessage(message, `Gagal memeriksa sesi: ${sessionError.message}`, true);
                return null;
            }
            if (!session) {
                window.location.replace('/');
                return null;
            }

            const { data: profile, error: profileError } = await db
                .from('profiles')
                .select('id, peran')
                .eq('id', session.user.id)
                .maybeSingle();
            if (profileError) {
                setMessage(message, `Gagal memuat profil: ${profileError.message}`, true);
                return null;
            }
            if (!profile) {
                setMessage(message, 'Akun admin tidak ditemukan.', true);
                return null;
            }
            if (profile.peran !== 'admin') {
                setMessage(message, 'Halaman ini hanya untuk akun admin.', true);
                window.setTimeout(() => window.location.replace('/'), 1500);
                return null;
            }
            clearMessage(message);
            return session.user;
        })();
    }
    return adminPromise;
}

export function appendCell(row, value, className = 'px-5 py-4 text-slate-700') {
    const cell = document.createElement('td');
    cell.className = className;
    cell.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
    row.append(cell);
    return cell;
}

export function addButton(container, label, action, isDanger = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.className = isDanger
        ? 'min-h-11 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50'
        : 'min-h-11 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50';
    button.addEventListener('click', action);
    container.append(button);
}

export function appendActionCell(row, actions) {
    const cell = row.insertCell();
    cell.className = 'flex flex-wrap gap-2 px-5 py-4';
    actions(cell);
}

export function setEmptyRow(table, colspan, text) {
    table.replaceChildren();
    const row = table.insertRow();
    const cell = row.insertCell();
    cell.colSpan = colspan;
    cell.className = 'px-5 py-5 text-slate-500';
    cell.textContent = text;
}

export function openDialog(dialog, focusElement) {
    dialog.classList.remove('hidden');
    dialog.classList.add('flex');
    if (focusElement) focusElement.focus();
}

export function closeDialog(dialog) {
    dialog.classList.add('hidden');
    dialog.classList.remove('flex');
}

export function populateSelect(select, items, placeholder, getValue, getLabel, selectedValue = '') {
    select.replaceChildren(new Option(placeholder, ''));
    items.forEach((item) => select.add(new Option(getLabel(item), getValue(item))));
    select.value = selectedValue || '';
}

export function validateImage(file) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        throw new Error('Gunakan gambar PNG, JPEG, atau WebP.');
    }
    if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran gambar maksimal 5 MB.');
}

export async function uploadImage(adminUser, bucket, recordId, file) {
    if (!file) return null;
    validateImage(file);
    const extensionByType = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
    const path = `${adminUser.id}/${recordId}/${crypto.randomUUID()}.${extensionByType[file.type]}`;
    const { data, error } = await db.storage.from(bucket).upload(path, file, {
        cacheControl: '3600',
        contentType: file.type,
        upsert: false
    });
    if (error) throw new Error(`Gagal mengunggah gambar: ${error.message}`);
    const { data: publicUrl } = db.storage.from(bucket).getPublicUrl(data.path);
    if (!publicUrl?.publicUrl) throw new Error('URL gambar yang diunggah tidak tersedia.');
    return { path: data.path, url: publicUrl.publicUrl };
}

export async function removeImage(bucket, imageUrl) {
    if (!imageUrl) return null;
    let url;
    try {
        url = new URL(imageUrl);
    } catch {
        return null;
    }
    const marker = `/storage/v1/object/public/${bucket}/`;
    const markerIndex = url.pathname.indexOf(marker);
    if (markerIndex < 0) return null;
    const encodedPath = url.pathname.slice(markerIndex + marker.length);
    let path;
    try {
        path = encodedPath.split('/').map(decodeURIComponent).join('/');
    } catch {
        return new Error('URL gambar lama tidak dapat dibaca untuk dibersihkan.');
    }
    const { error } = await db.storage.from(bucket).remove([path]);
    return error ? new Error(`Gagal menghapus gambar lama: ${error.message}`) : null;
}

export { db };
