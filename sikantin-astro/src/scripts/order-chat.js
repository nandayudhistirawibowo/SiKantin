const ORDER_TOKEN_PATTERN = /^SK-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/i;
const MAX_MESSAGE_LENGTH = 1000;

export function createOrderChat(db) {
	const backdrop = document.getElementById('orderChatBackdrop');
	const dialog = document.getElementById('orderChatDialog');
	const title = document.getElementById('orderChatTitle');
	const subtitle = document.getElementById('orderChatSubtitle');
	const status = document.getElementById('orderChatStatus');
	const messages = document.getElementById('orderChatMessages');
	const form = document.getElementById('orderChatForm');
	const input = document.getElementById('orderChatInput');
	const sendButton = document.getElementById('orderChatSend');
	const closeButton = document.getElementById('orderChatClose');

	if (
		!(backdrop instanceof HTMLDivElement)
		|| !(dialog instanceof HTMLElement)
		|| !(title instanceof HTMLHeadingElement)
		|| !(subtitle instanceof HTMLParagraphElement)
		|| !(status instanceof HTMLParagraphElement)
		|| !(messages instanceof HTMLOListElement)
		|| !(form instanceof HTMLFormElement)
		|| !(input instanceof HTMLInputElement)
		|| !(sendButton instanceof HTMLButtonElement)
		|| !(closeButton instanceof HTMLButtonElement)
	) {
		throw new Error('Elemen panel chat pesanan tidak lengkap.');
	}

	let activeToken = '';
	let senderRole = '';
	let returnFocus;
	const messagesById = new Map();
	const unreadTargets = new Map();
	let desiredUnreadTokens = new Set();

	function setStatus(text, isError = false) {
		status.textContent = text;
		status.className = `px-4 pt-3 text-xs ${isError ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}`;
	}

	function isChatMessage(value) {
		return value
			&& typeof value === 'object'
			&& typeof value.id === 'string'
			&& (value.sender_role === 'pembeli' || value.sender_role === 'tenant')
			&& typeof value.message_text === 'string'
			&& typeof value.created_at === 'string';
	}

	function updateUnreadBadge(target) {
		if (!(target.badge instanceof HTMLElement)) return;
		target.badge.textContent = target.unreadCount ? String(target.unreadCount) : '';
		target.badge.classList.toggle('hidden', target.unreadCount === 0);
		target.badge.classList.toggle('inline-flex', target.unreadCount > 0);
		target.badge.setAttribute('aria-label', `${target.unreadCount} pesan belum dibaca`);
	}

	function clearUnread(target) {
		target.unreadCount = 0;
		updateUnreadBadge(target);
	}

	function ensureUnreadTarget(token, role, badge) {
		let target = unreadTargets.get(token);
		if (target) {
			target.role = role;
			if (badge !== undefined) target.badge = badge;
			updateUnreadBadge(target);
			return target;
		}

		target = {
			role,
			badge,
			unreadCount: 0,
			channel: undefined,
			subscriptionStatus: 'CLOSED',
		};
		unreadTargets.set(token, target);
		target.channel = db
			.channel(`chat:order-${token}`, { config: { private: true } })
			.on('broadcast', { event: 'new_message' }, ({ payload }) => {
				if (unreadTargets.get(token) !== target || !isChatMessage(payload)) return;
				const panelIsOpenForOrder = activeToken === token && !backdrop.classList.contains('hidden');
				if (panelIsOpenForOrder) {
					addMessage(payload);
				} else if (payload.sender_role !== target.role) {
					target.unreadCount += 1;
					updateUnreadBadge(target);
				}
			})
			.subscribe((subscriptionStatus) => {
				target.subscriptionStatus = subscriptionStatus;
				if (unreadTargets.get(token) !== target || activeToken !== token) return;
				if (subscriptionStatus === 'SUBSCRIBED') {
					setStatus('Chat tersambung realtime.');
					void loadMessages(token);
				} else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(subscriptionStatus)) {
					setStatus('Koneksi realtime chat terputus. Coba tutup lalu buka kembali chat.', true);
				}
			});
		return target;
	}

	function setUnreadTargets(targets) {
		const nextTokens = new Set();
		targets.forEach(({ token, role, badge }) => {
			const normalizedToken = typeof token === 'string' ? token.trim().toUpperCase() : '';
			if (!ORDER_TOKEN_PATTERN.test(normalizedToken) || !['pembeli', 'tenant'].includes(role)) {
				throw new Error('Data target badge chat tidak valid.');
			}
			if (badge !== null && badge !== undefined && !(badge instanceof HTMLElement)) {
				throw new Error('Elemen badge chat tidak valid.');
			}
			nextTokens.add(normalizedToken);
			ensureUnreadTarget(normalizedToken, role, badge ?? null);
		});
		desiredUnreadTokens = nextTokens;
		for (const token of unreadTargets.keys()) {
			if (!nextTokens.has(token) && token !== activeToken) stopUnreadTarget(token);
		}
	}

	function stopUnreadTarget(token) {
		const target = unreadTargets.get(token);
		if (!target) return;
		unreadTargets.delete(token);
		clearUnread(target);
		if (!target.channel) return;
		db.removeChannel(target.channel)
			.then((result) => {
				if (result !== 'ok') console.error('Channel chat tidak berhasil ditutup.');
			})
			.catch(() => console.error('Channel chat gagal ditutup.'));
	}

	function formatMessageTime(value) {
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return '';
		return new Intl.DateTimeFormat('en-GB', {
			timeZone: 'Asia/Jakarta',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23',
		}).format(date);
	}

	function renderMessages() {
		messages.replaceChildren();
		const sortedMessages = [...messagesById.values()].sort((first, second) => {
			const firstTime = new Date(first.created_at).getTime();
			const secondTime = new Date(second.created_at).getTime();
			return firstTime - secondTime || first.id.localeCompare(second.id);
		});

		if (!sortedMessages.length) {
			const emptyMessage = document.createElement('li');
			emptyMessage.className = 'py-6 text-center text-sm text-slate-400 dark:text-slate-500';
			emptyMessage.textContent = 'Belum ada pesan. Mulai percakapan di sini.';
			messages.append(emptyMessage);
			return;
		}

		sortedMessages.forEach((chatMessage) => {
			const isOwnMessage = chatMessage.sender_role === senderRole;
			const row = document.createElement('li');
			row.className = `flex ${isOwnMessage ? 'justify-end' : 'justify-start'}`;
			const bubble = document.createElement('div');
			bubble.className = `max-w-[85%] p-3 ${
				isOwnMessage
					? 'rounded-l-2xl rounded-tr-2xl bg-blue-600 text-white'
					: 'rounded-r-2xl rounded-tl-2xl bg-slate-800 text-slate-200'
			}`;
			const sender = document.createElement('p');
			sender.className = `mb-1 text-[10px] font-bold ${isOwnMessage ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`;
			sender.textContent = isOwnMessage
				? 'Anda'
				: (chatMessage.sender_role === 'tenant' ? 'Tenant' : 'Pembeli');
			const text = document.createElement('p');
			text.className = 'whitespace-pre-wrap break-words text-sm';
			text.textContent = chatMessage.message_text;
			const time = document.createElement('p');
			time.className = 'mt-1 text-right text-[10px] text-white';
			time.textContent = formatMessageTime(chatMessage.created_at);
			bubble.append(sender, text, time);
			row.append(bubble);
			messages.append(row);
		});
		messages.scrollTop = messages.scrollHeight;
	}

	function addMessage(chatMessage) {
		if (!isChatMessage(chatMessage) || messagesById.has(chatMessage.id)) return;
		messagesById.set(chatMessage.id, chatMessage);
		renderMessages();
	}

	async function loadMessages(token) {
		try {
			const { data, error } = await db.rpc('get_order_messages', { p_token: token });
			if (activeToken !== token) return;
			if (error || !Array.isArray(data)) {
				setStatus('Riwayat chat gagal dimuat. Coba buka kembali panel.', true);
				return;
			}
			data.forEach((chatMessage) => {
				if (isChatMessage(chatMessage)) messagesById.set(chatMessage.id, chatMessage);
			});
			renderMessages();
			setStatus('Chat tersambung realtime.');
		} catch {
			if (activeToken === token) setStatus('Riwayat chat gagal dimuat. Coba buka kembali panel.', true);
		}
	}

	function open(token, role) {
		const normalizedToken = typeof token === 'string' ? token.trim().toUpperCase() : '';
		if (!ORDER_TOKEN_PATTERN.test(normalizedToken) || !['pembeli', 'tenant'].includes(role)) {
			setStatus('Data chat pesanan tidak valid.', true);
			return;
		}

		const unreadTarget = ensureUnreadTarget(normalizedToken, role);
		unreadTarget.role = role;
		clearUnread(unreadTarget);
		activeToken = normalizedToken;
		senderRole = role;
		messagesById.clear();
		renderMessages();
		title.textContent = role === 'tenant' ? 'Chat dengan Pembeli' : 'Chat dengan Tenant';
		subtitle.textContent = role === 'tenant'
			? 'Kirim pesan terkait pesanan ini.'
			: 'Kirim pesan ke tenant terkait pesanan ini.';
		setStatus('Menghubungkan chat...');
		input.value = '';
		sendButton.disabled = false;
		backdrop.classList.remove('hidden');
		backdrop.setAttribute('aria-hidden', 'false');
		returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
		input.focus();
		if (unreadTarget.subscriptionStatus === 'SUBSCRIBED') {
			setStatus('Chat tersambung realtime.');
			void loadMessages(normalizedToken);
		}
	}

	function close() {
		const closedToken = activeToken;
		activeToken = '';
		senderRole = '';
		messagesById.clear();
		backdrop.classList.add('hidden');
		backdrop.setAttribute('aria-hidden', 'true');
		if (closedToken && !desiredUnreadTokens.has(closedToken)) stopUnreadTarget(closedToken);
		const focusTarget = returnFocus;
		returnFocus = undefined;
		if (focusTarget instanceof HTMLElement) focusTarget.focus();
	}

	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		const token = activeToken;
		const role = senderRole;
		const messageText = input.value.trim();
		if (!token || !role || !messageText || messageText.length > MAX_MESSAGE_LENGTH) {
			setStatus('Pesan wajib diisi dan maksimal 1000 karakter.', true);
			return;
		}

		sendButton.disabled = true;
		try {
			const { data, error } = await db.rpc('send_order_message', {
				p_token: token,
				p_message: messageText,
				p_sender_role: role,
			});
			if (activeToken !== token) return;
			if (error || data?.success !== true) {
				setStatus(data?.message || 'Pesan gagal dikirim. Coba lagi.', true);
				return;
			}
			if (isChatMessage(data.message)) addMessage(data.message);
			input.value = '';
			setStatus('Pesan terkirim.');
			input.focus();
		} catch {
			if (activeToken === token) setStatus('Pesan gagal dikirim. Coba lagi.', true);
		} finally {
			if (activeToken === token) sendButton.disabled = false;
		}
	});

	closeButton.addEventListener('click', close);
	backdrop.addEventListener('click', (event) => {
		if (event.target === backdrop) close();
	});
	document.addEventListener('keydown', (event) => {
		if (event.key === 'Escape' && !backdrop.classList.contains('hidden')) close();
	});
	window.addEventListener('pagehide', () => {
		for (const token of unreadTargets.keys()) stopUnreadTarget(token);
	});

	return { open, close, setUnreadTargets };
}
