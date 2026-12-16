# SEO implementation and deployment checklist

## Site identity and domain status

- src/config/site.js is the single configured canonical origin: https://snugkb.com. This is the repository's existing configuration and has not been changed.
- The project request names https://jpgtopdfonline.pages.dev as the existing Cloudflare Pages deployment/fallback. Retain that deployment URL; it is not the configured canonical origin.
- https://snugkb.dpdns.org is the requested future hostname, but it has not been verified over HTTPS. Keep the current canonical origin until DNS, Cloudflare Pages custom-domain activation, and HTTPS are confirmed.
- After that confirmation, change SITE_URL, its test, and these notes together. Rebuild and check all generated canonical, social, schema, robots, and sitemap URLs.

Astro's site setting, canonical and social URLs, structured data, sitemap, and dynamic robots route derive from SITE_URL.

## Indexable routes

- /
- /about/, /contact/, /privacy/, /terms/
- /jpg-to-pdf-custom-size/
- /jpg-to-pdf-under-200kb/, /jpg-to-pdf-under-500kb/
- /merge-jpg-to-pdf/
- /guides/prepare-pdf-for-online-application/
- /guides/why-is-pdf-bigger-than-jpg/
- /guides/image-dimensions-vs-file-size/

The overlapping /image-to-pdf-online/, /jpg-to-pdf-high-quality/, /jpg-to-pdf-under-1mb/, and /jpg-to-pdf-under-2mb/ pages remain accessible with noindex, follow and self-canonicals. The 404 and 500 pages are noindex, follow and omit canonicals because error URLs are not stable content routes.

The /jpg-resizer/ page remains available but is noindex and excluded from internal navigation and the sitemap unless the build environment sets PUBLIC_ENABLE_JPG_RESIZER_SEO=true. The integrated browser resizer supports dimension presets, custom dimensions, and measured 50 KB, 100 KB, 200 KB, custom, or no-limit output targets. The converter also accepts pasted JPG/JPEG images; other clipboard image formats remain unsupported.

## Search metadata and discovery

- Every page gets a self-referencing canonical, Open Graph URL, and Twitter URL from the configured site origin.
- The homepage outputs WebApplication, Organization, WebSite, and FAQPage JSON-LD. Landing and guide FAQ markup comes from visible FAQ content; those pages also output breadcrumb schema.
- @astrojs/sitemap generates /sitemap-index.xml and /sitemap-0.xml using the indexable-route allowlist. /sitemap.xml is an XML sitemap-index alias.
- src/pages/robots.txt.ts generates robots.txt and references the configured sitemap index. Do not add a same-name file under public/; it shadows the Astro route in the production build.
- PUBLIC_GOOGLE_SITE_VERIFICATION is an optional build-time environment value. Set it in Cloudflare Pages to render the Search Console verification meta tag.
- No analytics provider or tracking script is included. Review any analytics change separately before adding one.

## Environment setup

Copy .env.example to .env for local build configuration, or set values in Cloudflare Pages build environment variables. Do not commit real verification values.

## Release validation

- [ ] npm test
- [ ] npx tsc --noEmit
- [ ] npm run build
- [ ] Confirm dist/robots.txt references the configured canonical sitemap index.
- [ ] Confirm sitemap XML uses the configured origin and only contains allowlisted indexable routes.
- [ ] Confirm canonical, Open Graph, Twitter, JSON-LD, and verification metadata in generated HTML.
- [ ] Confirm each indexable URL is in the sitemap and each noindex route is absent.
- [ ] Check internal links, static assets, icons, and both color themes.
- [ ] Verify JPG/JPEG conversion, merge/reorder/rotate, page settings, and actual target-size reporting.
- [ ] Run Lighthouse on the homepage and a size-target page; record actual scores if performed.
- [ ] Confirm no localhost URLs appear in generated production metadata. Keep the Pages deployment URL only where it is intentionally documented as the fallback.
