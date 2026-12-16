export const SITE_URL = 'https://snugkb.dpdns.org';

export const INDEXABLE_PATHS = new Set([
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

export function isJpgResizerSeoEnabled(value = '') {
	return value.trim().toLowerCase() === 'true';
}

export function isIndexablePath(pathname, includeJpgResizer = false) {
	return INDEXABLE_PATHS.has(pathname) || (includeJpgResizer && pathname === '/jpg-resizer/');
}
