/// <reference types="astro/client" />

interface ImportMetaEnv {
	readonly PUBLIC_GOOGLE_SITE_VERIFICATION?: string;
	readonly PUBLIC_ANALYTICS_ID?: string;
	readonly PUBLIC_ENABLE_JPG_RESIZER_SEO?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
