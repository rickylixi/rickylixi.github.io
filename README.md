# rickylixi.github.io

Personal academic site built with **Quarto**. Content is authored in `.qmd`,
rendered to `_site`, and deployed to GitHub Pages by GitHub Actions.

## Features

- **Performance**: PurgeCSS-minified CSS, lazy loading, Service Worker caching
- **SEO**: structured data, sitemap, canonical URLs, legacy URL aliases
- **Offline support**: Service Worker with offline fallback page
- **Responsive & accessible**: dark mode, skip link, breadcrumbs
- **Interactive**: Supabase-backed guestbook and visitor counter
- **Analytics**: GA4, loaded unconditionally
- **Math**: MathJax on pages with formulas, precompiled TikZ diagrams served as SVG

## Prerequisites

- **Quarto** 1.11+ (`quarto --version`)
- **Node.js** 22.12+ (`node -v`)

## Quick start

```bash
npm ci
quarto preview
```

`quarto render` runs these automatically:

1. `node scripts/generate-content.js` — rebuilds `_generated/*.md` from `_data/*.yml`
2. `node build.js` — minifies CSS and generates `sw.js` with a content-based cache version
3. Quarto renders all `.qmd` files into `_site`
4. `node scripts/clean-output.js` — removes `_site/.quarto` and `_site/search.json`
5. `node scripts/normalize-aliases.js`, `add-citation-metadata.js`, `generate-sitemap.js`, and `generate-feeds.js` — canonical alias redirects, generated Highwire citation metadata for posts, sitemap, and hidden Atom/RSS feeds

## Authoring

- Main pages: `index.qmd`, `research.qmd`, `teaching.qmd`, `personal.qmd`, `guestbook.qmd`
- Blog posts: `posts/*.qmd` (use `YYYY-MM-DD-slug.qmd`; add old URLs under `aliases`). The listing on `posts/index.qmd` is generated from these files into `_generated/posts.md` — a static list that avoids Quarto's listing scripts. The homepage Recent Posts section is generated the same way into `_generated/recent-posts.md` (newest three).
- Publications/teaching/books data: `_data/*.yml`, rendered through `_generated/*.md`
- Site config: `_quarto.yml`
- Shared layout: `includes/page.html` and its head, header, comments and footer partials
- Set `show-comments: true` on HTML posts to load Giscus near the end of the article.
- Give images `width`, `height` and `alt`. External links and PDFs use `{target="_blank" rel="noopener noreferrer"}`. The site validator checks the generated HTML.

To add a blog post, copy an existing `posts/*.qmd` and set `title`, `date`,
`description`, `lang`, `categories` and `aliases`. Do not add `citation_*`
fields: citation metadata is generated from that front matter. When revising
published content, add or bump `date-modified`; dates for undated pages and `_data` dependencies
live in `scripts/sitemap-dates.js`. Sitemap dates are explicit, never derived
from checkout depth or build time.

Quarto discovers inline images. Keep responsive variants under `image/optimized/`
and list additional downloads or dynamically loaded files in `_quarto.yml`.
Run `npm run validate:site` after rendering. It fails
on missing references, unreferenced published files, and source files such as
unlinked TeX or unminified CSS. This controls the deployed site only: sources
in the public GitHub repository remain public.

`npm test` checks JavaScript syntax and runs Node tests for links, dates, post selection, cache versions and visitor counting. The site validator also checks the rendered homepage, article citations, feed order and main landmark.

## Deployment

Push to `main` — `.github/workflows/pages.yml` renders and deploys `_site`.
In the repository settings, set **Pages → Build and deployment → Source** to
**GitHub Actions**.

Local production build:

```bash
npm ci
node scripts/generate-content.js
npm test
quarto render
npm run validate:site
```

## Configuration

- `_quarto.yml`: site metadata, resources, HTML format, includes. Node scripts read `website.site-url`, `website.title` and `site-author` via `scripts/config.js`.
- `build.js`: CSS pipeline and Service Worker generation
- `sw.template.txt`: Service Worker source (cache version is injected by `build.js`)
- `_data/*.yml`: publications, teaching and book data
- `supabase/`: database schema, RLS and RPC functions

## Supabase setup

See `supabase/HARDENING.md` first. An empty database uses the full filename
sequence (`--print-empty`); an existing database uses only the convergent
migration (`--print`) after backup and the documented pre-flight checks. The
helper only prints SQL; it never connects to Supabase.

```bash
node scripts/setup-supabase.js
node scripts/setup-supabase.js --print
```

## Local tools

```bash
node scripts/convert-images.js --src=image --out=image/optimized --formats=webp,avif
node scripts/build-tikz.js
```

The image workflow uploads an artifact only; it does not commit optimized
images, so run the converter locally and review/commit its output.
`build-tikz.js` is a local-only TeX Live helper that precompiles
`tikz-src/*.tex` to committed `assets/tikz/*.svg` (`TEXLIVE_BIN` overrides the
TeX bin directory); CI does not run it. After regenerating an SVG, recheck its
`width`/`height` attributes in the QMD (dvisvgm sizes are in pt).

## Performance testing

Lighthouse runs in `.github/workflows/lighthouse.yml` against the built site,
with budgets in `.github/lighthouse-budget.json`. There is no local LHCI
configuration in this repository; for a local check, serve `_site` and run
Chrome DevTools Lighthouse against the same four URLs as the workflow.

## Troubleshooting

- **Missing styles**: run `npm ci` then `quarto render` (CSS is generated first).
- **Stale cache**: unregister the Service Worker in DevTools and reload.
- **Clean rebuild**: delete `_site` and `.quarto`, run `node scripts/generate-content.js`, then `quarto render` (do not delete `_generated`; Quarto resolves its includes before pre-render).
