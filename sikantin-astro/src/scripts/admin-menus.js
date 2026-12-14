import {
    addButton,
    appendActionCell,
    appendCell,
    clearMessage,
    closeDialog,
    db,
    openDialog,
    populateSelect,
    removeImage,
    requireAdmin,
    setEmptyRow,
    setMessage,
    uploadImage,
    validateImage,
} from './admin-common.js';

const message = document.getElementById('message');
const menuForm = document.getElementById('menuForm');
const menuAddonsList = document.getElementById('menuAddonsList');
let adminUser;
let tenants = [];
let menuItems = [];

function addMenuAddonRow(addon = {}) {
    const row = document.createElement('div');
    row.className = 'grid grid-cols-[minmax(0,1fr)_minmax(5rem,7.5rem)_auto] items-center gap-2';

    const id = document.createElement('input');
    id.type = 'hidden';
    id.dataset.addonId = '';
    id.value = addon.id || '';

    const name = document.createElement('input');
    name.type = 'text';
    name.maxLength = 80;
    name.placeholder = 'Nama, mis. Extra telur';
    name.setAttribute('aria-label', 'Nama add-on');
    name.dataset.addonName = '';
    name.value = addon.name || '';
    name.className = 'min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm';

    const price = document.createElement('input');
    price.type = 'number';
    price.min = '0';
    price.step = '1';
    price.placeholder = 'Harga (Rp)';
    price.setAttribute('aria-label', 'Harga add-on');
    price.dataset.addonPrice = '';
    price.value = addon.price ?? '';
    price.className = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Hapus';
    remove.setAttribute('aria-label', 'Hapus add-on');
    remove.className = 'min-h-11 min-w-11 rounded-lg px-2 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50';
    remove.addEventListener('click', () => row.remove());

    row.append(id, name, price, remove);
    menuAddonsList.append(row);
}

function setMenuAddons(addons = []) {
    menuAddonsList.replaceChildren();
    addons.forEach((addon) => addMenuAddonRow(addon));
}

function readMenuAddons() {
    const addons = [];
    for (const row of menuAddonsList.children) {
        const name = row.querySelector('[data-addon-name]').value.trim();
        const rawPrice = row.querySelector('[data-addon-price]').value;
        if (!name && !rawPrice) continue;
        const price = Number(rawPrice);
        if (!name) throw new Error('Nama setiap add-on wajib diisi.');
        if (rawPrice === '') throw new Error(`Harga add-on "${name}" wajib diisi; gunakan 0 jika gratis.`);
        if (!Number.isSafeInteger(price) || price < 0) {
            throw new Error(`Harga add-on "${name}" harus bilangan bulat nol atau lebih.`);
        }
        addons.push({
            id: row.querySelector('[data-addon-id]').value || crypto.randomUUID(),
            name,
            price,
        });
    }
    if (addons.length > 20) throw new Error('Maksimal 20 add-on per menu.');
    return addons;
}

function populateMenuCategories(selectedValue = '') {
    const select = document.getElementById('menuCategory');
    const categories = new Set(['Makanan', 'Minuman', 'Snack', 'Paket Hemat']);
    menuItems.forEach((item) => {
        const category = item.kategori?.trim();
        if (category) categories.add(category);
    });
    if (selectedValue && !categories.has(selectedValue)) categories.add(selectedValue);

    select.replaceChildren(new Option('Pilih kategori', ''));
    [...categories].forEach((category) => select.add(new Option(category, category)));
    select.value = selectedValue || '';
}

