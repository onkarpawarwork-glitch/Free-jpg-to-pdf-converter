import { describe, expect, it } from 'vitest';
import { INDEXABLE_PATHS, SITE_URL, isIndexablePath, isJpgResizerSeoEnabled } from './site.js';

describe('site SEO configuration', () => {
	it('uses one canonical production origin', () => {
		expect(SITE_URL).toBe('https://snugkb.dpdns.org');
	});

	it('allows only the selected content and SEO guide routes into the sitemap', () => {
		expect([...INDEXABLE_PATHS]).toEqual([
			'/',
			'/about/',
			'/contact/',
			'/privacy/',
			'/terms/',
			'/jpg-to-pdf-custom-size/',
			'/jpg-to-pdf-under-200kb/',
			'/jpg-to-pdf-under-500kb/',
			'/merge-jpg-to-pdf/',
			'/guides/prepare-pdf-for-online-application/',
			'/guides/why-is-pdf-bigger-than-jpg/',
			'/guides/image-dimensions-vs-file-size/',
		]);

		for (const route of INDEXABLE_PATHS) {
			expect(isIndexablePath(route)).toBe(true);
		}
	});

	it.each([
		'/jpg-resizer/',
		'/image-to-pdf-online/',
		'/jpg-to-pdf-high-quality/',
		'/jpg-to-pdf-under-1mb/',
		'/jpg-to-pdf-under-2mb/',
		'/404/',
		'/500/',
		'/robots.txt',
		'/sitemap.xml',
	])('keeps %s out of the indexable route set by default', (route) => {
		expect(isIndexablePath(route)).toBe(false);
	});

	it('includes the JPG resizer only when the SEO flag is enabled', () => {
		expect(isIndexablePath('/jpg-resizer/')).toBe(false);
		expect(isIndexablePath('/jpg-resizer/', true)).toBe(true);
	});

	it.each([
		['true', true],
		[' TRUE ', true],
		['false', false],
		['1', false],
		['', false],
	])('parses the resizer SEO flag value %j', (value, expected) => {
		expect(isJpgResizerSeoEnabled(value)).toBe(expected);
	});

	it('treats an unset resizer SEO flag as disabled', () => {
		expect(isJpgResizerSeoEnabled()).toBe(false);
	});
});
