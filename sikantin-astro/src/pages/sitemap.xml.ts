import type { APIRoute } from 'astro';

const siteUrl = 'https://sikantin.cloud.uym.ac.id';
const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL?.trim()?.replace(/\/+$/, '');
const supabaseAnonKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY?.trim();
const tenantPageSize = 1000;

interface TenantRow {
	slug: string | null;
	updated_at?: string | null;
}

function escapeXml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

function formatLastModified(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const timestamp = Date.parse(value);
	return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function isMissingUpdatedAtColumn(status: number, bodyText: string): boolean {
	return status === 400
		&& (/42703|PGRST204/.test(bodyText)
			|| /updated_at.*(not found|does not exist|schema cache)|column .*updated_at/i.test(bodyText));
}

function restErrorMessage(status: number, bodyText: string): string {
	let parsedCode: string | undefined;
	let parsedMessage = bodyText.trim() || `HTTP ${status}`;

	try {
		const parsed = JSON.parse(bodyText) as { code?: unknown; message?: unknown };
		if (typeof parsed.code === 'string') parsedCode = parsed.code;
		if (typeof parsed.message === 'string' && parsed.message.trim()) {
			parsedMessage = parsed.message.trim();
		}
	} catch {
		// Biarkan bodyText mentah jika bukan JSON
	}

	if (status === 401 || status === 403 || parsedCode === '42501' || parsedCode === 'PGRST301') {
		return 'Supabase menolak akses publik ke tabel tenants. Pastikan policy SELECT untuk anon dan GRANT SELECT sudah diterapkan.';
	}

	return `Query Supabase gagal (${status}${parsedCode ? ` / ${parsedCode}` : ''}): ${parsedMessage}`;
}

async function fetchTenantsPage(
	baseUrl: string,
	apiKey: string,
	from: number,
	includeUpdatedAt: boolean,
): Promise<{ ok: boolean; status: number; rawText: string; rows: TenantRow[] }> {
	const params = new URLSearchParams({
		select: includeUpdatedAt ? 'slug,updated_at' : 'slug',
		slug: 'not.is.null',
		order: 'slug.asc',
		limit: String(tenantPageSize),
		offset: String(from),
	});

	const response = await fetch(`${baseUrl}/rest/v1/tenants?${params.toString()}`, {
		headers: {
			apikey: apiKey,
			Authorization: `Bearer ${apiKey}`,
			Accept: 'application/json',
		},
	});

	const rawText = await response.text();
	if (!response.ok) {
		return { ok: false, status: response.status, rawText, rows: [] };
	}

	const data = JSON.parse(rawText) as unknown;
	const rows = Array.isArray(data) ? (data as TenantRow[]) : [];
	return { ok: true, status: response.status, rawText, rows };
}

export const GET: APIRoute = async () => {
	if (!supabaseUrl || !supabaseAnonKey) {
		return new Response(
			'Konfigurasi Supabase belum lengkap. Atur PUBLIC_SUPABASE_URL dan PUBLIC_SUPABASE_ANON_KEY di environment aplikasi.',
			{ status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
		);
	}

	const tenants: TenantRow[] = [];

	try {
		let from = 0;
		let includeUpdatedAt = true;

		while (true) {
			const result = await fetchTenantsPage(supabaseUrl, supabaseAnonKey, from, includeUpdatedAt);

			if (!result.ok && includeUpdatedAt && isMissingUpdatedAtColumn(result.status, result.rawText)) {
				includeUpdatedAt = false;
				console.warn('Kolom tenants.updated_at tidak tersedia; sitemap dibuat tanpa lastmod.');
				from = 0;
				tenants.length = 0;
				continue;
			}

			if (!result.ok) {
				throw new Error(restErrorMessage(result.status, result.rawText));
			}

			tenants.push(...result.rows);
			if (result.rows.length < tenantPageSize) break;
			from += tenantPageSize;
		}
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		console.error('Gagal membuat sitemap tenant:', detail, error);
		return new Response(`Gagal membuat sitemap tenant. ${detail}`, {
			status: 500,
			headers: { 'Content-Type': 'text/plain; charset=utf-8' },
		});
	}

	const urls = [
		{ loc: `${siteUrl}/` },
		{ loc: `${siteUrl}/bantuan` },
		...tenants
			.filter((tenant): tenant is TenantRow & { slug: string } =>
				typeof tenant.slug === 'string' && tenant.slug.trim().length > 0,
			)
			.map((tenant) => ({
				loc: `${siteUrl}/${encodeURIComponent(tenant.slug.trim())}`,
				lastmod: formatLastModified(tenant.updated_at),
			})),
	];

	const entries = urls.map(({ loc, lastmod }) =>
		[
			'  <url>',
			`    <loc>${escapeXml(loc)}</loc>`,
			...(lastmod ? [`    <lastmod>${lastmod}</lastmod>`] : []),
			'  </url>',
		].join('\n'),
	);

	const xml = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
		...entries,
		'</urlset>',
	].join('\n');

	return new Response(xml, {
		headers: {
			'Content-Type': 'application/xml; charset=utf-8',
			'Cache-Control': 'public, max-age=3600',
		},
	});
};