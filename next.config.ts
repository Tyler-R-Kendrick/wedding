import type { NextConfig } from 'next';
import adventureSlugRedirects from './src/content/adventure-slug-redirects.json';
import { REDIRECTS } from './src/lib/site-redirects';
import { rightsHeaders } from './src/lib/rights';
import { deployedPostHog } from './src/lib/observe/site-project';
import { contentSecurityPolicy, securityHeaders, stageFramingHeaders } from './src/lib/security-headers';
import { STAGE_OR_HUB_HOST_VALUE, stageHeaders, stageRewrites } from './src/lib/stage-hosting';
import { DEFAULT_THEME } from './src/themes/registry';
import { STATIC_PUBLIC_ROUTES, STATIC_UNLESS, staticTreePath } from './src/themes/routes';

// CSP and HSTS live here rather than in `src/proxy.ts`: the proxy's matcher skips `api/`, `_next/`,
// `t/`, `fonts/`, `assets/` and any path with a dot, and `/t/<theme>` is the statically rendered
// theme tree visitors reach directly. `headers()` covers all of that, minus the storage routes
// below, which serve user bytes under their own stricter sandbox policy. The
// reasoning, and why there is no nonce, is in src/lib/security-headers.ts.
const headerOptions = { production: process.env.NODE_ENV === 'production' };

/**
 * The browser's copy of the site origin, when the deployment is the only thing that knows it.
 *
 * `src/lib/env.public.ts` reads `NEXT_PUBLIC_SITE_URL` literally so Next can inline it, and
 * `assertSameOriginJson` compares every capability POST's `Origin` against it. A preview
 * deployment has its own hostname, so a project-wide value would make every preview reject its own
 * forms. `VERCEL_URL` is that deployment's hostname and is present at build time.
 *
 * Only when the variable is unset AND we are building on Vercel: an explicit value always wins,
 * and a build anywhere else keeps reading the variable at runtime, which is what the e2e suite
 * (`tests/e2e/helpers/principal.ts`) relies on.
 */
const deploymentSiteUrl = (() => {
  if (process.env.NEXT_PUBLIC_SITE_URL || !process.env.VERCEL) return null;
  const host = process.env.VERCEL_ENV === 'production'
    ? (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL)
    : process.env.VERCEL_URL;
  return host ? `https://${host}` : null;
})();

/**
 * Build inputs that happen to live under `public/` and so would be served to anyone who asked.
 *
 * The media manifest and the photo licence ledger are read at build time (the picture markup, the
 * credits page). Both list the photographs of the venue by name, which is exactly what a signed-out
 * reader is not told. Nothing in the browser fetches either file, so the request is sent nowhere and
 * answers 404; the credits a licence asks for are on `/credits`, where the signed-in reader who can
 * see those photographs finds them.
 */
const UNSERVED_DATA_FILES = ['/media/botanical-deco/manifest.json', '/assets/attributions.json'].map((source) => ({ source, destination: '/_data-not-served' }));

/**
 * A request with no session, for a public page that has a prerendered copy, is answered from that
 * copy (src/themes/routes.ts). Decided here, on the request alone and before the proxy's matcher
 * would have let it in, so on Vercel the cached page is served without running a function; a
 * request that carries any of `STATIC_UNLESS` falls through to the page that renders for its reader.
 */
const STATIC_PUBLIC_REWRITES = STATIC_PUBLIC_ROUTES.map((source) => ({ source, missing: [...STATIC_UNLESS], destination: staticTreePath(DEFAULT_THEME, source) }));

/** `missing` for a header rule that must not apply on a design-stage host (src/lib/stage-hosting.ts). */
const NOT_A_STAGE_HOST = [{ type: 'host' as const, value: STAGE_OR_HUB_HOST_VALUE }];

