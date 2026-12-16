// @ts-nocheck
	import { db, getTenantContext, showTenantShellMessage } from './tenant-common.js';
	import { createOrderChat } from './order-chat.js';
        const page = document.querySelector('[data-tenant-page]')?.dataset.tenantPage;
        const ordersList = document.getElementById('ordersList');
        const message = document.getElementById('tenantPageMessage');
        const connectionStatus = document.getElementById('connectionStatus');
        const orderChat = ordersList ? createOrderChat(db) : null;
        const notificationSound = document.getElementById('enableNotificationSound')
            ? new Audio('https://zafuozcduvijohjnbycw.supabase.co/storage/v1/object/public/sounds/notif.mp3')
            : null;
        if (notificationSound) notificationSound.preload = 'auto';
        let notificationSoundEnabled = false;
        let activeTenantId;
        let activeTenantOwnerId;
        let activeTenantCoverUrl = null;
        let tenantCoverPreviewObjectUrl = null;
        let tenantIsOpen = false;
        let tenantMenuItems = [];
        let tenantOrders = [];
        let tenantStatusChannel;
        let refreshTimer;
        let historyRefreshTimer;
        let dashboardOrdersRevision = 0;
        let channel;
        let reviewChannel;
        let notificationSoundUnlocking = false;
        let notificationSoundUnlockRequested = false;
        const ACTIVE_ORDER_STATUSES = ['Menunggu Verifikasi', 'Menunggu', 'Diproses', 'Siap diambil'];
        const CANCELLABLE_ORDER_STATUSES = ['Menunggu Verifikasi', 'Menunggu', 'Diproses'];
        const HISTORY_ORDER_STATUSES = ['Selesai', 'Dibatalkan'];

        window.playNotificationSound = function () {
            if (!notificationSound || !notificationSoundEnabled) return;
            notificationSound.volume = 1;
            notificationSound.currentTime = 0;
            notificationSound.play().catch((error) => {
                console.error('Notification sound could not be played.', error);
                notificationSoundEnabled = false;
            });
        };

        async function unlockNotificationSound(event) {
            if (!notificationSound || notificationSoundEnabled) return;
            if (notificationSoundUnlocking) {
                if (event instanceof Event) notificationSoundUnlockRequested = true;
                return;
            }
            notificationSoundUnlocking = true;
            notificationSound.volume = 0;
            notificationSound.muted = false;
            try {
                await notificationSound.play();
                notificationSound.pause();
                notificationSound.currentTime = 0;
                notificationSound.volume = 1;
                notificationSoundEnabled = true;
                document.getElementById('enableNotificationSound').hidden = true;
                document.getElementById('soundStatus').textContent = 'Suara notifikasi aktif.';
                document.removeEventListener('pointerdown', unlockNotificationSound);
                document.removeEventListener('keydown', unlockNotificationSound);
            } catch (error) {
                notificationSound.volume = 1;
                console.warn('Aktivasi audio notifikasi diblokir browser:', error);
            } finally {
                notificationSoundUnlocking = false;
                if (notificationSoundUnlockRequested) {
                    notificationSoundUnlockRequested = false;
                    unlockNotificationSound();
                }
            }
        }

        const enableNotificationSound = document.getElementById('enableNotificationSound');
        if (enableNotificationSound) {
            enableNotificationSound.addEventListener('click', unlockNotificationSound);
            document.addEventListener('pointerdown', unlockNotificationSound);
            document.addEventListener('keydown', unlockNotificationSound);
            unlockNotificationSound();
        }

        function showMessage(text, isError) {
            if (!message) {
                showTenantShellMessage(text, isError);
                return;
            }
            message.textContent = text;
            message.className = `mb-5 rounded-lg p-4 text-sm ${isError ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`;
        }

        function formatRupiah(value) {
            return new Intl.NumberFormat('id-ID', {
                style: 'currency',
                currency: 'IDR',
                maximumFractionDigits: 0
            }).format(value);
        }

        function getJakartaDateKey(value) {
            const date = new Date(value);
            if (Number.isNaN(date.getTime())) return null;
            const parts = new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Jakarta',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).formatToParts(date);
            const part = (type) => parts.find((item) => item.type === type)?.value;
            return `${part('year')}-${part('month')}-${part('day')}`;
        }

        function getStatsDateRange(period) {
            const today = getJakartaDateKey(new Date());
            if (!today) return null;
            const todayUtc = new Date(`${today}T00:00:00Z`);
            let start = today;
            if (period === 'last7') {
                todayUtc.setUTCDate(todayUtc.getUTCDate() - 6);
                start = todayUtc.toISOString().slice(0, 10);
            } else if (period === 'month') {
                start = `${today.slice(0, 7)}-01`;
            }
            return { start, end: today };
        }

        function renderTenantStats() {
            const periodControl = document.getElementById('tenantStatsPeriod');
            if (!periodControl) return;
            const period = periodControl.value;
            const range = getStatsDateRange(period);
            if (!range) return;
            const filteredOrders = tenantOrders.filter((order) => {
                const orderDate = getJakartaDateKey(order.created_at);
                return orderDate && orderDate >= range.start && orderDate <= range.end;
            });
            const pendingOrders = filteredOrders.filter((order) =>
                order.status === 'Menunggu' || order.status === 'Menunggu Verifikasi'
            );
            const readyOrders = filteredOrders.filter((order) => order.status === 'Siap diambil');
            document.getElementById('tenantOrderCount').textContent = String(filteredOrders.length);
            document.getElementById('tenantPendingCount').textContent = String(pendingOrders.length);
            document.getElementById('tenantReadyCount').textContent = String(readyOrders.length);
            document.getElementById('tenantSalesTotal').textContent = formatRupiah(
                filteredOrders
                    .filter((order) => order.status !== 'Dibatalkan')
                    .reduce((total, order) => total + Number(order.total || 0), 0)
            );
            const label = period === 'last7'
                ? '7 hari terakhir'
                : period === 'month'
                    ? 'bulan ini'
                    : 'hari ini';
            document.getElementById('tenantStatsPeriodDescription').textContent =
                `Angka berdasarkan pesanan ${label} (waktu WIB).`;

        }

        function formatDashboardOrderTime(value) {
            const date = new Date(value);
            if (Number.isNaN(date.getTime())) return 'Waktu belum tersedia';
            const parts = new Intl.DateTimeFormat('id-ID', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Asia/Jakarta',
                hourCycle: 'h23',
            }).formatToParts(date);
            const getPart = (type) => parts.find((part) => part.type === type)?.value || '';
            return `${getPart('day')} ${getPart('month')}, ${getPart('hour')}:${getPart('minute')} WIB`;
        }

        function statusBadgeClass(status) {
            if (status === 'Menunggu Verifikasi' || status === 'Menunggu') {
                return 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/40';
            }
            if (status === 'Diproses') {
                return 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/40';
            }
            if (status === 'Siap diambil') {
                return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40';
            }
            if (status === 'Selesai') {
                return 'bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-700 dark:text-slate-200 dark:border-slate-600';
            }
            if (status === 'Dibatalkan') {
                return 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/40';
            }
            return 'bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-700 dark:text-slate-200 dark:border-slate-600';
        }

        function orderTypeBadgeClass(type) {
            return type === 'antar'
                ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40'
                : 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/40';
        }

        function paymentBadgeClass(method) {
            return method === 'tunai'
                ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/40'
                : 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/40';
        }

        function renderRecentOrders(orders) {
            const recentOrders = document.getElementById('recentOrdersList');
            if (!recentOrders) return;
            recentOrders.replaceChildren();
            if (!orders.length) {
                const emptyState = document.createElement('div');
                emptyState.className = 'tenant-recent-orders-empty flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 px-5 py-8 text-center dark:border-slate-700 dark:bg-slate-800/40 md:col-span-2';
                const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                icon.setAttribute('viewBox', '0 0 24 24');
                icon.setAttribute('fill', 'none');
                icon.setAttribute('stroke', 'currentColor');
                icon.setAttribute('stroke-width', '1.6');
                icon.setAttribute('class', 'mb-4 h-12 w-12 text-blue-600 dark:text-blue-300');
                icon.setAttribute('aria-hidden', 'true');
                const iconPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                iconPath.setAttribute('stroke-linecap', 'round');
                iconPath.setAttribute('stroke-linejoin', 'round');
                iconPath.setAttribute('d', 'M3 8.25A2.25 2.25 0 0 1 5.25 6h13.5A2.25 2.25 0 0 1 21 8.25v9.5A2.25 2.25 0 0 1 18.75 20H5.25A2.25 2.25 0 0 1 3 17.75v-9.5Zm0 .25 7.72 5.15a2.25 2.25 0 0 0 2.5 0L21 8.5');
                icon.append(iconPath);
                emptyState.append(icon);
                addText(emptyState, 'h3', 'text-lg font-bold text-slate-900 dark:text-slate-100', 'Belum ada pesanan aktif');
                addText(
                    emptyState,
                    'p',
                    'mt-2 max-w-xl text-sm leading-6 text-slate-600 dark:text-slate-400',
                    'Pesanan baru akan muncul di sini secara otomatis. Jangan tutup halaman ini kalau ingin memantau.'
                );
                const historyLink = addText(
                    emptyState,
                    'a',
                    'mt-5 inline-flex min-h-11 items-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100 dark:hover:bg-slate-600',
                    'Lihat Riwayat Pesanan →'
                );
                historyLink.href = '/tenant-riwayat';
                recentOrders.append(emptyState);
                return;
            }

            orders.forEach((order) => {
                const card = document.createElement('article');
                card.className = 'tenant-recent-order-card flex min-w-0 flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800/60 sm:p-5';
                const cardHeader = document.createElement('div');
                cardHeader.className = 'flex flex-wrap items-start justify-between gap-3';
                const queue = document.createElement('div');
                queue.className = 'flex flex-col items-start gap-1';
                addText(queue, 'span', 'text-xs text-slate-600 dark:text-slate-400', 'Antrean');
                addText(
                    queue,
                    'span',
                    'inline-flex items-center rounded-lg border border-amber-300 bg-amber-100 px-3 py-1 text-2xl font-black text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-300 sm:text-3xl',
                    order.nomor_antrean || '—'
                );

                const status = {
                    'Menunggu Verifikasi': {
                        label: 'Menunggu Konfirmasi',
                        className: statusBadgeClass(order.status),
                    },
                    Menunggu: {
                        label: 'Menunggu Konfirmasi',
                        className: statusBadgeClass(order.status),
                    },
                    Diproses: {
                        label: 'Sedang Diproses',
                        className: statusBadgeClass(order.status),
                    },
                    'Siap diambil': {
                        label: 'Siap Diambil',
                        className: statusBadgeClass(order.status),
                    },
                }[order.status] || {
                    label: order.status || 'Status pesanan',
                    className: statusBadgeClass(order.status),
                };
                const statusBadge = addText(
                    cardHeader,
                    'span',
                    `inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-bold ${status.className}`,
                    status.label
                );
                statusBadge.setAttribute('aria-label', `Status: ${status.label}`);
                cardHeader.prepend(queue);
                const customer = document.createElement('div');
                customer.className = 'min-w-0';
                addText(customer, 'p', 'break-words text-base font-semibold text-slate-900 dark:text-slate-100 sm:text-lg', order.nama_mahasiswa || 'Pemesan');
                addText(customer, 'p', 'mt-1 break-words text-sm text-slate-600 dark:text-slate-400', order.phone || 'Nomor HP tidak tersedia');

                const metadata = document.createElement('div');
                metadata.className = 'flex flex-wrap gap-2';
                addText(
                    metadata,
                    'span',
                    `inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-bold ${orderTypeBadgeClass(order.tipe_pesanan)}`,
                    order.tipe_pesanan === 'antar' ? 'Antar' : 'Ambil'
                );
                addText(
                    metadata,
                    'span',
                    `inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-bold ${paymentBadgeClass(order.metode_pembayaran)}`,
                    order.metode_pembayaran === 'tunai' ? 'Tunai' : 'QRIS'
                );
                addText(customer, 'p', 'mt-3 text-xs text-slate-600 dark:text-slate-400', `Waktu masuk: ${formatDashboardOrderTime(order.created_at)}`);
                const detailsLink = addText(
                    card,
                    'a',
                    'mt-auto inline-flex min-h-11 items-center text-sm font-bold text-blue-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:text-blue-300',
                    'Klik untuk detail di Pesanan →'
                );
                detailsLink.href = '/tenant-pesanan';
                card.append(cardHeader, customer, metadata, detailsLink);
                recentOrders.append(card);
            });
        }

        function addText(parent, tag, className, text) {
            const element = document.createElement(tag);
            element.className = className;
            element.textContent = text ?? '';
            parent.append(element);
            return element;
        }

        function normalizeOrderAddons(value) {
            let addons = value;
            if (typeof addons === 'string') {
                try {
                    addons = JSON.parse(addons);
                } catch (error) {
                    console.error('Format add-on pesanan tidak valid:', error);
                    return [];
                }
            }
            if (!Array.isArray(addons)) return [];

            return addons.flatMap((addon) => {
                if (!addon || typeof addon !== 'object' || Array.isArray(addon)) return [];
                const name = typeof addon.name === 'string' ? addon.name.trim() : '';
                if (!name) return [];
                const price = addon.price === null || addon.price === undefined || addon.price === ''
                    ? null
                    : Number(addon.price);
                return [{ name, price: price !== null && Number.isFinite(price) ? price : null }];
            });
        }

        function isTenantOpen(status) {
            return status === true
                || status === 1
                || (typeof status === 'string' && ['true', '1'].includes(status.trim().toLowerCase()));
        }

        function formatScheduleTime(value) {
            return value ? value.slice(0, 5) : null;
        }

        function formatDesiredOrderTime(value) {
            if (typeof value !== 'string') return null;
            const date = new Date(value);
            if (Number.isNaN(date.getTime())) return null;
            return new Intl.DateTimeFormat('en-GB', {
                timeZone: 'Asia/Jakarta',
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23'
            }).format(date);
        }

        function updateTenantScheduleInfo(tenant) {
            const scheduleInfo = document.getElementById('tenantScheduleInfo');
            if (!scheduleInfo) return;
            const openTime = formatScheduleTime(tenant.jam_buka);
            const closeTime = formatScheduleTime(tenant.jam_tutup);
            if (openTime && closeTime) {
                const overrideUntil = tenant.override_until
                    ? new Intl.DateTimeFormat('id-ID', {
                        timeZone: 'Asia/Jakarta',
                        hour: '2-digit',
                        minute: '2-digit',
                        hourCycle: 'h23'
                    }).format(new Date(tenant.override_until))
                    : null;
                scheduleInfo.textContent = `Jadwal otomatis ${openTime}–${closeTime} WIB${overrideUntil ? ` · Override sampai ${overrideUntil} WIB` : ''}`;
            } else {
                scheduleInfo.textContent = 'Jadwal otomatis belum diatur admin.';
            }
        }

        function setTenantOpenStatus(isOpen, tenant = {}) {
            tenantIsOpen = isTenantOpen(isOpen);
            const button = document.getElementById('tenantOpenStatus');
            if (!button) return;
            button.classList.toggle('is-closed', !tenantIsOpen);
            document.getElementById('tenantOpenStatusLabel').textContent = tenantIsOpen ? 'Tutup Manual' : 'Buka Manual';
            button.setAttribute('aria-label', `${tenantIsOpen ? 'Tutup' : 'Buka'} kantin secara manual.`);
            updateTenantScheduleInfo(tenant);
        }

        function setTenantDashboardUnavailable(statusLabel, connectionLabel, messageText, isError = true) {
            const statusLabelElement = document.getElementById('tenantOpenStatusLabel');
            if (statusLabelElement) statusLabelElement.textContent = statusLabel;
            const statusButton = document.getElementById('tenantOpenStatus');
            if (statusButton) statusButton.disabled = true;
            if (connectionStatus) connectionStatus.textContent = connectionLabel;
            if (messageText) showMessage(messageText, isError);
        }

        function subscribeToTenantStatus(ownerId) {
            const statusRealtime = document.getElementById('tenantStatusRealtime');
            if (typeof ownerId !== 'string' || !ownerId.trim()) {
                if (statusRealtime) statusRealtime.textContent = 'Tenant belum dimuat.';
                return;
            }

            tenantStatusChannel = db
                .channel(`tenant-status-${ownerId}`)
                .on('postgres_changes', {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'tenants',
                    filter: `pemilik_id=eq.${ownerId}`
                }, (payload) => {
                    if (payload.new?.pemilik_id !== ownerId
                        || !Object.prototype.hasOwnProperty.call(payload.new, 'status_buka')) return;
                    setTenantOpenStatus(payload.new.status_buka, payload.new);
                })
                .subscribe((status, error) => {
                    if (statusRealtime) statusRealtime.textContent = status === 'SUBSCRIBED'
                        ? 'Realtime status kantin aktif.'
                        : error
                            ? `Realtime status ${status}: ${error.message}`
                            : `Realtime status kantin: ${status}`;
                    if (status !== 'SUBSCRIBED') {
                        console.error('Realtime status tenant:', status, error);
                    }
                });
        }

        async function toggleTenantOpenStatus() {
            if (typeof activeTenantId !== 'string' || !activeTenantId.trim()) {
                showMessage('Status tenant belum dapat diperbarui karena data tenant belum dimuat.', true);
                return;
            }
            const nextStatus = !tenantIsOpen;
            const button = document.getElementById('tenantOpenStatus');
            button.disabled = true;
            const { error } = await db.rpc('set_tenant_manual_status', {
                p_tenant_id: activeTenantId,
                p_status_buka: nextStatus
            });
            button.disabled = false;
            if (error) {
                showMessage(`Status tenant gagal diperbarui: ${error.message}`, true);
                return;
            }
            const { data: tenant, error: tenantError } = await db
                .from('tenants')
                .select('jam_buka, jam_tutup, override_until')
                .eq('id', activeTenantId)
                .single();
            if (tenantError) {
                showMessage(`Status berubah, tetapi jadwal override gagal dimuat: ${tenantError.message}`, true);
                return;
            }
            setTenantOpenStatus(nextStatus, { ...tenant, status_buka: nextStatus });
            const overrideUntil = tenant.override_until
                ? new Intl.DateTimeFormat('id-ID', {
                    timeZone: 'Asia/Jakarta',
                    hour: '2-digit',
                    minute: '2-digit',
                    hourCycle: 'h23'
                }).format(new Date(tenant.override_until))
                : null;
            showMessage(
                `Tenant sekarang ${nextStatus ? 'buka' : 'tutup'} secara manual${overrideUntil ? ` sampai ${overrideUntil} WIB` : ' hingga jadwal otomatis dikonfigurasi'}.`,
                false
            );
        }

        function setTenantCoverPreview(url) {
            const preview = document.getElementById('tenantCoverPreview');
            const placeholder = document.getElementById('tenantCoverPlaceholder');
            preview.hidden = !url;
            placeholder.hidden = Boolean(url);
            if (url) preview.src = url;
            else preview.removeAttribute('src');
        }

        function setTenantCoverMessage(text, isError = false) {
            const coverMessage = document.getElementById('tenantCoverMessage');
            coverMessage.textContent = text;
            coverMessage.className = `rounded-xl p-3 text-sm ${isError
                ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200'
                : 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-200'}`;
        }

        function clearTenantCoverMessage() {
            const coverMessage = document.getElementById('tenantCoverMessage');
            coverMessage.textContent = '';
            coverMessage.className = 'hidden rounded-xl p-3 text-sm';
        }

        function validateTenantCoverPhoto(file) {
            if (!file) throw new Error('Pilih foto cover terlebih dahulu.');
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                throw new Error('Gunakan foto PNG, JPEG, atau WebP.');
            }
            if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran foto maksimal 5 MB.');
        }

        function getOwnedTenantCoverPath(imageUrl) {
            if (typeof imageUrl !== 'string' || !imageUrl || !activeTenantId) return null;
            let url;
            try {
                url = new URL(imageUrl);
            } catch {
                return null;
            }
            const marker = '/storage/v1/object/public/tenant-covers/';
            const markerIndex = url.pathname.indexOf(marker);
            if (markerIndex < 0) return null;
            let path;
            try {
                path = decodeURIComponent(url.pathname.slice(markerIndex + marker.length));
            } catch {
                return null;
            }
            return path.startsWith(`${activeTenantId}-`) ? path : null;
        }

        async function removeTenantCoverPath(path) {
            const { error } = await db.storage.from('tenant-covers').remove([path]);
            return error ? `Gagal membersihkan foto cover: ${error.message}` : null;
        }

        async function saveTenantCover(event) {
            event.preventDefault();
            clearTenantCoverMessage();
            const file = document.getElementById('tenantCoverFile').files?.[0] || null;
            const submitButton = document.getElementById('saveTenantCoverButton');
            let uploadedPath = null;
            submitButton.disabled = true;
            submitButton.textContent = 'Mengunggah...';
            try {
                if (!activeTenantId || !activeTenantOwnerId) {
                    throw new Error('Data tenant belum siap. Muat ulang dashboard lalu coba lagi.');
                }
                validateTenantCoverPhoto(file);
                const extension = {
                    'image/png': 'png',
                    'image/jpeg': 'jpg',
                    'image/webp': 'webp'
                }[file.type];
                const destinationPath = `${activeTenantId}-${Date.now()}.${extension}`;

                const { data: uploadData, error: uploadError } = await db.storage
                    .from('tenant-covers')
                    .upload(destinationPath, file, {
                        cacheControl: '3600',
                        contentType: file.type,
                        upsert: false
                    });
                if (uploadError) throw new Error(`Foto cover gagal diunggah: ${uploadError.message}`);
                if (!uploadData?.path) throw new Error('Foto cover berhasil diunggah tetapi lokasinya tidak diterima.');
                uploadedPath = uploadData.path;

                const { data: publicData } = db.storage.from('tenant-covers').getPublicUrl(uploadData.path);
                if (!publicData?.publicUrl) throw new Error('URL publik foto cover tidak tersedia.');

                const { data: updatedTenant, error: updateError } = await db
                    .from('tenants')
                    .update({ foto_url: publicData.publicUrl })
                    .eq('id', activeTenantId)
                    .eq('pemilik_id', activeTenantOwnerId)
                    .select('id')
                    .maybeSingle();
                if (updateError) throw new Error(`Foto cover gagal disimpan: ${updateError.message}`);
                if (!updatedTenant?.id) throw new Error('Tenant tidak ditemukan atau tidak dapat diperbarui oleh akun ini.');

                const previousPath = getOwnedTenantCoverPath(activeTenantCoverUrl);
                activeTenantCoverUrl = publicData.publicUrl;
                setTenantCoverPreview(activeTenantCoverUrl);
                document.getElementById('tenantCoverFile').value = '';
                if (tenantCoverPreviewObjectUrl) URL.revokeObjectURL(tenantCoverPreviewObjectUrl);
                tenantCoverPreviewObjectUrl = null;

                let cleanupMessage = null;
                if (previousPath && previousPath !== uploadedPath) {
                    try {
                        cleanupMessage = await removeTenantCoverPath(previousPath);
                    } catch (error) {
                        cleanupMessage = `Foto cover tersimpan, tetapi cover lama gagal dibersihkan: ${error.message || error}`;
                    }
                }
                setTenantCoverMessage(
                    cleanupMessage ? `Foto cover berhasil diperbarui. ${cleanupMessage}` : 'Foto cover berhasil diperbarui.',
                    Boolean(cleanupMessage)
                );
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : 'Terjadi kesalahan saat menyimpan foto cover.';
                let cleanupMessage = null;
                if (uploadedPath) {
                    try {
                        cleanupMessage = await removeTenantCoverPath(uploadedPath);
                    } catch (cleanupError) {
                        cleanupMessage = `Foto cover baru gagal dibersihkan: ${cleanupError.message || cleanupError}`;
                    }
                }
                setTenantCoverMessage([errorMessage, cleanupMessage].filter(Boolean).join(' '), true);
            } finally {
                submitButton.disabled = false;
                submitButton.textContent = 'Simpan Foto Cover';
            }
        }

        function renderTenantMenu(menuItems) {
            const menuList = document.getElementById('tenantMenuList');
            tenantMenuItems = Array.isArray(menuItems) ? menuItems : [];
            menuList.replaceChildren();
            if (!tenantMenuItems.length) {
                addText(menuList, 'p', 'text-sm text-slate-500', 'Belum ada menu yang terdaftar.');
                return;
            }
            tenantMenuItems.forEach((item) => {
                const row = document.createElement('article');
                row.className = 'tenant-menu-item ui-enter bg-white dark:bg-slate-900';
                if (item.foto_url) {
                    const image = document.createElement('img');
                    image.src = item.foto_url;
                    image.alt = item.nama_menu;
                    image.loading = 'lazy';
                    row.append(image);
                } else {
                    addText(row, 'span', 'flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-2xl', '🍱');
                }
                const details = document.createElement('div');
                details.className = 'min-w-0 flex-1';
                addText(details, 'p', 'truncate text-sm font-bold text-slate-800 dark:text-slate-100', item.nama_menu);
                addText(details, 'p', 'mt-1 text-xs text-slate-500 dark:text-slate-400', item.kategori || 'Menu kantin');
                addText(details, 'p', 'mt-1 text-xs font-semibold text-slate-700 dark:text-slate-200', formatRupiah(item.harga));
                row.append(details);
                addText(
                    row,
                    'span',
                    `shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${item.tersedia ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300'}`,
                    item.tersedia ? 'Tersedia' : 'Habis'
                );
                const actions = document.createElement('div');
                actions.className = 'flex w-full flex-wrap gap-2 sm:w-auto sm:shrink-0 sm:justify-end';
                const toggleButton = document.createElement('button');
                toggleButton.type = 'button';
                toggleButton.dataset.menuAction = 'toggle-stock';
                toggleButton.dataset.menuId = item.id;
                toggleButton.className = `min-h-11 rounded-lg border px-3 py-2 text-xs font-bold transition disabled:cursor-wait disabled:opacity-60 ${item.tersedia ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200' : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'}`;
                toggleButton.textContent = item.tersedia ? 'Tandai Habis' : 'Tandai Tersedia';
                toggleButton.setAttribute('aria-label', `${item.tersedia ? 'Tandai habis' : 'Tandai tersedia'}: ${item.nama_menu}`);
                actions.append(toggleButton);
                const editButton = document.createElement('button');
                editButton.type = 'button';
                editButton.dataset.menuAction = 'edit';
                editButton.dataset.menuId = item.id;
                editButton.className = 'min-h-11 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 transition hover:bg-blue-100 disabled:cursor-wait disabled:opacity-60 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200';
                editButton.textContent = 'Edit';
                actions.append(editButton);
                const deleteButton = document.createElement('button');
                deleteButton.type = 'button';
                deleteButton.dataset.menuAction = 'delete';
                deleteButton.dataset.menuId = item.id;
                deleteButton.className = 'min-h-11 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 transition hover:bg-rose-100 disabled:cursor-wait disabled:opacity-60 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200';
                deleteButton.textContent = 'Hapus';
                actions.append(deleteButton);
                row.append(actions);
                menuList.append(row);
            });
        }

        function setTenantMenuFormMessage(text, isError) {
            const formMessage = document.getElementById('tenantMenuFormMessage');
            formMessage.textContent = text;
            formMessage.className = `rounded-xl p-3 text-sm ${isError ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200' : 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-200'}`;
        }

        function clearTenantMenuFormMessage() {
            const formMessage = document.getElementById('tenantMenuFormMessage');
            formMessage.textContent = '';
            formMessage.className = 'hidden rounded-xl p-3 text-sm';
        }

        function addTenantAddOnRow(addon = {}) {
            const container = document.getElementById('tenantAddOnsContainer');
            const row = document.createElement('div');
            row.className = 'grid grid-cols-[minmax(0,1fr)_minmax(5rem,7.5rem)_auto] items-center gap-2';

            const id = document.createElement('input');
            id.type = 'hidden';
            id.dataset.addonId = '';
            id.value = addon.id || '';

            const name = document.createElement('input');
            name.type = 'text';
            name.maxLength = 120;
            name.placeholder = 'Nama Add-On (misal: Extra Telur)';
            name.setAttribute('aria-label', 'Nama add-on');
            name.dataset.addonName = '';
            name.value = addon.name || '';
            name.className = 'min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white';

            const price = document.createElement('input');
            price.type = 'number';
            price.min = '0';
            price.step = '1';
            price.placeholder = 'Harga (misal: 3000)';
            price.setAttribute('aria-label', 'Harga add-on');
            price.dataset.addonPrice = '';
            price.value = addon.price ?? '';
            price.className = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white';

            const remove = document.createElement('button');
            remove.type = 'button';
            remove.textContent = 'Hapus';
            remove.setAttribute('aria-label', 'Hapus add-on');
            remove.className = 'min-h-11 min-w-11 rounded-lg px-2 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950';
            remove.addEventListener('click', () => row.remove());

            row.append(id, name, price, remove);
            container.append(row);
        }

        function setTenantMenuAddons(addons = []) {
            const container = document.getElementById('tenantAddOnsContainer');
            container.replaceChildren();
            addons.forEach((addon) => addTenantAddOnRow(addon));
        }

        function openTenantMenuDialog(item = null) {
            const form = document.getElementById('tenantMenuForm');
            form.reset();
            clearTenantMenuFormMessage();
            document.getElementById('tenantMenuId').value = item?.id || '';
            document.getElementById('tenantMenuDialogTitle').textContent = item ? 'Edit Menu' : 'Tambah Menu Baru';
            document.getElementById('tenantMenuName').value = item?.nama_menu || '';
            document.getElementById('tenantMenuPrice').value = item?.harga ?? '';
            document.getElementById('tenantMenuCategory').value = item?.kategori || '';
            setTenantMenuAddons(Array.isArray(item?.add_ons) ? item.add_ons : []);
            document.getElementById('tenantMenuPhotoHelp').textContent = item?.foto_url
                ? 'Foto saat ini tersimpan. Pilih file baru jika ingin menggantinya (PNG, JPEG, atau WebP, maks. 5 MB).'
                : 'PNG, JPEG, atau WebP, maksimal 5 MB.';
            document.getElementById('tenantMenuDialog').showModal();
            document.getElementById('tenantMenuName').focus();
        }

        function readTenantMenuAddons() {
            const rows = document.getElementById('tenantAddOnsContainer').children;
            const addons = [];
            for (const row of rows) {
                const name = row.querySelector('[data-addon-name]').value.trim();
                const rawPrice = row.querySelector('[data-addon-price]').value;
                if (!name && !rawPrice) continue;
                const price = Number(rawPrice);
                if (!name || name.length > 120) {
                    throw new Error('Nama setiap add-on wajib diisi dan maksimal 120 karakter.');
                }
                if (rawPrice === '' || !Number.isSafeInteger(price) || price < 0) {
                    throw new Error(`Harga add-on "${name}" harus berupa bilangan bulat minimal 0.`);
                }
                addons.push({
                    id: row.querySelector('[data-addon-id]').value || crypto.randomUUID(),
                    name,
                    price
                });
            }
            if (addons.length > 20) throw new Error('Maksimal 20 add-on per menu.');
            return addons;
        }

        function readTenantMenuFields() {
            if (typeof activeTenantId !== 'string' || !activeTenantId.trim()) {
                throw new Error('Tenant belum terverifikasi. Muat ulang dashboard dan coba lagi.');
            }
            const namaMenu = document.getElementById('tenantMenuName').value.trim();
            const kategori = document.getElementById('tenantMenuCategory').value.trim();
            const hargaInput = document.getElementById('tenantMenuPrice').value;
            const harga = Number(hargaInput);
            if (!namaMenu || namaMenu.length > 120) throw new Error('Nama menu wajib diisi dan maksimal 120 karakter.');
            if (!kategori || kategori.length > 80) throw new Error('Kategori wajib diisi dan maksimal 80 karakter.');
            if (!hargaInput || !Number.isSafeInteger(harga) || harga < 0) {
                throw new Error('Harga harus berupa bilangan bulat yang valid.');
            }
            return {
                tenant_id: activeTenantId,
                nama_menu: namaMenu,
                harga,
                kategori,
                add_ons: readTenantMenuAddons()
            };
        }

        function validateTenantMenuPhoto(file) {
            if (!file) return;
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                throw new Error('Gunakan foto PNG, JPEG, atau WebP.');
            }
            if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran foto maksimal 5 MB.');
        }

        async function removeTenantMenuImagePath(path) {
            const { error } = await db.storage.from('menu-images').remove([path]);
            return error ? `Gagal membersihkan foto: ${error.message}` : null;
        }

        function getOwnedTenantMenuImagePath(imageUrl) {
            if (typeof imageUrl !== 'string' || !imageUrl) return null;
            let url;
            try {
                url = new URL(imageUrl);
            } catch {
                return null;
            }
            const marker = '/storage/v1/object/public/menu-images/';
            const markerIndex = url.pathname.indexOf(marker);
            if (markerIndex < 0) return null;
            let path;
            try {
                path = url.pathname
                    .slice(markerIndex + marker.length)
                    .split('/')
                    .map(decodeURIComponent)
                    .join('/');
            } catch {
                return null;
            }
            return path.split('/')[0] === activeTenantId ? path : null;
        }

        async function removeTenantMenuImage(imageUrl) {
            const path = getOwnedTenantMenuImagePath(imageUrl);
            return path ? removeTenantMenuImagePath(path) : null;
        }

        async function uploadTenantMenuPhoto(file) {
            validateTenantMenuPhoto(file);
            const extensionByType = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
            const path = `${activeTenantId}/${crypto.randomUUID()}.${extensionByType[file.type]}`;
            const { data, error } = await db.storage.from('menu-images').upload(path, file, {
                cacheControl: '3600',
                contentType: file.type,
                upsert: false
            });
            if (error) throw new Error(`Foto gagal diunggah: ${error.message}`);
            if (!data?.path) throw new Error('Foto berhasil diunggah tetapi lokasi penyimpanannya tidak diterima.');
            const { data: publicUrl } = db.storage.from('menu-images').getPublicUrl(data.path);
            if (!publicUrl?.publicUrl) {
                const cleanupError = await removeTenantMenuImagePath(data.path);
                throw new Error(`URL foto tidak tersedia.${cleanupError ? ` ${cleanupError}` : ''}`);
            }
            return { path: data.path, url: publicUrl.publicUrl };
        }

        async function refreshTenantMenuAfterMutation(successMessage, cleanupMessage = null) {
            let refreshed;
            try {
                refreshed = await loadTenantMenu();
            } catch (error) {
                const refreshError = error instanceof Error ? error.message : 'kesalahan jaringan tidak diketahui';
                showMessage(
                    `Perubahan menu tersimpan, tetapi daftar gagal dimuat ulang: ${refreshError}${cleanupMessage ? ` ${cleanupMessage}` : ''}`,
                    true
                );
                return;
            }
            if (!refreshed) {
                if (cleanupMessage) showMessage(`${message.textContent} ${cleanupMessage}`, true);
                return;
            }
            showMessage(
                cleanupMessage ? `${successMessage} ${cleanupMessage}` : successMessage,
                Boolean(cleanupMessage)
            );
        }

        function setTenantMenuCardBusy(button, isBusy) {
            button.closest('.tenant-menu-item')?.querySelectorAll('button[data-menu-action]').forEach((action) => {
                action.disabled = isBusy;
            });
        }

        async function saveTenantMenu(event) {
            event.preventDefault();
            const submitButton = document.getElementById('saveTenantMenuButton');
            const closeButtons = [
                document.getElementById('closeTenantMenuDialog'),
                document.getElementById('cancelTenantMenuDialog')
            ];
            const id = document.getElementById('tenantMenuId').value.trim();
            const existingItem = id ? tenantMenuItems.find((item) => item.id === id) : null;
            if (id && !existingItem) {
                setTenantMenuFormMessage('Menu tidak ditemukan pada daftar terbaru. Muat ulang lalu coba lagi.', true);
                return;
            }
            const file = document.getElementById('tenantMenuPhoto').files?.[0] || null;
            let uploadedImage = null;
            let fields;
            let mutationSucceeded = false;
            clearTenantMenuFormMessage();
            submitButton.disabled = true;
            closeButtons.forEach((button) => {
                button.disabled = true;
            });
            submitButton.textContent = file ? 'Mengunggah foto...' : 'Menyimpan...';
            try {
                fields = readTenantMenuFields();
                validateTenantMenuPhoto(file);
                if (file) {
                    uploadedImage = await uploadTenantMenuPhoto(file);
                    fields.foto_url = uploadedImage.url;
                    submitButton.textContent = 'Menyimpan menu...';
                }
                if (id) {
                    const { data, error } = await db
                        .from('menu_items')
                        .update(fields)
                        .eq('id', id)
                        .eq('tenant_id', activeTenantId)
                        .select('id')
                        .maybeSingle();
                    if (error) throw new Error(`Menu gagal diperbarui: ${error.message}`);
                    if (!data?.id) throw new Error('Menu tidak ditemukan atau tidak dapat diperbarui oleh akun ini.');
                } else {
                    const { data, error } = await db
                        .from('menu_items')
                        .insert({ ...fields, tersedia: true, waktu_persiapan: 0 })
                        .select('id')
                        .maybeSingle();
                    if (error) throw new Error(`Menu gagal ditambahkan: ${error.message}`);
                    if (!data?.id) throw new Error('Menu gagal ditambahkan: ID menu baru tidak diterima.');
                }
                mutationSucceeded = true;
            } catch (error) {
                let cleanupMessage = null;
                if (uploadedImage?.path) {
                    try {
                        cleanupMessage = await removeTenantMenuImagePath(uploadedImage.path);
                    } catch (cleanupError) {
                        cleanupMessage = `Foto baru gagal dibersihkan: ${cleanupError.message || cleanupError}`;
                    }
                }
                const errorMessage = error instanceof Error ? error.message : 'Terjadi kesalahan saat menyimpan menu.';
                setTenantMenuFormMessage([errorMessage, cleanupMessage].filter(Boolean).join(' '), true);
            } finally {
                submitButton.disabled = false;
                submitButton.textContent = 'Simpan Menu';
                closeButtons.forEach((button) => {
                    button.disabled = false;
                });
            }
            if (!mutationSucceeded) return;
            document.getElementById('tenantMenuDialog').close();
            let cleanupMessage = null;
            if (uploadedImage && existingItem?.foto_url) {
                try {
                    cleanupMessage = await removeTenantMenuImage(existingItem.foto_url);
                } catch (error) {
                    cleanupMessage = `Menu tersimpan, tetapi foto lama gagal dihapus: ${error.message || error}`;
                }
            }
            await refreshTenantMenuAfterMutation(`Menu berhasil ${id ? 'diperbarui' : 'ditambahkan'}.`, cleanupMessage);
        }

        async function toggleTenantMenuAvailability(item, button) {
            setTenantMenuCardBusy(button, true);
            try {
                const { data, error } = await db
                    .from('menu_items')
                    .update({ tersedia: !item.tersedia })
                    .eq('id', item.id)
                    .eq('tenant_id', activeTenantId)
                    .select('id')
                    .maybeSingle();
                if (error) throw new Error(`Status stok gagal diubah: ${error.message}`);
                if (!data?.id) throw new Error('Menu tidak ditemukan atau tidak dapat diubah oleh akun ini.');
                await refreshTenantMenuAfterMutation(`Status "${item.nama_menu}" diubah menjadi ${item.tersedia ? 'Habis' : 'Tersedia'}.`);
            } catch (error) {
                showMessage(error instanceof Error ? error.message : 'Terjadi kesalahan saat mengubah status stok.', true);
            } finally {
                setTenantMenuCardBusy(button, false);
            }
        }

        async function deleteTenantMenu(item, button) {
            if (!window.confirm(`Hapus menu "${item.nama_menu}"? Tindakan ini tidak dapat dibatalkan.`)) return;
            setTenantMenuCardBusy(button, true);
            try {
                const { data, error } = await db
                    .from('menu_items')
                    .delete()
                    .eq('id', item.id)
                    .eq('tenant_id', activeTenantId)
                    .select('id')
                    .maybeSingle();
                if (error) throw new Error(`Menu gagal dihapus: ${error.message}`);
                if (!data?.id) throw new Error('Menu tidak ditemukan atau tidak dapat dihapus oleh akun ini.');
                let cleanupMessage = null;
                try {
                    cleanupMessage = await removeTenantMenuImage(item.foto_url);
                } catch (error) {
                    cleanupMessage = `Menu terhapus, tetapi foto gagal dihapus: ${error.message || error}`;
                }
                await refreshTenantMenuAfterMutation(`Menu "${item.nama_menu}" berhasil dihapus.`, cleanupMessage);
            } catch (error) {
                showMessage(error instanceof Error ? error.message : 'Terjadi kesalahan saat menghapus menu.', true);
            } finally {
                setTenantMenuCardBusy(button, false);
            }
        }

        document.getElementById('tenantMenuList')?.addEventListener('click', (event) => {
            if (!(event.target instanceof Element)) return;
            const button = event.target.closest('button[data-menu-action]');
            if (!button || button.disabled) return;
            const item = tenantMenuItems.find((menu) => menu.id === button.dataset.menuId);
            if (!item) {
                showMessage('Menu tidak ditemukan pada daftar terbaru. Muat ulang daftar menu.', true);
                loadTenantMenu().catch((error) => {
                    showMessage(`Gagal memuat ulang daftar menu: ${error.message || error}`, true);
                });
                return;
            }
            if (button.dataset.menuAction === 'edit') {
                openTenantMenuDialog(item);
            } else if (button.dataset.menuAction === 'toggle-stock') {
                toggleTenantMenuAvailability(item, button);
            } else if (button.dataset.menuAction === 'delete') {
                deleteTenantMenu(item, button);
            }
        });

        async function updateOrder(order, status, rejectionReason, actionButton) {
            if (
                typeof activeTenantId !== 'string'
                || !activeTenantId.trim()
                || typeof order?.id !== 'string'
                || !order.id.trim()
                || order.tenant_id !== activeTenantId
            ) {
                showMessage('ID pesanan atau tenant tidak valid. Muat ulang daftar pesanan dan coba lagi.', true);
                return;
            }
            if (status === 'Dibatalkan' && !CANCELLABLE_ORDER_STATUSES.includes(order.status)) {
                showMessage('Pesanan ini sudah tidak dapat dibatalkan.', true);
                await loadOrders();
                return;
            }
            if (status === 'Dibatalkan' && (!rejectionReason || rejectionReason.length > 500)) {
                showMessage('Alasan pembatalan wajib diisi dan maksimal 500 karakter.', true);
                return;
            }
            const changes = { status };
            if (status === 'Dibatalkan') changes.alasan_pembatalan = rejectionReason;
            if (actionButton) actionButton.disabled = true;
            let updatedOrder;
            let error;
            try {
                let updateRequest = db
                    .from('orders')
                    .update(changes)
                    .eq('id', order.id)
                    .eq('tenant_id', activeTenantId);
                if (status === 'Dibatalkan') {
                    updateRequest = updateRequest.in('status', CANCELLABLE_ORDER_STATUSES);
                }
                ({ data: updatedOrder, error } = await updateRequest.select('id').maybeSingle());
            } catch (requestError) {
                console.error(`Permintaan update status pesanan ${order.id} gagal:`, requestError);
                if (actionButton) actionButton.disabled = false;
                const errorMessage = requestError instanceof Error ? requestError.message : String(requestError);
                showMessage(`Status pesanan gagal diperbarui: ${errorMessage}`, true);
                return;
            }
            if (error) {
                console.error('Update status pesanan gagal.', {
                    orderId: order.id,
                    tenantId: activeTenantId,
                    requestedStatus: status,
                    code: error.code,
                    message: error.message,
                    details: error.details,
                    hint: error.hint,
                    error,
                });
                if (actionButton) actionButton.disabled = false;
                const errorDetails = [error.message, error.details, error.hint, error.code && `Kode: ${error.code}`]
                    .filter(Boolean)
                    .join(' — ');
                showMessage(`Status pesanan gagal diperbarui: ${errorDetails}`, true);
                return;
            }
            if (!updatedOrder) {
                console.error('Update tidak mengembalikan baris pesanan.', {
                    orderId: order.id,
                    tenantId: activeTenantId,
                    requestedStatus: status,
                    currentStatus: order.status,
                    explanation: 'ID/tenant tidak cocok, atau policy UPDATE/SELECT RLS tidak mengizinkan baris.',
                });
                if (actionButton) actionButton.disabled = false;
                showMessage(
                    `Status pesanan ${order.nomor_pesanan} tidak berubah: database tidak mengembalikan baris yang cocok. Periksa ID pesanan, tenant, dan policy SELECT/UPDATE RLS yang aktif.`,
                    true
                );
                await loadOrders();
                return;
            }
            const localOrder = tenantOrders.find((item) => item.id === order.id);
            if (localOrder) {
                localOrder.status = status;
                if (status === 'Dibatalkan') localOrder.alasan_pembatalan = rejectionReason;
                renderOrders(tenantOrders);
            }
            if (status === 'Dibatalkan') {
                try {
                    const { data: notification, error: notificationError } = await db.functions.invoke('notify-order-rejected', {
                        body: { order_id: order.id }
                    });
                    if (notificationError) {
                        console.error('WhatsApp pembatalan pesanan gagal dikirim:', notificationError);
                        showMessage(
                            `Pesanan ${order.nomor_pesanan} dibatalkan, tetapi WhatsApp gagal dikirim: ${notificationError.message}`,
                            true
                        );
                    } else if (notification?.success !== true) {
                        showMessage(`Pesanan ${order.nomor_pesanan} dibatalkan, tetapi WhatsApp gagal dikirim.`, true);
                    } else {
                        showMessage(`Pesanan ${order.nomor_pesanan} dibatalkan dan WhatsApp berhasil dikirim.`, false);
                    }
                } catch (notificationError) {
                    console.error('Permintaan WhatsApp pembatalan pesanan gagal:', notificationError);
                    showMessage(`Pesanan ${order.nomor_pesanan} dibatalkan, tetapi WhatsApp gagal dikirim.`, true);
                }
            } else {
                showMessage(`Status pesanan ${order.nomor_pesanan} diperbarui menjadi ${status}.`, false);
            }
            await Promise.all([loadOrders(), loadTenantMenu()]);
        }

        ordersList?.addEventListener('click', async (event) => {
            if (!(event.target instanceof Element)) return;
            const copyButton = event.target.closest('button.copy-order-number-btn');
            if (!copyButton || !ordersList.contains(copyButton)) return;
            const orderNumber = copyButton.dataset.copyNumber;
            if (!orderNumber) {
                showMessage('Nomor pesanan tidak tersedia untuk disalin.', true);
                return;
            }

            try {
                if (!navigator.clipboard?.writeText) {
                    throw new Error('Clipboard API tidak tersedia di browser ini.');
                }
                await navigator.clipboard.writeText(orderNumber);
                const copyIcon = copyButton.querySelector('[data-copy-number-icon]');
                const copiedIcon = copyButton.querySelector('[data-copy-number-copied-icon]');
                copyIcon?.classList.add('hidden');
                copiedIcon?.classList.remove('hidden');
                copyButton.setAttribute('aria-label', 'Nomor pesanan tersalin');
                showMessage('Nomor pesanan berhasil disalin.', false);
                window.setTimeout(() => {
                    if (!copyButton.isConnected) return;
                    copyIcon?.classList.remove('hidden');
                    copiedIcon?.classList.add('hidden');
                    copyButton.setAttribute('aria-label', 'Salin nomor pesanan');
                }, 2000);
            } catch (error) {
                console.error('Gagal menyalin nomor pesanan:', error);
                showMessage('Nomor pesanan gagal disalin. Silakan salin secara manual.', true);
            }
        });

        ordersList?.addEventListener('click', async (event) => {
            if (!(event.target instanceof Element)) return;
            const button = event.target.closest('button[data-order-action]');
            if (!button || !ordersList.contains(button)) return;

            const orderId = button.dataset.orderId;
            if (!orderId) {
                console.error('Tombol tindakan pesanan tidak memiliki ID pesanan.');
                showMessage('ID pesanan tidak ditemukan. Muat ulang daftar pesanan.', true);
                return;
            }
            const order = tenantOrders.find((item) => item.id === orderId);
            if (!order) {
                console.error(`Pesanan ${orderId} tidak ditemukan pada daftar yang sedang ditampilkan.`);
                showMessage('Data pesanan sudah berubah. Daftar pesanan sedang dimuat ulang.', true);
                loadOrders();
                return;
            }

            if (button.dataset.orderAction === 'chat-buyer') {
                if (typeof order.token_pesanan !== 'string' || !order.token_pesanan.trim()) {
                    showMessage('Token pesanan tidak tersedia. Muat ulang daftar pesanan.', true);
                    return;
                }
                orderChat.open(order.token_pesanan, 'tenant');
                return;
            }

            if (button.dataset.orderAction === 'cancel-order') {
                if (!CANCELLABLE_ORDER_STATUSES.includes(order.status)) {
                    showMessage('Pesanan ini sudah tidak dapat dibatalkan.', true);
                    await loadOrders();
                    return;
                }
                const enteredReason = window.prompt('Alasan Pembatalan');
                if (enteredReason === null) return;
                const rejectionReason = enteredReason.trim();
                if (!rejectionReason || rejectionReason.length > 500) {
                    showMessage('Alasan pembatalan wajib diisi dan maksimal 500 karakter.', true);
                    return;
                }
                await updateOrder(order, 'Dibatalkan', rejectionReason, button);
                return;
            }

            const nextStatus = button.dataset.nextStatus;
            if (!nextStatus) {
                console.error(`Tombol tindakan pesanan ${orderId} tidak memiliki status tujuan.`);
                showMessage('Status tujuan pesanan tidak ditemukan. Muat ulang daftar pesanan.', true);
                return;
            }
            updateOrder(order, nextStatus, undefined, button);
        });

        function renderOrders(orders) {
            tenantOrders = orders;
            if (document.getElementById('tenantStatsPeriod')) renderTenantStats();

            const activeOrders = orders.filter((order) => ACTIVE_ORDER_STATUSES.includes(order.status));
            ordersList.replaceChildren();
            if (!activeOrders.length) {
                orderChat?.setUnreadTargets([]);
                addText(ordersList, 'p', 'p-6 text-sm text-slate-500', 'Belum ada pesanan aktif.');
                return;
            }

            const chatTargets = [];
            activeOrders.forEach((order) => {
                if (typeof order.id !== 'string' || !order.id.trim()) {
                    console.error('Pesanan diabaikan saat dirender karena ID tidak valid.');
                    return;
                }
                const row = document.createElement('article');
                row.className = 'tenant-order-row ui-enter flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:gap-4 sm:p-5';
                row.dataset.orderId = order.id;

                const header = document.createElement('header');
                header.className = 'mb-1 flex items-center justify-between gap-2';
                addText(header, 'h3', 'text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400', 'Kartu Pesanan Aktif');
                const status = addText(
                    header,
                    'span',
                    `inline-flex max-w-full items-center rounded-lg border px-2.5 py-1 text-xs font-bold ${statusBadgeClass(order.status)}`,
                    order.status
                );
                status.setAttribute('aria-label', `Status: ${order.status}`);
                header.append(status);
                row.append(header);

                const identity = document.createElement('div');
                identity.className = 'mb-1 flex min-w-0 items-start justify-between gap-2';
                const queue = document.createElement('div');
                queue.className = 'flex min-w-0 flex-col items-start gap-1';
                addText(
                    queue,
                    'span',
                    'inline-flex items-center rounded-lg border border-amber-300 bg-amber-100 px-3 py-1 text-sm font-black text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-300',
                    `ANTREAN ${order.nomor_antrean || 'Belum tersedia'}`
                );
                addText(
                    queue,
                    'span',
                    'text-xs text-slate-500 dark:text-slate-400',
                    `[${order.status}] · ${formatDashboardOrderTime(order.created_at)}`
                );
                identity.append(queue);

                const orderNumber = typeof order.nomor_pesanan === 'string' ? order.nomor_pesanan : '';
                const orderNumberGroup = document.createElement('div');
                orderNumberGroup.className = 'flex min-w-0 items-center gap-1';
                addText(
                    orderNumberGroup,
                    'span',
                    'break-all font-mono text-sm font-semibold text-slate-700 dark:text-slate-200',
                    `Pesanan #${orderNumber || '—'}`
                );
                const copyButton = document.createElement('button');
                copyButton.type = 'button';
                copyButton.className = 'copy-order-number-btn inline-flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:hover:bg-slate-700 dark:hover:text-slate-200';
                copyButton.dataset.copyNumber = orderNumber;
                copyButton.disabled = !orderNumber;
                copyButton.setAttribute('aria-label', 'Salin nomor pesanan');

                const copyIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                copyIcon.setAttribute('viewBox', '0 0 24 24');
                copyIcon.setAttribute('fill', 'none');
                copyIcon.setAttribute('stroke', 'currentColor');
                copyIcon.setAttribute('stroke-width', '1.8');
                copyIcon.setAttribute('class', 'h-4 w-4');
                copyIcon.setAttribute('aria-hidden', 'true');
                copyIcon.dataset.copyNumberIcon = '';
                const copyRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
                copyRect.setAttribute('x', '8');
                copyRect.setAttribute('y', '8');
                copyRect.setAttribute('width', '13');
                copyRect.setAttribute('height', '13');
                copyRect.setAttribute('rx', '2');
                const copyPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                copyPath.setAttribute('d', 'M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3');
                copyIcon.append(copyRect, copyPath);

                const copiedIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                copiedIcon.setAttribute('viewBox', '0 0 24 24');
                copiedIcon.setAttribute('fill', 'none');
                copiedIcon.setAttribute('stroke', 'currentColor');
                copiedIcon.setAttribute('stroke-width', '2');
                copiedIcon.setAttribute('class', 'hidden h-4 w-4');
                copiedIcon.setAttribute('aria-hidden', 'true');
                copiedIcon.dataset.copyNumberCopiedIcon = '';
                const copiedPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                copiedPath.setAttribute('stroke-linecap', 'round');
                copiedPath.setAttribute('stroke-linejoin', 'round');
                copiedPath.setAttribute('d', 'm5 12 4 4L19 6');
                copiedIcon.append(copiedPath);
                copyButton.append(copyIcon, copiedIcon);
                orderNumberGroup.append(copyButton);
                identity.append(orderNumberGroup);
                row.append(identity);

                const customer = document.createElement('p');
                customer.className = 'flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200';
                if (order.mahasiswa_id == null) {
                    addText(customer, 'span', 'rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-200', 'Guest');
                } else {
                    addText(customer, 'span', 'rounded-full bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300', 'Mahasiswa');
                    addText(customer, 'span', '', order.nama_mahasiswa || 'Mahasiswa');
                }
                if (order.phone) addText(customer, 'span', 'text-xs text-slate-500 dark:text-slate-400', order.phone);
                row.append(customer);

                const itemDetails = document.createElement('div');
                itemDetails.className = 'mb-1 space-y-1';
                if (order.order_items?.length) {
                    order.order_items.forEach((item) => {
                        addText(
                            itemDetails,
                            'p',
                            'text-base font-bold text-slate-900 dark:text-slate-100',
                            `${item.jumlah}× ${item.nama_menu}`
                        );
                        const addons = normalizeOrderAddons(item.add_ons);
                        addons.forEach((addon) => {
                            const addonPrice = addon.price === null
                                ? null
                                : addon.price === 0
                                    ? 'Gratis'
                                    : `+ ${formatRupiah(addon.price)}`;
                            addText(
                                itemDetails,
                                'p',
                                'text-sm text-slate-600 dark:text-slate-400',
                                `↳ ${addon.name}${addonPrice ? `: ${addonPrice}` : ''}`
                            );
                        });
                        if (item.catatan) {
                            addText(itemDetails, 'p', 'text-sm text-slate-600 dark:text-slate-400', `↳ Catatan: ${item.catatan}`);
                        }
                    });
                } else {
                    addText(itemDetails, 'p', 'text-sm text-slate-500 dark:text-slate-400', 'Rincian menu tidak tersedia.');
                }
                row.append(itemDetails);

                const isDelivery = order.tipe_pesanan === 'antar';
                const orderMeta = document.createElement('div');
                orderMeta.className = 'mb-1 flex flex-wrap items-center gap-2';
                const orderTypeBadge = addText(
                    orderMeta,
                    'span',
                    `inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-bold ${orderTypeBadgeClass(order.tipe_pesanan)}`,
                    isDelivery ? 'Antar' : 'Ambil'
                );
                orderTypeBadge.setAttribute('aria-label', `Tipe pesanan: ${isDelivery ? 'Antar' : 'Ambil'}`);
                const desiredTime = formatDesiredOrderTime(order.waktu_diinginkan);
                if (desiredTime) {
                    const estimate = document.createElement('span');
                    estimate.className = 'text-sm text-slate-600 dark:text-slate-400';
                    estimate.append(document.createTextNode(`Estimasi ${isDelivery ? 'Pengantaran' : 'Pengambilan'}: `));
                    addText(estimate, 'strong', 'font-bold text-slate-900 dark:text-slate-100', `${desiredTime} WIB`);
                    orderMeta.append(estimate);
                }
                row.append(orderMeta);

                if (isDelivery) {
                    const deliveryAddressCard = document.createElement('div');
                    deliveryAddressCard.className = 'mb-1 min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/60';
                    addText(deliveryAddressCard, 'p', 'mb-1 text-xs font-semibold text-slate-500 dark:text-slate-400', 'Alamat Pengantaran');
                    addText(
                        deliveryAddressCard,
                        'p',
                        'break-words text-sm text-slate-800 dark:text-slate-100',
                        order.alamat_antar || 'Alamat belum tersedia.'
                    );
                    row.append(deliveryAddressCard);
                }

                const paymentSection = document.createElement('div');
                paymentSection.className = 'mb-1 flex items-center gap-2';
                const paymentBadge = addText(
                    paymentSection,
                    'span',
                    `inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-bold ${paymentBadgeClass(order.metode_pembayaran)}`,
                    order.metode_pembayaran === 'tunai' ? 'Tunai' : 'QRIS'
                );
                paymentBadge.setAttribute('aria-label', `Metode pembayaran: ${order.metode_pembayaran === 'tunai' ? 'Tunai' : 'QRIS'}`);
                row.append(paymentSection);

                if (order.status === 'Dibatalkan' && order.alasan_pembatalan) {
                    addText(
                        row,
                        'p',
                        'mb-1 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-300',
                        `Alasan penolakan: ${order.alasan_pembatalan}`
                    );
                }
                if (order.status === 'Menunggu Verifikasi') {
                    addText(
                        row,
                        'p',
                        'mb-1 text-xs text-slate-600 dark:text-slate-400',
                        'Periksa nominal dan detail bukti transfer sebelum memverifikasi pembayaran.'
                    );
                    if (order.bukti_transfer) {
                        const proofLink = document.createElement('a');
                        proofLink.href = order.bukti_transfer;
                        proofLink.target = '_blank';
                        proofLink.rel = 'noopener noreferrer';
                        proofLink.className = 'mb-1 inline-block';
                        const proofImage = document.createElement('img');
                        proofImage.src = order.bukti_transfer;
                        proofImage.alt = `Bukti transfer pesanan ${order.nomor_pesanan}`;
                        proofImage.loading = 'lazy';
                        proofImage.className = 'max-h-48 max-w-full rounded-lg border border-slate-200 object-contain dark:border-slate-700';
                        proofLink.append(proofImage);
                        row.append(proofLink);
                    } else {
                        addText(
                            row,
                            'p',
                            'mb-1 text-xs font-semibold text-rose-600 dark:text-rose-300',
                            'Bukti transfer belum tersedia.'
                        );
                    }
                }

                const total = document.createElement('div');
                total.className = 'mb-1 flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-700';
                addText(total, 'span', 'text-sm text-slate-600 dark:text-slate-400', 'Total Pembayaran');
                addText(total, 'span', 'text-xl font-black text-slate-900 dark:text-slate-100', formatRupiah(order.total));
                row.append(total);

                const actions = document.createElement('div');
                actions.className = 'space-y-2';
                const primaryActionClass = 'tenant-order-action inline-flex min-h-[48px] w-full items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:bg-blue-600 dark:text-white dark:hover:bg-blue-700';
                if (order.status === 'Menunggu Verifikasi') {
                    const verifyButton = document.createElement('button');
                    verifyButton.type = 'button';
                    verifyButton.className = primaryActionClass;
                    verifyButton.textContent = 'Verifikasi Pembayaran';
                    verifyButton.dataset.orderAction = 'update-status';
                    verifyButton.dataset.orderId = order.id;
                    verifyButton.dataset.nextStatus = 'Diproses';
                    actions.append(verifyButton);

                } else if (order.status === 'Menunggu') {
                    const action = document.createElement('button');
                    action.type = 'button';
                    action.className = primaryActionClass;
                    action.textContent = order.metode_pembayaran === 'tunai' ? 'Terima & Proses' : 'Terima Pesanan';
                    action.dataset.orderAction = 'update-status';
                    action.dataset.orderId = order.id;
                    action.dataset.nextStatus = 'Diproses';
                    actions.append(action);
                } else if (order.status === 'Diproses') {
                    const action = document.createElement('button');
                    action.type = 'button';
                    action.className = primaryActionClass;
                    action.textContent = 'Siap Diambil';
                    action.dataset.orderAction = 'update-status';
                    action.dataset.orderId = order.id;
                    action.dataset.nextStatus = 'Siap diambil';
                    actions.append(action);
                } else if (order.status === 'Siap diambil') {
                    const action = document.createElement('button');
                    action.type = 'button';
                    action.className = primaryActionClass;
                    action.textContent = 'Selesaikan Pesanan';
                    action.dataset.orderAction = 'update-status';
                    action.dataset.orderId = order.id;
                    action.dataset.nextStatus = 'Selesai';
                    actions.append(action);
                }
                const canCancel = CANCELLABLE_ORDER_STATUSES.includes(order.status);
                const secondaryActions = document.createElement('div');
                secondaryActions.className = 'grid grid-cols-2 gap-2';
                const chatButton = document.createElement('button');
                chatButton.type = 'button';
                chatButton.className = `tenant-order-action inline-flex min-h-[44px] min-w-0 items-center justify-center rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm font-bold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800${canCancel ? '' : ' col-span-2'}`;
                chatButton.textContent = 'Chat Pembeli';
                chatButton.dataset.orderAction = 'chat-buyer';
                chatButton.dataset.orderId = order.id;
                const unreadBadge = document.createElement('span');
                unreadBadge.className = 'absolute -right-1 -top-1 hidden min-h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 py-0.5 text-xs font-bold leading-none text-white';
                unreadBadge.setAttribute('aria-live', 'polite');
                unreadBadge.setAttribute('aria-label', '0 pesan belum dibaca');
                chatButton.classList.add('relative');
                chatButton.append(unreadBadge);
                if (typeof order.token_pesanan === 'string') {
                    chatTargets.push({
                        token: order.token_pesanan,
                        role: 'tenant',
                        badge: unreadBadge,
                    });
                }
                secondaryActions.append(chatButton);

                if (canCancel) {
                    const cancelButton = document.createElement('button');
                    cancelButton.type = 'button';
                    cancelButton.className = 'tenant-order-action inline-flex min-h-[44px] min-w-0 items-center justify-center rounded-lg border border-rose-300 bg-transparent px-3 py-2 text-sm font-bold text-rose-700 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:border-rose-500/50 dark:text-rose-300 dark:hover:bg-rose-500/10';
                    cancelButton.textContent = 'Batalkan';
                    cancelButton.dataset.orderAction = 'cancel-order';
                    cancelButton.dataset.orderId = order.id;
                    secondaryActions.append(cancelButton);
                }
                actions.append(secondaryActions);
                row.append(actions);
                ordersList.append(row);
            });
            orderChat?.setUnreadTargets(chatTargets);
        }

        async function loadOrders() {
            if (typeof activeTenantId !== 'string' || !activeTenantId.trim()) return;
            const { data: orders, error } = await db
                .from('orders')
                .select('id, tenant_id, token_pesanan, nomor_pesanan, nomor_antrean, mahasiswa_id, nama_mahasiswa, phone, status, total, created_at, metode_pembayaran, tipe_pesanan, alamat_antar, waktu_diinginkan, bukti_transfer, alasan_pembatalan, order_items(id, nama_menu, harga_satuan, jumlah, subtotal, catatan, add_ons)')
                .eq('tenant_id', activeTenantId)
                .order('id', { ascending: false });
            if (error) {
                showMessage(`Gagal memuat pesanan: ${error.message}`, true);
                return;
            }
            const loadedOrders = orders || [];
            if (ordersList) {
                renderOrders(loadedOrders);
            } else {
                tenantOrders = loadedOrders;
                renderTenantStats();
            }
        }

        async function loadDashboardActiveOrders() {
            if (page !== 'beranda' || typeof activeTenantId !== 'string' || !activeTenantId.trim()) return;
            const recentOrders = document.getElementById('recentOrdersList');
            if (!recentOrders) return;

            const requestRevision = ++dashboardOrdersRevision;
            const { data: orders, error } = await db
                .from('orders')
                .select('nomor_antrean, status, nama_mahasiswa, phone, created_at, metode_pembayaran, tipe_pesanan')
                .eq('tenant_id', activeTenantId)
                .in('status', ACTIVE_ORDER_STATUSES)
                .order('created_at', { ascending: false, nullsFirst: false })
                .limit(5);
            if (requestRevision !== dashboardOrdersRevision) return;
            if (error) {
                showMessage(`Gagal memuat pesanan aktif: ${error.message}`, true);
                recentOrders.replaceChildren();
                const errorMessage = addText(
                    recentOrders,
                    'p',
                    'rounded-xl border border-rose-300 bg-rose-50 p-5 text-sm font-semibold text-rose-800 md:col-span-2',
                    'Pesanan aktif gagal dimuat. Coba muat ulang halaman.'
                );
                errorMessage.setAttribute('role', 'alert');
                return;
            }
            renderRecentOrders(orders || []);
        }

        function createHistorySvg(className, attributes = {}) {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('viewBox', '0 0 24 24');
            svg.setAttribute('class', className);
            svg.setAttribute('aria-hidden', 'true');
            Object.entries(attributes).forEach(([name, value]) => svg.setAttribute(name, value));
            return svg;
        }

        function addHistorySvgPath(svg, d, attributes = {}) {
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', d);
            Object.entries(attributes).forEach(([name, value]) => path.setAttribute(name, value));
            svg.append(path);
            return path;
        }

        function formatHistoryCardDate(value) {
            const date = new Date(value);
            if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
            const parts = new Intl.DateTimeFormat('id-ID', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Asia/Jakarta',
                hourCycle: 'h23',
            }).formatToParts(date);
            const getPart = (type) => parts.find((part) => part.type === type)?.value || '';
            return `${getPart('day')} ${getPart('month')}, ${getPart('hour')}.${getPart('minute')}`;
        }

        function renderHistoryEmptyState(historyList, hasDateFilter) {
            const emptyState = document.createElement('div');
            emptyState.className = 'rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-900/40';
            const icon = createHistorySvg('mx-auto h-12 w-12 text-slate-400 dark:text-slate-500', {
                fill: 'none',
                stroke: 'currentColor',
                'stroke-width': '1.6',
            });
            addHistorySvgPath(
                icon,
                'M3 8.25A2.25 2.25 0 0 1 5.25 6h13.5A2.25 2.25 0 0 1 21 8.25v9.5A2.25 2.25 0 0 1 18.75 20H5.25A2.25 2.25 0 0 1 3 17.75v-9.5Zm0 .25 7.72 5.15a2.25 2.25 0 0 0 2.5 0L21 8.5',
                { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
            );
            emptyState.append(icon);
            addText(emptyState, 'h3', 'mt-4 text-base font-bold text-slate-900 dark:text-slate-100', 'Belum ada riwayat pesanan');
            addText(
                emptyState,
                'p',
                'mx-auto mt-1 max-w-xl text-sm text-slate-600 dark:text-slate-400',
                hasDateFilter
                    ? 'Tidak ada pesanan selesai pada rentang tanggal yang dipilih. Coba perluas filter atau reset tanggal.'
                    : 'Riwayat akan muncul di sini setelah pesanan selesai atau dibatalkan.'
            );
            const activeOrdersLink = addText(
                emptyState,
                'a',
                'mt-5 inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100 dark:hover:bg-slate-600',
                'Lihat Pesanan Aktif'
            );
            activeOrdersLink.href = '/tenant-pesanan';
            historyList.append(emptyState);
        }

        function renderOrderHistory(historyList, historyOrders) {
            historyOrders.forEach((order) => {
                const card = document.createElement('article');
                card.className = 'tenant-history-card rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-5';
                card.dataset.orderId = order.id;

                const header = document.createElement('header');
                header.className = 'mb-2 flex items-start justify-between gap-3';
                const summary = document.createElement('div');
                summary.className = 'flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1';
                addText(
                    summary,
                    'span',
                    'text-2xl font-black text-slate-900 dark:text-slate-100 sm:text-3xl',
                    `# ${order.nomor_antrean || '—'}`
                );
                addText(
                    summary,
                    'span',
                    'text-lg font-bold text-slate-900 dark:text-slate-100 sm:text-xl',
                    formatRupiah(order.total)
                );
                header.append(summary);

                const isCancelled = order.status === 'Dibatalkan';
                const status = addText(
                    header,
                    'span',
                    `tenant-history-status-${isCancelled ? 'cancelled' : 'completed'} inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-bold sm:text-sm ${statusBadgeClass(order.status)}`,
                    `${isCancelled ? '✕' : '✓'} ${order.status}`
                );
                status.setAttribute('aria-label', `Status: ${order.status}`);
                card.append(header);

                const review = Array.isArray(order.tenant_reviews) ? order.tenant_reviews[0] : order.tenant_reviews;
                const rating = Number(review?.rating);
                const hasRating = Number.isFinite(rating) && rating > 0;
                const feedback = typeof review?.feedback_text === 'string' ? review.feedback_text.trim() : '';
                const reviewRow = document.createElement('div');
                reviewRow.className = 'mb-2 flex flex-wrap items-center gap-x-2 gap-y-1';
                if (hasRating) {
                    const stars = document.createElement('div');
                    stars.className = 'flex items-center gap-0.5';
                    stars.setAttribute('role', 'img');
                    stars.setAttribute('aria-label', `Rating: ${rating} dari 5`);
                    for (let index = 0; index < 5; index += 1) {
                        const star = createHistorySvg(
                            `h-4 w-4 sm:h-5 sm:w-5 ${index < rating ? 'text-amber-400' : 'text-slate-300 dark:text-slate-600'}`,
                            { fill: 'currentColor' }
                        );
                        addHistorySvgPath(star, 'm12 2.75 2.86 5.8 6.4.93-4.63 4.52 1.09 6.38L12 17.37l-5.72 3.01 1.09-6.38-4.63-4.52 6.4-.93L12 2.75Z');
                        stars.append(star);
                    }
                    reviewRow.append(stars);
                } else {
                    addText(reviewRow, 'span', 'text-sm italic text-slate-400 dark:text-slate-500', 'Belum ada rating dari pelanggan');
                }
                if (feedback) {
                    addText(reviewRow, 'p', 'text-sm italic text-slate-600 dark:text-slate-400', `“${feedback}”`);
                }
                card.append(reviewRow);

                const detailId = `history-detail-${order.id}`;
                const token = typeof order.token_pesanan === 'string' ? order.token_pesanan : '';
                const shortId = token ? `#...${token.slice(-6)}` : 'ID tidak tersedia';
                const expandButton = document.createElement('button');
                expandButton.type = 'button';
                expandButton.className = 'history-expand-toggle inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-left text-xs text-slate-500 transition hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:text-slate-400 dark:hover:text-slate-200 sm:text-sm motion-reduce:transition-none';
                expandButton.setAttribute('aria-expanded', 'false');
                expandButton.setAttribute('aria-controls', detailId);
                expandButton.setAttribute('aria-label', 'Tampilkan detail pesanan');
                addText(
                    expandButton,
                    'span',
                    'min-w-0 break-words',
                    `${formatHistoryCardDate(order.completed_at || order.updated_at || order.created_at)} · ${shortId}`
                );
                const chevron = createHistorySvg('history-expand-chevron h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none', {
                    fill: 'none',
                    stroke: 'currentColor',
                    'stroke-width': '2',
                });
                addHistorySvgPath(chevron, 'm6 9 6 6 6-6', { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
                expandButton.append(chevron);
                card.append(expandButton);

                const detail = document.createElement('div');
                detail.id = detailId;
                detail.className = 'history-detail mt-3 hidden border-t border-slate-200 pt-3 dark:border-slate-700';
                detail.setAttribute('role', 'region');
                detail.setAttribute('aria-label', `Rincian pesanan antrean ${order.nomor_antrean || 'tanpa nomor'}`);
                addText(detail, 'h4', 'mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400', 'Rincian Pesanan');

                const itemList = document.createElement('ul');
                itemList.className = 'mb-3 space-y-1';
                (order.order_items || []).forEach((item) => {
                    const itemRow = document.createElement('li');
                    itemRow.className = 'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-1.5 text-sm sm:text-base';
                    addText(
                        itemRow,
                        'span',
                        'text-slate-900 dark:text-slate-100',
                        `${item.jumlah || 0}× ${item.nama_menu || 'Menu'}`
                    );
                    const itemSubtotal = item.subtotal !== null && item.subtotal !== undefined
                        ? Number(item.subtotal)
                        : Number(item.harga_satuan) * Number(item.jumlah);
                    addText(
                        itemRow,
                        'span',
                        'font-semibold text-slate-700 dark:text-slate-300',
                        Number.isFinite(itemSubtotal) ? formatRupiah(itemSubtotal) : 'Harga tidak tersedia'
                    );
                    itemList.append(itemRow);

                    normalizeOrderAddons(item.add_ons).forEach((addon) => {
                        const addonPrice = addon.price === null
                            ? ''
                            : addon.price === 0
                                ? ': Gratis'
                                : `: ${formatRupiah(addon.price)}`;
                        addText(itemList, 'li', 'pl-4 text-xs text-slate-500 dark:text-slate-400', `↳ ${addon.name}${addonPrice}`);
                    });
                });
                if (!order.order_items?.length) {
                    addText(itemList, 'li', 'py-1 text-sm text-slate-500 dark:text-slate-400', 'Rincian menu tidak tersedia.');
                }
                detail.append(itemList);

                const metadata = document.createElement('dl');
                metadata.className = 'space-y-2 text-sm';
                const customerRow = document.createElement('div');
                customerRow.className = 'flex flex-wrap gap-x-2';
                addText(customerRow, 'dt', 'text-slate-600 dark:text-slate-400', 'Pemesan:');
                const customerName = order.nama_mahasiswa || 'Mahasiswa';
                const customerType = order.mahasiswa_id == null ? 'Guest' : 'Mahasiswa';
                const guestNim = typeof order.nim_guest === 'string' && order.nim_guest.trim()
                    ? ` (NIM: ${order.nim_guest.trim()})`
                    : '';
                addText(
                    customerRow,
                    'dd',
                    'font-medium text-slate-900 dark:text-slate-100',
                    `${customerName} (${customerType})${guestNim}`
                );
                metadata.append(customerRow);

                const paymentRow = document.createElement('div');
                paymentRow.className = 'flex flex-wrap items-center gap-x-2 gap-y-1';
                addText(paymentRow, 'dt', 'text-slate-600 dark:text-slate-400', 'Pembayaran:');
                const paymentLabel = order.metode_pembayaran === 'tunai' ? 'Tunai' : order.metode_pembayaran === 'qris' ? 'QRIS' : 'Tidak diketahui';
                const paymentValue = addText(
                    paymentRow,
                    'dd',
                    `inline-flex items-center rounded-lg border px-2 py-0.5 text-xs font-bold ${paymentBadgeClass(order.metode_pembayaran)}`,
                    `${paymentLabel} (${isCancelled ? 'Batal' : 'Lunas'})`
                );
                paymentValue.setAttribute('aria-label', `Pembayaran: ${paymentLabel}, ${isCancelled ? 'Batal' : 'Lunas'}`);
                metadata.append(paymentRow);

                if (isCancelled && typeof order.alasan_pembatalan === 'string' && order.alasan_pembatalan.trim()) {
                    const cancellationRow = document.createElement('div');
                    cancellationRow.className = 'flex flex-wrap gap-x-2';
                    addText(cancellationRow, 'dt', 'text-slate-600 dark:text-slate-400', 'Alasan batal:');
                    addText(cancellationRow, 'dd', 'font-medium text-rose-700 dark:text-rose-300', order.alasan_pembatalan.trim());
                    metadata.append(cancellationRow);
                }

                const tokenRow = document.createElement('div');
                tokenRow.className = 'flex flex-wrap items-center gap-x-2 gap-y-1';
                addText(tokenRow, 'dt', 'text-slate-600 dark:text-slate-400', 'ID Lengkap:');
                const tokenValue = document.createElement('dd');
                tokenValue.className = 'flex min-w-0 items-center gap-1 font-mono text-sm text-slate-800 dark:text-slate-100';
                addText(tokenValue, 'span', 'break-all', token || 'Tidak tersedia');
                const copyButton = document.createElement('button');
                copyButton.type = 'button';
                copyButton.className = 'copy-order-id-btn inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100 motion-reduce:transition-none';
                copyButton.dataset.copyNumber = token;
                copyButton.disabled = !token;
                copyButton.setAttribute('aria-label', 'Salin ID lengkap pesanan');
                const copyIcon = createHistorySvg('copy-icon h-4 w-4', {
                    fill: 'none',
                    stroke: 'currentColor',
                    'stroke-width': '1.8',
                });
                const copyRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
                copyRect.setAttribute('x', '8');
                copyRect.setAttribute('y', '8');
                copyRect.setAttribute('width', '13');
                copyRect.setAttribute('height', '13');
                copyRect.setAttribute('rx', '2');
                copyIcon.append(copyRect);
                addHistorySvgPath(copyIcon, 'M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3');
                const checkIcon = createHistorySvg('check-icon hidden h-4 w-4 text-emerald-500', {
                    fill: 'none',
                    stroke: 'currentColor',
                    'stroke-width': '2',
                });
                addHistorySvgPath(checkIcon, 'm5 12 4 4L19 6', { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
                copyButton.append(copyIcon, checkIcon);
                tokenValue.append(copyButton);
                tokenRow.append(tokenValue);
                metadata.append(tokenRow);
                detail.append(metadata);

                card.append(detail);
                historyList.append(card);
            });
        }

        async function loadOrderHistory() {
            if (typeof activeTenantId !== 'string' || !activeTenantId.trim()) return;
            const historyList = document.getElementById('tenantHistoryBody');
            if (!historyList) return;
            const { data: orders, error } = await db
                .from('orders')
                .select('id, token_pesanan, nomor_pesanan, nomor_antrean, status, alasan_pembatalan, created_at, updated_at, completed_at, nama_mahasiswa, nim_guest, mahasiswa_id, total, metode_pembayaran, order_items(id, nama_menu, harga_satuan, jumlah, subtotal, add_ons), tenant_reviews!tenant_reviews_order_id_fkey(rating, feedback_text)')
                .eq('tenant_id', activeTenantId)
                .in('status', HISTORY_ORDER_STATUSES)
                .order('completed_at', { ascending: false, nullsFirst: false });
            historyList.replaceChildren();
            if (error) {
                const errorMessage = addText(
                    historyList,
                    'p',
                    'rounded-xl border border-rose-300 bg-rose-50 p-5 text-sm font-semibold text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-300',
                    `Gagal memuat riwayat pesanan: ${error.message}`
                );
                errorMessage.setAttribute('role', 'alert');
                return;
            }
            const dateFrom = document.getElementById('historyDateFrom')?.value || '';
            const dateTo = document.getElementById('historyDateTo')?.value || '';
            const historyOrders = (orders || []).filter((order) => {
                if (!HISTORY_ORDER_STATUSES.includes(order.status)) return false;
                const date = getJakartaDateKey(order.completed_at || order.created_at);
                return date && (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo);
            });
            if (!historyOrders.length) {
                renderHistoryEmptyState(historyList, Boolean(dateFrom || dateTo));
                return;
            }
            renderOrderHistory(historyList, historyOrders);
        }

        async function loadTenantMenu() {
            if (typeof activeTenantId !== 'string' || !activeTenantId.trim()) return false;
            const menuList = document.getElementById('tenantMenuList');
            if (!menuList) return true;
            const { data: menuItems, error } = await db
                .from('menu_items')
                .select('id, nama_menu, kategori, harga, tersedia, foto_url, add_ons')
                .eq('tenant_id', activeTenantId)
                .order('nama_menu');
            if (error) {
                showMessage(`Gagal memuat menu kantin: ${error.message}`, true);
                return false;
            }
            renderTenantMenu(menuItems || []);
            return true;
        }

        async function refreshOrders() {
            const refreshes = [loadOrders()];
            if (page === 'beranda') refreshes.push(loadDashboardActiveOrders());
            await Promise.all(refreshes);
        }

        function scheduleRefresh() {
            window.clearTimeout(refreshTimer);
            refreshTimer = window.setTimeout(() => {
                refreshOrders().catch((error) => {
                    console.error('Gagal memperbarui pesanan tenant:', error);
                    showMessage('Pesanan gagal diperbarui. Coba muat ulang halaman.', true);
                });
            }, 200);
        }

        function scheduleHistoryRefresh() {
            window.clearTimeout(historyRefreshTimer);
            historyRefreshTimer = window.setTimeout(() => {
                loadOrderHistory().catch((error) => {
                    console.error('Gagal memperbarui riwayat feedback:', error);
                });
            }, 200);
        }

        async function initialize() {
            const context = await getTenantContext();
            if (!context) return;
            const { session, profile, tenant } = context;
            activeTenantId = tenant.id;
            activeTenantOwnerId = session.user.id;
            activeTenantCoverUrl = tenant.foto_url || null;
            const setText = (id, value) => {
                const element = document.getElementById(id);
                if (element) element.textContent = value;
            };
            setText('tenantGreetingName', profile.nama?.trim() || 'pemilik tenant');
            setText('tenantProfileName', tenant.nama_tenant || '—');
            setText('tenantProfileLocation', tenant.lokasi || 'Lokasi belum diatur.');
            setText('tenantProfileHours', tenant.jam_operasional || 'Jam operasional belum diatur.');

            const menuButton = document.getElementById('addTenantMenuButton');
            if (menuButton) menuButton.disabled = false;
            const coverButton = document.getElementById('saveTenantCoverButton');
            if (coverButton) coverButton.disabled = false;
            if (document.getElementById('tenantCoverPreview')) setTenantCoverPreview(activeTenantCoverUrl);

            if (page === 'beranda') {
                setTenantOpenStatus(tenant.status_buka, tenant);
                const openStatusButton = document.getElementById('tenantOpenStatus');
                if (openStatusButton) openStatusButton.disabled = false;
                subscribeToTenantStatus(session.user.id);
            }

            if (['beranda', 'pesanan', 'riwayat'].includes(page)) {
                channel = db
                    .channel(`tenant-orders-${activeTenantId}`)
                    .on('postgres_changes', {
                        event: '*',
                        schema: 'public',
                        table: 'orders',
                        filter: `tenant_id=eq.${activeTenantId}`
                    }, (payload) => {
                        if (payload.eventType === 'INSERT' && payload.new?.tenant_id === activeTenantId) {
                            window.playNotificationSound?.();
                        }
                        const changedTenantId = payload.new?.tenant_id || payload.old?.tenant_id;
                        if (changedTenantId && changedTenantId !== activeTenantId) return;
                        if (page === 'riwayat') scheduleHistoryRefresh();
                        else scheduleRefresh();
                    })
                    .subscribe((status, error) => {
                        if (connectionStatus) {
                            connectionStatus.textContent = status === 'SUBSCRIBED'
                                ? 'Realtime aktif'
                                : error
                                    ? `Realtime ${status}: ${error.message}`
                                    : `Realtime: ${status}`;
                        }
                        if (status !== 'SUBSCRIBED') console.error('Realtime pesanan tenant:', status, error);
                    });
            }

            if (page === 'riwayat') {
                reviewChannel = db
                    .channel(`tenant-reviews-${activeTenantId}`)
                    .on('postgres_changes', {
                        event: '*',
                        schema: 'public',
                        table: 'tenant_reviews',
                        filter: `tenant_id=eq.${activeTenantId}`,
                    }, (payload) => {
                        const changedTenantId = payload.new?.tenant_id || payload.old?.tenant_id;
                        if (changedTenantId === activeTenantId) scheduleHistoryRefresh();
                    })
                    .subscribe((status, error) => {
                        if (status !== 'SUBSCRIBED') console.error('Realtime feedback tenant:', status, error);
                    });
            }

            const tenantOpenStatus = document.getElementById('tenantOpenStatus');
            tenantOpenStatus?.addEventListener('click', toggleTenantOpenStatus);
            document.getElementById('tenantStatsPeriod')?.addEventListener('change', renderTenantStats);
            document.getElementById('addTenantMenuButton')?.addEventListener('click', () => openTenantMenuDialog());
            document.getElementById('addTenantAddOnBtn')?.addEventListener('click', () => addTenantAddOnRow());
            document.getElementById('tenantCoverForm')?.addEventListener('submit', saveTenantCover);
            document.getElementById('tenantCoverFile')?.addEventListener('change', (event) => {
                clearTenantCoverMessage();
                if (tenantCoverPreviewObjectUrl) URL.revokeObjectURL(tenantCoverPreviewObjectUrl);
                tenantCoverPreviewObjectUrl = null;
                const file = event.currentTarget.files?.[0];
                if (file && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                    tenantCoverPreviewObjectUrl = URL.createObjectURL(file);
                    setTenantCoverPreview(tenantCoverPreviewObjectUrl);
                } else {
                    setTenantCoverPreview(activeTenantCoverUrl);
                }
            });
            document.getElementById('tenantCoverPreview')?.addEventListener('error', () => {
                setTenantCoverPreview(null);
                if (activeTenantCoverUrl) {
                    setTenantCoverMessage('Pratinjau foto cover tidak dapat dimuat. Pilih foto baru untuk menggantinya.', true);
                }
            });
            document.getElementById('tenantMenuForm')?.addEventListener('submit', saveTenantMenu);
            document.getElementById('closeTenantMenuDialog')?.addEventListener('click', () => {
                document.getElementById('tenantMenuDialog').close();
            });
            document.getElementById('cancelTenantMenuDialog')?.addEventListener('click', () => {
                document.getElementById('tenantMenuDialog').close();
            });
            document.getElementById('tenantMenuDialog')?.addEventListener('click', (event) => {
                if (event.target === event.currentTarget && !document.getElementById('saveTenantMenuButton').disabled) {
                    event.currentTarget.close();
                }
            });
            document.getElementById('tenantMenuDialog')?.addEventListener('cancel', (event) => {
                if (document.getElementById('saveTenantMenuButton').disabled) event.preventDefault();
            });
            document.getElementById('historyDateFrom')?.addEventListener('change', loadOrderHistory);
            document.getElementById('historyDateTo')?.addEventListener('change', loadOrderHistory);
            document.getElementById('historyDateReset')?.addEventListener('click', () => {
                document.getElementById('historyDateFrom').value = '';
                document.getElementById('historyDateTo').value = '';
                loadOrderHistory();
            });
            document.getElementById('tenantHistoryBody')?.addEventListener('click', async (event) => {
                if (!(event.target instanceof Element)) return;
                const copyButton = event.target.closest('button.copy-order-id-btn');
                if (copyButton && event.currentTarget.contains(copyButton)) {
                    const token = copyButton.dataset.copyNumber || '';
                    if (!token) {
                        showMessage('ID lengkap pesanan tidak tersedia untuk disalin.', true);
                        return;
                    }
                    try {
                        if (!navigator.clipboard?.writeText) {
                            throw new Error('Clipboard API tidak tersedia di browser ini.');
                        }
                        await navigator.clipboard.writeText(token);
                        const copyIcon = copyButton.querySelector('.copy-icon');
                        const checkIcon = copyButton.querySelector('.check-icon');
                        copyIcon?.classList.add('hidden');
                        checkIcon?.classList.remove('hidden');
                        copyButton.setAttribute('aria-label', 'ID lengkap pesanan tersalin');
                        showMessage('ID lengkap pesanan berhasil disalin.', false);
                        window.setTimeout(() => {
                            if (!copyButton.isConnected) return;
                            copyIcon?.classList.remove('hidden');
                            checkIcon?.classList.add('hidden');
                            copyButton.setAttribute('aria-label', 'Salin ID lengkap pesanan');
                        }, 2000);
                    } catch (error) {
                        console.error('Gagal menyalin ID lengkap pesanan:', error);
                        showMessage('ID lengkap pesanan gagal disalin. Silakan salin secara manual.', true);
                    }
                    return;
                }

                const toggle = event.target.closest('button.history-expand-toggle');
                if (!toggle || !event.currentTarget.contains(toggle)) return;
                const targetId = toggle.getAttribute('aria-controls');
                const detail = targetId ? document.getElementById(targetId) : null;
                if (!detail || !event.currentTarget.contains(detail)) {
                    console.error('Panel rincian pesanan tidak ditemukan.');
                    showMessage('Rincian pesanan tidak dapat dibuka. Muat ulang halaman.', true);
                    return;
                }
                const expanded = toggle.getAttribute('aria-expanded') === 'true';
                toggle.setAttribute('aria-expanded', String(!expanded));
                toggle.setAttribute('aria-label', expanded ? 'Tampilkan detail pesanan' : 'Sembunyikan detail pesanan');
                detail.classList.toggle('hidden', expanded);
                toggle.querySelector('.history-expand-chevron')?.classList.toggle('rotate-180', !expanded);
            });

            window.addEventListener('pagehide', () => {
                window.clearTimeout(refreshTimer);
                window.clearTimeout(historyRefreshTimer);
                if (channel) db.removeChannel(channel);
                if (reviewChannel) db.removeChannel(reviewChannel);
                if (tenantStatusChannel) db.removeChannel(tenantStatusChannel);
            });

            if (page === 'beranda' || page === 'pesanan') await refreshOrders();
            if (page === 'menu') await loadTenantMenu();
            if (page === 'riwayat') await loadOrderHistory();
        }

        initialize().catch((error) => {
            console.error('Gagal menginisialisasi halaman tenant:', error);
            showTenantShellMessage(
                error instanceof Error ? error.message : 'Terjadi kesalahan saat memuat halaman tenant.'
            );
        });
