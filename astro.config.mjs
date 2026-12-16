// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import preact from '@astrojs/preact';
import sitemap from '@astrojs/sitemap';
import { SITE_URL, isIndexablePath, isJpgResizerSeoEnabled } from './src/config/site.js';

const includeJpgResizer = isJpgResizerSeoEnabled(process.env.PUBLIC_ENABLE_JPG_RESIZER_SEO);

// https://astro.build/config
export default defineConfig({
	site: SITE_URL,
	integrations: [
		preact(),
		sitemap({ filter: (page) => isIndexablePath(new URL(page).pathname, includeJpgResizer) }),
	],
	vite: {
		plugins: [tailwindcss()],
	},
});