function renderMenus() {
    const table = document.getElementById('menusTable');
    if (!menuItems.length) {
        setEmptyRow(table, 8, 'Belum ada data menu.');
        return;
    }

    const tenantById = new Map(tenants.map((tenant) => [tenant.id, tenant]));
    table.replaceChildren();
    menuItems.forEach((item) => {
        const row = table.insertRow();
        appendCell(row, item.nama_menu);
        appendCell(row, tenantById.get(item.tenant_id)?.nama_tenant || item.tenant_id);
        appendCell(row, item.kategori);
        appendCell(row, item.harga === null ? '—' : `Rp ${Number(item.harga).toLocaleString('id-ID')}`);
        appendCell(row, item.waktu_persiapan === null ? '—' : `${item.waktu_persiapan} menit`);
        appendCell(row, item.add_ons?.length ? `${item.add_ons.length} pilihan` : '—');
        const photoCell = row.insertCell();
        photoCell.className = 'px-5 py-4';
        if (item.foto_url) {
            const link = document.createElement('a');
            link.href = item.foto_url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = 'Lihat foto';
            link.className = 'font-bold text-blue-700 hover:underline';
            photoCell.append(link);
        } else {
            photoCell.textContent = '—';
        }
        appendActionCell(row, (actions) => {
            addButton(actions, 'Edit', () => openMenuEdit(item));
            addButton(actions, 'Hapus', () => deleteMenu(item), true);
        });
    });
}

async function loadMenus() {
    const [tenantsResult, menusResult] = await Promise.all([
        db.from('tenants').select('id, nama_tenant').order('nama_tenant'),
        db.from('menu_items')
            .select('id, tenant_id, nama_menu, kategori, harga, waktu_persiapan, foto_url, tersedia, add_ons')
            .order('nama_menu'),
    ]);

    const errors = [];
    if (tenantsResult.error) errors.push(`Gagal memuat tenant: ${tenantsResult.error.message}`);
    else tenants = tenantsResult.data;
    if (menusResult.error) errors.push(`Gagal memuat menu: ${menusResult.error.message}`);
    else menuItems = menusResult.data;

    if (!menusResult.error) renderMenus();
    if (!tenantsResult.error) {
        populateSelect(
            document.getElementById('menuTenant'),
            tenants,
            'Pilih tenant',
            (tenant) => tenant.id,
            (tenant) => tenant.nama_tenant
        );
    }
    if (errors.length) setMessage(message, errors.join(' '), true);
}

function openMenuCreate() {
    menuForm.reset();
    setMenuAddons();
    populateMenuCategories();
    document.getElementById('menuId').value = '';
    document.getElementById('menuModalTitle').textContent = 'Tambah Menu';
    document.getElementById('menuPhotoHelp').textContent = 'Format PNG, JPEG, atau WebP, maksimal 5 MB.';
    clearMessage(document.getElementById('menuModalMessage'));
    populateSelect(
        document.getElementById('menuTenant'),
        tenants,
        'Pilih tenant',
        (tenant) => tenant.id,
        (tenant) => tenant.nama_tenant
    );
    openDialog(document.getElementById('menuModal'), document.getElementById('menuTenant'));
}

function openMenuEdit(item) {
    menuForm.reset();
    setMenuAddons(item.add_ons || []);
    populateMenuCategories(item.kategori || '');
    clearMessage(document.getElementById('menuModalMessage'));
    document.getElementById('menuId').value = item.id;
    document.getElementById('menuModalTitle').textContent = 'Edit Menu';
    document.getElementById('menuName').value = item.nama_menu || '';
    document.getElementById('menuPrice').value = item.harga ?? '';
    document.getElementById('menuPreparation').value = item.waktu_persiapan ?? 0;
    document.getElementById('menuPhotoHelp').textContent = item.foto_url
        ? 'Foto sudah tersimpan. Pilih file baru jika ingin menggantinya.'
        : 'Format PNG, JPEG, atau WebP, maksimal 5 MB.';
    populateSelect(
        document.getElementById('menuTenant'),
        tenants,
        'Pilih tenant',
        (tenant) => tenant.id,
        (tenant) => tenant.nama_tenant,
        item.tenant_id
    );
    openDialog(document.getElementById('menuModal'), document.getElementById('menuTenant'));
}

