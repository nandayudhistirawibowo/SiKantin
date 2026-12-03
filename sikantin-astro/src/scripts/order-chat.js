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
	let channel;
	let returnFocus;
	const messagesById = new Map();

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
			bubble.className = `max-w-[85%] rounded-2xl px-3 py-2 ${
				isOwnMessage
					? 'rounded-br-md bg-blue-700 text-white'
					: 'rounded-bl-md bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
			}`;
			const sender = document.createElement('p');
			sender.className = `mb-1 text-[10px] font-bold ${isOwnMessage ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`;
			sender.textContent = isOwnMessage
				? (senderRole === 'tenant' ? 'Anda · Tenant' : 'Anda')
				: (chatMessage.sender_role === 'tenant' ? 'Tenant' : 'Pembeli');
			const text = document.createElement('p');
			text.className = 'whitespace-pre-wrap break-words text-sm';
			text.textContent = chatMessage.message_text;
			const time = document.createElement('p');
			time.className = `mt-1 text-right text-[10px] ${isOwnMessage ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`;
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

	function removeActiveChannel() {
		if (!channel) return;
		const channelToRemove = channel;
		channel = undefined;
		db.removeChannel(channelToRemove)
			.then((result) => {
				if (result !== 'ok') console.error('Channel chat tidak berhasil ditutup.');
			})
			.catch(() => console.error('Channel chat gagal ditutup.'));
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

		removeActiveChannel();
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

		const topic = `chat:order-${normalizedToken}`;
		channel = db
			.channel(topic, { config: { private: true } })
			.on('broadcast', { event: 'new_message' }, ({ payload }) => {
				if (activeToken === normalizedToken) addMessage(payload);
			})
			.subscribe((subscriptionStatus) => {
				if (activeToken !== normalizedToken) return;
				if (subscriptionStatus === 'SUBSCRIBED') {
					setStatus('Chat tersambung realtime.');
					void loadMessages(normalizedToken);
				} else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(subscriptionStatus)) {
					setStatus('Koneksi realtime chat terputus. Coba tutup lalu buka kembali chat.', true);
				}
			});
	}

	function close() {
		activeToken = '';
		senderRole = '';
		messagesById.clear();
		removeActiveChannel();
		backdrop.classList.add('hidden');
		backdrop.setAttribute('aria-hidden', 'true');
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
	window.addEventListener('pagehide', removeActiveChannel);

	return { open, close };
}
