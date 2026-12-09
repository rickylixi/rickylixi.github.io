# rickylixi.github.io

Personal academic site built with **Quarto**. Content is authored in `.qmd`,
rendered to `_site`, and deployed to GitHub Pages by GitHub Actions.

## Features

- **Performance**: PurgeCSS-minified CSS, lazy loading, Service Worker caching
- **SEO**: structured data, sitemap, canonical URLs, legacy URL aliases
- **Offline support**: Service Worker with offline fallback page
- **Responsive & accessible**: dark mode, skip link, breadcrumbs
- **Interactive**: Supabase-backed guestbook and visitor counter
- **Analytics**: GA4 (IP anonymized), loaded unconditionally
- **Math**: MathJax via Quarto; TikZ rendered in the browser by TikZJax from `<script type="text/tikz">` blocks (precompiled SVG diagrams are also supported)

## Prerequisites

- **Quarto** 1.11+ (`quarto --version`)
- **Node.js** 20+ (`node -v`)

## Quick start

```bash
npm ci
quarto preview
```

`quarto render` runs these automatically:

1. `node scripts/generate-content.js` — rebuilds `_generated/*.md` from `_data/*.yml`
2. `node build.js` — minifies CSS, writes the asset manifest and `sw.js`
3. Quarto renders all `.qmd` files into `_site`
4. `node scripts/clean-output.js` — removes authoring-only directories from `_site`

## Authoring

- Main pages: `index.qmd`, `research.qmd`, `teaching.qmd`, `personal.qmd`, `guestbook.qmd`
- Blog posts: `posts/*.qmd` (use `YYYY-MM-DD-slug.qmd`; add old URLs under `aliases`). The listing on `posts/index.qmd` is generated from these files into `_generated/posts.md` — a static list that avoids Quarto's listing scripts.
- Publications/teaching/books data: `_data/*.yml`, rendered through `_generated/*.md`
- Site config: `_quarto.yml`
- Shared chrome: `includes/head.html`, `header.html`, `footer.html`

To add a blog post, copy an existing `posts/*.qmd` and set `title`, `date`,
`description`, `categories` and `aliases`.

## Deployment

Push to `main` — `.github/workflows/pages.yml` renders and deploys `_site`.
In the repository settings, set **Pages → Build and deployment → Source** to
**GitHub Actions**.

Local production build:

```bash
npm ci
quarto render
```

## Configuration

- `_quarto.yml`: site metadata, resources, HTML format, includes
- `build.js`: CSS pipeline and Service Worker generation
- `sw.template.txt`: Service Worker source (manifest hash is injected by `build.js`)
- `_data/*.yml`: publications, teaching and book data
- `supabase/`: database schema, RLS and RPC functions

## Supabase setup

Apply migrations in `supabase/migrations/` in filename order. To print a
migration's SQL without executing it:

```bash
node scripts/setup-supabase.js --print
```

## Image optimization

```bash
node scripts/convert-images.js --src=image --out=image/optimized --formats=webp,avif
```

## Performance testing

```bash
npm install -g @lhci/cli@0.12.x
lhci autorun
```

Budgets live in `.github/lighthouse-budget.json`.

## Troubleshooting

- **Missing styles**: run `npm ci` then `quarto render` (CSS is generated first).
- **Stale cache**: unregister the Service Worker in DevTools and reload.
- **Clean rebuild**: delete `_site`, `.quarto`, `_generated`, then `quarto render`.