async function deleteMenu(item) {
    if (!window.confirm(`Hapus menu "${item.nama_menu}"?`)) return;
    const { error } = await db.from('menu_items').delete().eq('id', item.id);
    if (error) {
        setMessage(message, `Menu gagal dihapus: ${error.message}`, true);
        return;
    }
    const cleanupError = await removeImage('menu-images', item.foto_url);
    setMessage(message, cleanupError ? `Menu terhapus, tetapi ${cleanupError.message}` : 'Menu berhasil dihapus.', Boolean(cleanupError));
    await loadMenus();
}

document.getElementById('addMenuButton').addEventListener('click', openMenuCreate);
document.getElementById('addMenuAddonButton').addEventListener('click', () => addMenuAddonRow());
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

menuForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const values = new FormData(menuForm);
    const id = String(values.get('id') || '');
    const file = document.getElementById('menuPhoto').files[0];
    const submitButton = document.getElementById('menuSubmit');
    submitButton.disabled = true;
    let uploadedImage = null;
    let createdMenuId = null;
    try {
        validateImage(file);
        const fields = {
            tenant_id: String(values.get('tenant_id') || ''),
            nama_menu: String(values.get('nama_menu') || '').trim(),
            kategori: String(values.get('kategori') || '').trim(),
            harga: Number(values.get('harga')),
            waktu_persiapan: Number(values.get('waktu_persiapan')),
            add_ons: readMenuAddons()
        };
        if (!Number.isSafeInteger(fields.harga) || fields.harga < 0) throw new Error('Harga harus berupa bilangan bulat yang valid.');
        if (!Number.isSafeInteger(fields.waktu_persiapan) || fields.waktu_persiapan < 0 || fields.waktu_persiapan > 1440) {
            throw new Error('Waktu persiapan harus antara 0 sampai 1440 menit.');
        }
        if (id) {
            if (file) {
                uploadedImage = await uploadImage(adminUser, 'menu-images', id, file);
                fields.foto_url = uploadedImage.url;
            }
            const { error } = await db.from('menu_items').update(fields).eq('id', id);
            if (error) throw new Error(`Menu gagal diperbarui: ${error.message}`);
        } else {
            const { data, error } = await db.from('menu_items').insert({ ...fields, tersedia: true }).select('id').maybeSingle();
            if (error) throw new Error(`Menu gagal dibuat: ${error.message}`);
            if (!data?.id) throw new Error('Menu gagal dibuat: data menu tidak ditemukan setelah disimpan.');
            createdMenuId = data.id;
            if (file) {
                uploadedImage = await uploadImage(adminUser, 'menu-images', data.id, file);
                const { error: imageError } = await db.from('menu_items').update({ foto_url: uploadedImage.url }).eq('id', data.id);
                if (imageError) throw new Error(`URL foto gagal disimpan: ${imageError.message}`);
            }
        }
        const oldImage = id ? menuItems.find((item) => item.id === id)?.foto_url : null;
        const cleanupError = uploadedImage && oldImage ? await removeImage('menu-images', oldImage) : null;
        closeDialog(document.getElementById('menuModal'));
        setMessage(message, cleanupError ? `Menu tersimpan, tetapi ${cleanupError.message}` : `Menu berhasil ${id ? 'diperbarui' : 'ditambahkan'}.`, Boolean(cleanupError));
        await loadMenus();
    } catch (error) {
        const cleanupMessages = [];
        if (createdMenuId) {
            const { error: deleteError } = await db.from('menu_items').delete().eq('id', createdMenuId);
            if (deleteError) cleanupMessages.push(`Menu baru gagal dibatalkan: ${deleteError.message}`);
        }
        if (uploadedImage) {
            const { error: cleanupError } = await db.storage.from('menu-images').remove([uploadedImage.path]);
            if (cleanupError) cleanupMessages.push(`Gambar gagal dibersihkan: ${cleanupError.message}`);
        }
        setMessage(document.getElementById('menuModalMessage'), [error.message, ...cleanupMessages].join(' '), true);
    } finally {
        submitButton.disabled = false;
    }
});

async function initialize() {
    adminUser = await requireAdmin(message);
    if (adminUser) await loadMenus();
}

initialize();
