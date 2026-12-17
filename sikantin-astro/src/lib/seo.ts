interface AggregateRatingInput {
	average: unknown;
	count: unknown;
}

interface RestaurantSchemaInput {
	name: string;
	url: string;
	image?: string | null;
	address?: string | null;
	openingHours?: string | null;
	rating?: AggregateRatingInput | null;
}

interface BreadcrumbItem {
	name: string;
	url: string;
}

export function getValidAggregateRating(
	rating?: AggregateRatingInput | null,
): { average: number; count: number } | null {
	if (!rating) return null;

	const average = Number(rating.average);
	const count = Number(rating.count);
	if (!Number.isFinite(average) || average < 1 || average > 5 || !Number.isInteger(count) || count <= 0) {
		return null;
	}

	return { average, count };
}

export function createWebsiteSchema(url: string): Record<string, unknown> {
	return {
		'@context': 'https://schema.org',
		'@type': 'WebSite',
		name: 'SiKantin UYM',
		url,
	};
}

export function createRestaurantSchema(input: RestaurantSchemaInput): Record<string, unknown> {
	const rating = getValidAggregateRating(input.rating);

	return {
		'@context': 'https://schema.org',
		'@type': 'Restaurant',
		name: input.name,
		url: input.url,
		...(input.image?.trim() ? { image: input.image.trim() } : {}),
		...(input.address?.trim() ? { address: input.address.trim() } : {}),
		...(input.openingHours?.trim() ? { openingHours: input.openingHours.trim() } : {}),
		...(rating
			? {
					aggregateRating: {
						'@type': 'AggregateRating',
						ratingValue: rating.average,
						reviewCount: rating.count,
						bestRating: 5,
						worstRating: 1,
					},
				}
			: {}),
	};
}

export function createBreadcrumbListSchema(items: BreadcrumbItem[]): Record<string, unknown> {
	return {
		'@context': 'https://schema.org',
		'@type': 'BreadcrumbList',
		itemListElement: items.map((item, index) => ({
			'@type': 'ListItem',
			position: index + 1,
			name: item.name,
			item: item.url,
		})),
	};
}

export function serializeJsonLd(schema: Record<string, unknown>): string {
	return JSON.stringify(schema)
		.replace(/</g, '\\u003c')
		.replace(/\//g, '\\/');
}
