import type { APIRoute } from 'astro';
import { SITE_URL } from '../config/site.js';

export const GET: APIRoute = ({ site }) => {
	const sitemapUrl = new URL('/sitemap-0.xml', site ?? SITE_URL).href;
	return new Response(
		`<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n\t<sitemap><loc>${sitemapUrl}</loc></sitemap>\n</sitemapindex>`,
		{ headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
	);
};