const sitePostHog = deployedPostHog(process.env);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // `next build` typechecks the whole project before it emits anything: 43 of a 55-second build
  // here. CI has a typecheck job of its own, and every browser-test shard builds, so those builds
  // set BUILD_SKIP_TYPECHECK and leave the check to that job. Nothing else sets it: a deploy build
  // (Vercel) and a developer's `npm run build` still typecheck.
  ...(process.env.BUILD_SKIP_TYPECHECK === '1' ? { typescript: { ignoreBuildErrors: true } } : {}),
  // The deployed commit, for the browser: every error report and problem report says which build
  // it came from (src/lib/diagnostics/recorder.ts). Empty off Vercel, where the recorder says `dev`.
  env: {
    NEXT_PUBLIC_BUILD_SHA: (process.env.VERCEL_GIT_COMMIT_SHA ?? '').slice(0, 7),
    ...(deploymentSiteUrl ? { NEXT_PUBLIC_SITE_URL: deploymentSiteUrl } : {}),
    // Session tracing on this site's own production deployment, with nothing to set by hand
    // (src/lib/observe/site-project.ts). Anywhere else, only when the variables are set.
    ...(sitePostHog ? { NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: sitePostHog.token, NEXT_PUBLIC_POSTHOG_HOST: sitePostHog.host } : {}),
  },
  // Loaded by Node at run time, not compiled into the server bundle. The first list has to be
  // (native, wasm or worker-based packages). The second is there for the dev server's
  // memory only: every route reaches these libraries, and compiling them again for each route and
  // layer was another third of the compiler's footprint (5.9 GB -> 4.2 GB over the same 34
  // routes). A production build bundles them instead, because a cold server start has to read every
  // file it loads: left external, the startup hook alone read some 2,000 small files from
  // node_modules. Server-side only: the browser bundle is unaffected.
  serverExternalPackages: [
    '@electric-sql/pglite', '@electric-sql/pglite-pgvector', 'pino', 'pino-pretty', 'postgres', 'sharp', 'drizzle-orm',
    ...(process.env.NODE_ENV === 'production'
      ? []
      : ['better-auth', '@better-auth/passkey', '@better-auth/drizzle-adapter', 'ai', 'zod', 'heic-convert', 'exifr', 'file-type', '@vercel/connect', '@aws-sdk/client-s3', '@aws-sdk/s3-request-presigner']),
  ],
  // Migrations are read from disk at runtime (db:migrate, dev auto-migrate).
  outputFileTracingIncludes: { '/**': ['./src/db/migrations/**'] },
  // The on-device models (src/lib/ai/local) run only in the browser's worker. No server code loads
  // them, and a server function must never carry them: onnxruntime-node alone is hundreds of MB.
  outputFileTracingExcludes: { '/**': ['node_modules/@huggingface/transformers/**', 'node_modules/onnxruntime-node/**', 'node_modules/onnxruntime-web/**'] },
  async headers() {
    // Everything EXCEPT the routes that serve user-uploaded bytes. Those set their own
    // `Content-Security-Policy: sandbox`, which is strictly stronger for a document the site did
    // not write, and a blanket `/(.*)` rule replaces it with this one — measured, not assumed:
    // `tests/e2e/media-upload.spec.ts` asserts `sandbox` on a served derivative and received the
    // site policy instead. That inverted the intent twice over, because the permissive `img-src`
    // and `media-src` in security-headers.ts are justified BY that per-route sandbox.
    // The rights headers (no AI training, no text and data mining; src/lib/rights.ts) set keys the
    // security headers do not, so the two sets never override each other.
    return [
      { source: '/((?!api/dev/storage/|api/uploads/).*)', headers: securityHeaders(headerOptions) },
      { source: '/gifts', headers: [{ key: 'Content-Security-Policy', value: contentSecurityPolicy(headerOptions, { registry: true }) }] },
      { source: '/admin/gifts', headers: [{ key: 'Content-Security-Policy', value: contentSecurityPolicy(headerOptions, { registry: true }) }] },
      ...rightsHeaders(),
      ...stageHeaders(stageFramingHeaders(headerOptions)),
      // Files under public/. Next's default for them is `max-age=0`: a returning guest's browser
      // asked about every picture and font on every visit. Pictures and icons keep their names when
      // they are replaced, so a day, then revalidate in the background for a month. Only real file
      // types: `/media/mine` and its neighbours are guests' pages, and stay `no-store`. Never on a
      // stage host: what a stage serves is for a signed-in admin, and is not marked `public`.
      { source: '/:dir(media|icons|assets)/:file(.+\\.(?:avif|jpe?g|png|svg|webp))', missing: NOT_A_STAGE_HOST, headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=2592000' }] },
      // The fonts and the atlas are addressed by content hash (`?v=`: scripts/fonts/subset.py,
      // src/themes/shared/atlas/files.ts), so they are never asked about again, and a regenerated
      // file arrives under a new URL. Only the hashed address is immutable: a request without `?v=`
      // revalidates as before.
      { source: '/:dir(fonts|assets/atlas)/:path*', has: [{ type: 'query', key: 'v' }], missing: NOT_A_STAGE_HOST, headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    ];
  },
  // Pages folded into the guest portal keep their old addresses as permanent redirects, so a link
  // already shared still arrives. Named aliases live in src/lib/site-redirects.ts, which the
  // inventory and the crawler read too. Retired adventure URLs (same-day merges) stay in
  // src/content/adventure-slug-redirects.json.
  async redirects() {
    return [
      ...REDIRECTS.map((r) => ({ source: r.source, destination: r.destination, permanent: r.permanent })),
      ...adventureSlugRedirects,
    ];
  },
  // The design pipeline's stages, served from public/_stages/ at <stage>.dev.<domain> (and by path
  // outside production). Before the app's own routes and files: see src/lib/stage-hosting.ts.
  // The prerendered public pages come last: a stage host's `/` has already been rewritten by then.
  async rewrites() {
    return { beforeFiles: [...UNSERVED_DATA_FILES, ...stageRewrites({ production: process.env.VERCEL_ENV === 'production' }), ...STATIC_PUBLIC_REWRITES], afterFiles: [], fallback: [] };
  },
  // Sandboxes with parallel worktrees symlink node_modules outside the project; Turbopack needs its
  // filesystem root to contain the link target. Unset in normal checkouts and CI.
  ...(process.env.NEXT_TURBOPACK_ROOT ? { turbopack: { root: process.env.NEXT_TURBOPACK_ROOT } } : {}),
};

export default nextConfig;
