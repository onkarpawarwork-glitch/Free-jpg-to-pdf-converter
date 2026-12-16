# SnugKB

SnugKB is a browser-based image utility for converting JPG/JPEG files into PDFs and optionally resizing JPGs. Image bytes are processed in the user's browser; there is no conversion API or image-upload backend in this project.

## Main functions

### JPG to PDF

- Select one or more .jpg or .jpeg images; the converter accepts up to 20 images, 30 MB per file, and 150 MB total.
- Arrange the image order, rotate pages, and choose A4, Letter, or fit-to-image page sizing, orientation, margins, and merged or separate PDFs.
- Optionally set a maximum PDF size of 200 KB, 500 KB, 1 MB, 2 MB, or a custom limit.
- The optimizer encodes candidates and measures the actual generated PDF. A selected maximum is a target, not a guarantee. If the limit is impossible or the bounded search ends first, the result reports the measured best/smallest candidate and does not claim the target was met.
- Choose “No limit” to preserve eligible source JPEG data where possible.

### JPG Resizer

The resizer is integrated into the same application and can be used without creating a PDF. It supports JPG/JPEG input, original dimensions, long-side presets (1920, 1600, 1240, 1000, and 800 px), custom dimensions, aspect-ratio locking, JPEG quality, and optional output-size limits (50 KB, 100 KB, 200 KB, custom, or none). It measures the actual encoded JPG size and reports when a requested limit cannot be reached. Resized files can be downloaded individually or used in the PDF workflow. PNG and ZIP downloads are not implemented.

## Stack

- Astro with Preact islands
- TypeScript using Astro's strict TypeScript configuration
- Tailwind CSS v4 through @tailwindcss/vite
- pdf-lib for PDF document creation
- Browser Canvas / OffscreenCanvas for JPEG encoding and resizing
- Web Worker for PDF conversion when OffscreenCanvas is available, with a main-thread fallback
- Vitest for unit and integration tests

## Local development

Use Node.js 22.12 or newer.

    npm ci
    npm run dev

Astro prints the local address it selected. If port 4321 is occupied, it may choose another port; use the address printed by the dev server.

To run the project's checks:

    npm test
    npx tsc --noEmit
    npm run build
    npm run preview

For Astro's background mode, use npx astro dev --background. The Astro CLI also provides npx astro dev status, npx astro dev logs, and npx astro dev stop.

## Project map

    src/
    ├── components/
    │   ├── Converter.astro
    │   └── converter/
    │       ├── ConverterIsland.tsx
    │       ├── ConverterOptions.tsx
    │       ├── ConversionResult.tsx
    │       ├── ImageQueue.tsx
    │       └── ImageResizer.tsx
    ├── config/
    │   └── site.js
    ├── layouts/
    │   └── Layout.astro
    ├── lib/
    │   ├── image/       # Canvas resizing, JPG size optimizer, tests
    │   └── pdf/         # JPEG handling, PDF builder, PDF optimizer, worker/client, tests
    ├── pages/           # Homepage, informational pages, guides, robots and sitemap routes
    └── styles/
        └── global.css
    public/              # Logos, favicons, manifest, and static assets

Tests are colocated with the PDF, image, and site configuration modules as *.test.ts.

## Browser-only processing and privacy

Selected image Blobs are passed from the Preact converter to src/lib/pdf/client.ts. The PDF work runs in a module Web Worker when browser support allows; the worker calls the pure conversion/optimization modules and reports progress. The fallback runs those modules on the main thread. Canvas re-encoding removes source metadata from re-encoded images. The JPG Resizer uses a separate bounded image-size optimizer; its output can then be passed to the existing PDF pipeline.

The application does not include an image upload endpoint, database, or cloud storage for conversion inputs. The website host still serves the static site and may process ordinary connection data; see the Privacy page.

## PDF size-target limitations

PDF candidates are built and measured as PDFs rather than estimated from source JPG sizes. The optimizer searches JPEG quality and progressively smaller long-side dimensions, with a maximum of 32 candidate builds. Very small targets may be impossible for a particular image set. In that case the converter returns its best measured PDF and clearly reports the actual size and that the maximum was not met. Different browsers and image content can produce different results.

No original image files for the previously reported 6.98 MB, 7 MB, or 3.6 MB regressions are included in this repository. Those exact cases still require the original files for real regression verification.

## Build and Cloudflare Pages deployment

The Astro build is static and writes to dist/. The repository's deploy script runs the build and calls Wrangler for the Pages project jpgtopdfonline:

    npm run build
    npm run deploy

npm run deploy requires Wrangler authentication and access to the intended Cloudflare account/project. The Pages project URL provided for this project is https://jpgtopdfonline.pages.dev; keep it available as the deployment fallback.

## Domain status and manual custom-domain setup

The configured canonical origin is currently https://snugkb.com in src/config/site.js. The requested hostname https://snugkb.dpdns.org was not confirmed over HTTPS during this project update, so it must not be used for canonicals, social URLs, structured data, robots, or sitemap yet. The repository's configured canonical remains unchanged until the new hostname is configured and verified.

When ready to connect the requested subdomain:

1. In Cloudflare, open Workers & Pages → jpgtopdfonline → Custom domains → Set up a domain, and enter snugkb.dpdns.org.
2. In the authoritative DNS controls for the DigitalPlat-managed name (or its delegated DNS provider), add the DNS record Cloudflare requests. Cloudflare's Pages instructions specify a CNAME for a custom subdomain pointing to the Pages project's exact *.pages.dev hostname. Associate the hostname with the Pages project in the dashboard; a DNS record by itself is not sufficient.
3. Wait for Cloudflare to report the custom domain active and its HTTPS certificate ready. Verify https://snugkb.dpdns.org/ in a browser.
4. Only after that verification, change SITE_URL in src/config/site.js, update its test and domain-status documentation, rebuild, and inspect generated canonicals, Open Graph/Twitter URLs, JSON-LD, robots.txt, and sitemap URLs.
5. Keep https://jpgtopdfonline.pages.dev available as a fallback.

Do not change nameservers or DNS records without confirming the exact values in the DigitalPlat and Cloudflare dashboards. See [Cloudflare Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) and the [DigitalPlat FreeDomain DNS documentation](https://github.com/DigitalPlatDev/FreeDomain/tree/main/documents/tutorial/dns).
