// One set of top-level links for the docs header and the docs sidebar. The marketing pages live in apps/relay.
import { BASE } from '../../../site.mjs';

export const HOME = '/';

export const NAV = [
	{ label: 'Docs', href: `${BASE}/` },
	{ label: 'API reference', href: `${BASE}/api/` },
	{ label: 'Pricing', href: '/pricing' },
];
