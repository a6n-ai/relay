import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { codeThemes } from './code-themes.mjs';
import { ART_VERSION, BASE, SITE } from './site.mjs';

// Served by apps/relay at relay.a6n.ai/docs: its build copies dist into public/docs (apps/relay/scripts/lib/docs.ts).
export default defineConfig({
	site: SITE,
	base: BASE,
	integrations: [
		starlight({
			title: 'Relay',
			description: 'Docs for Relay: send email, manage audiences and campaigns, and receive webhooks through one API.',
			favicon: '/relay-icon.svg',
			customCss: ['./src/styles/starlight.css'],
			expressiveCode: { themes: codeThemes, useStarlightUiThemeColors: true },
			lastUpdated: false,
			head: [
				{ tag: 'meta', attrs: { property: 'og:site_name', content: 'Relay' } },
				{ tag: 'meta', attrs: { property: 'og:image', content: `${SITE}/landing/og-docs.png?v=${ART_VERSION}` } },
				{ tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
				{ tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
				{ tag: 'meta', attrs: { property: 'og:image:alt', content: 'Relay docs' } },
				{ tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
				{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: `/apple-touch-icon.png?v=${ART_VERSION}` } },
				{ tag: 'link', attrs: { rel: 'alternate', type: 'text/plain', href: `${BASE}/llms.txt`, title: 'LLM summary' } },
			],
			components: {
				Footer: './src/components/docs/Footer.astro',
				Head: './src/components/docs/Head.astro',
				Header: './src/components/docs/Header.astro',
				PageTitle: './src/components/docs/PageTitle.astro',
				Sidebar: './src/components/docs/Sidebar.astro',
				TableOfContents: './src/components/docs/TableOfContents.astro',
				ThemeProvider: './src/components/docs/ThemeProvider.astro',
				// Starlight's own picker reads another key and follows the system, which would undo the choice above.
				ThemeSelect: './src/components/docs/ThemeToggle.astro',
			},
			sidebar: [
				{
					label: 'Getting started',
					items: [
						{ label: 'Overview', slug: 'index' },
						{ label: 'Quickstart', slug: 'quickstart' },
						{ label: 'AI apps', slug: 'ai' },
						{ label: 'Concepts', slug: 'concepts' },
						{ label: 'Mailboxes', slug: 'team/mailboxes' },
					],
				},
				{
					label: 'Sending',
					items: [
						{ label: 'Messages', slug: 'sending/messages' },
						{ label: 'Templates', slug: 'sending/templates' },
						{ label: 'Domains', slug: 'sending/domains' },
						{ label: 'Streams', slug: 'sending/streams' },
						{ label: 'Limits', slug: 'sending/limits' },
					],
				},
				{
					label: 'WhatsApp',
					items: [
						{ label: 'Connect an account', slug: 'whatsapp/connect' },
						{ label: 'Campaigns', slug: 'whatsapp/campaigns' },
					],
				},
				{
					label: 'Audiences',
					items: [
						{ label: 'Segments', slug: 'audiences/segments' },
						{ label: 'Contacts', slug: 'audiences/contacts' },
						{ label: 'Consent', slug: 'audiences/consent' },
						{ label: 'Suppressions', slug: 'audiences/suppressions' },
						{ label: 'Audience hook', slug: 'audiences/audience-hook' },
					],
				},
				{
					label: 'Campaigns',
					items: [
						{ label: 'Campaigns', slug: 'campaigns/campaigns' },
						{ label: 'Automations', slug: 'campaigns/automations' },
						{ label: 'Stats', slug: 'campaigns/stats' },
					],
				},
				{
					label: 'Webhooks',
					items: [
						{ label: 'Events', slug: 'webhooks/events' },
						{ label: 'Signatures', slug: 'webhooks/signatures' },
						{ label: 'Retries', slug: 'webhooks/retries' },
					],
				},
				{
					label: 'API reference',
					items: [
						{ label: 'Overview', slug: 'api' },
						{ label: 'Messages', slug: 'api/messages' },
						{ label: 'WhatsApp', slug: 'api/whatsapp' },
						{ label: 'Templates', slug: 'api/templates' },
						{ label: 'Segments', slug: 'api/segments' },
						{ label: 'Campaigns', slug: 'api/campaigns' },
						{ label: 'Webhooks', slug: 'api/webhooks' },
						{ label: 'Audience hook', slug: 'api/audience-hook' },
						{ label: 'Automations', slug: 'api/automations' },
						{ label: 'Suppressions', slug: 'api/suppressions' },
						{ label: 'Sessions', slug: 'api/sessions' },
						{ label: 'Access requests', slug: 'api/access-requests' },
					],
				},
				{
					label: 'Worker binding',
					items: [
						{ label: 'Worker binding', slug: 'worker-binding' },
					],
				},
				{
					label: 'Help',
					items: [
						{ label: 'Errors', slug: 'help/errors' },
						{ label: 'Troubleshooting', slug: 'help/troubleshooting' },
						{ label: 'Support', slug: 'help/support' },
					],
				},
			],
		}),
	],
});
