const { baseUrl, opensNewTab } = require("./config");
const fs = require("fs");
const path = require("path");
const { loadPosts, loadRecentPosts } = require("./posts");
const { citationMetadata } = require("./add-citation-metadata");

const siteRoot = path.resolve(process.argv[2] || "_site");
if (!fs.existsSync(siteRoot)) throw new Error(`Built site directory does not exist: ${siteRoot}`);

const htmlFiles = [];
const allFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile()) {
      allFiles.push(path.relative(siteRoot, full).replace(/\\/g, "/"));
      if (entry.name.endsWith(".html")) htmlFiles.push(full);
    }
  }
}

walk(siteRoot);
const failures = [];
const aliasCanonicals = [];
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, "utf8");
  const label = path.relative(siteRoot, file).replace(/\\/g, "/");
  if (/^(?:google|yandex)[^/]*\.html$|^(?:404|offline)\.html$/i.test(label)) continue;
  // Quarto RevealJS pages and generated presentation support files are
  // standalone presentations, not normal document-layout pages.
  if (/^posts\/.*\.html$/i.test(label) && /class=["'][^"']*\breveal\b/i.test(html)) continue;
  if (/^site_libs\//i.test(label)) continue;
  // Quarto alias pages are JS redirects, not authored content pages.
  if (/<title>Redirect<\/title>/i.test(html)) {
    const canonical = (html.match(/<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["']/i) || [])[1];
    if (!canonical) failures.push(`${label}: alias missing canonical URL`);
    else aliasCanonicals.push(canonical);
    if (!/<meta\b[^>]*\bhttp-equiv=["']refresh["']/i.test(html)) failures.push(`${label}: alias missing meta refresh`);
    continue;
  }
  if (!/<meta\b[^>]*\bname=["']description["'][^>]*\bcontent=["'][^"']+["']/i.test(html)) failures.push(`${label}: missing meta description`);
  if (!/<link\b[^>]*\brel=["']canonical["']/i.test(html)) failures.push(`${label}: missing canonical URL`);
  if (!/<meta\b[^>]*\bproperty=["']og:title["']/i.test(html)) failures.push(`${label}: missing Open Graph title`);
  if (!/<meta\b[^>]*\bname=["']twitter:card["']/i.test(html)) failures.push(`${label}: missing Twitter card metadata`);
  if (!/<html\b[^>]*\blang=["'][^"']+["']/i.test(html)) failures.push(`${label}: missing html lang`);
  if ((html.match(/<h1\b/gi) || []).length !== 1) failures.push(`${label}: expected exactly one h1`);
  // Quarto inserts a title block into native <main>, moving the guestbook
  // heading above the breadcrumb and adding an extra header on mobile.
  const landmarks = html.match(/<[^>]+\srole="main"[^>]*>/gi) || [];
  if (landmarks.length !== 1 || !landmarks[0].includes('id="main-content"') ||
      !landmarks[0].includes('tabindex="-1"') || html.includes('id="title-block-header"')) {
    failures.push(`${label}: unexpected main landmark or injected title block`);
  }
  if (!/<a\b[^>]*\bclass=["'][^"']*\bskip-link\b/i.test(html)) failures.push(`${label}: missing skip link`);
  if (html.includes('class="breadcrumb"') !== (label !== "index.html")) {
    failures.push(`${label}: unexpected or missing static breadcrumb`);
  }
  for (const [tag] of html.matchAll(/<script\b[^>]*\bsrc=["'][^"']+["'][^>]*>/gi)) {
    if (!/\s(?:defer|async)\b|\btype=["']module["']/i.test(tag)) {
      failures.push(`${label}: parser-blocking script ${tag}`);
    }
  }
  for (const button of html.matchAll(/<button\b[^>]*\bid=["']theme-toggle["'][^>]*>/gi)) {
    if (!/\baria-label=["'][^"']+["']/i.test(button[0])) failures.push(`${label}: theme toggle missing aria-label`);
  }
  for (const control of html.matchAll(/<(input|textarea|select)\b([^>]*)>/gi)) {
    const attrs = control[2];
    if (/\btype=["'](?:hidden|submit|button)["']/i.test(attrs)) continue;
    if (/\baria-label(?:ledby)?=["']/i.test(attrs)) continue;
    const id = (attrs.match(/\bid=["']([^"']+)["']/i) || [])[1];
    const labelled = id && new RegExp(`<label\\b[^>]*\\bfor=["']${id}["']`, "i").test(html);
    if (!labelled) failures.push(`${label}: form control without an associated label (${control[0].slice(0, 80)})`);
  }
  for (const image of html.matchAll(/<img\b[^>]*>/gi)) {
    if (!/\balt=["'][^"']*["']/i.test(image[0])) failures.push(`${label}: image without alt text`);
    if (!/\swidth=["']\d+["']/.test(image[0]) || !/\sheight=["']\d+["']/.test(image[0])) {
      failures.push(`${label}: missing image dimensions ${image[0]}`);
    }
  }
  for (const link of html.matchAll(/<a\b([^>]*)>/gi)) {
    const attrs = link[1];
    const href = attrs.match(/\shref=(?:"([^"]+)"|'([^']+)')/i);
    if (!href) continue;
    const url = new URL(href[1] ?? href[2], `${baseUrl}/${label}`);
    const newTab = opensNewTab(url);
    const rel = attrs.match(/\srel=["']([^"']*)["']/i)?.[1].split(/\s+/) || [];
    if (newTab !== /\starget=["']_blank["']/i.test(attrs)
        || (newTab && (!rel.includes("noopener") || !rel.includes("noreferrer")))) {
      failures.push(`${label}: unexpected link target or rel for ${url.href}`);
    }
  }
  // Local references are checked for every file below, including the
  // RevealJS, alias, 404 and offline pages skipped by this quality loop.
}

// --- Citation metadata ---------------------------------------------------
// Published posts, and only published posts, carry exactly the Highwire set
// generated from their front matter. loadPosts() also rejects citation_*
// fields in QMD, so the dead duplicate metadata cannot return.
function decodeHtml(value) {
  return value
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}
const expectedCitation = new Map(
  loadPosts().map((post) => [`posts/${post.slug}`, citationMetadata(post)]),
);
for (const file of htmlFiles) {
  const label = path.relative(siteRoot, file).replace(/\\/g, "/");
  const html = fs.readFileSync(file, "utf8");
  const actual = [...html.matchAll(/<meta\b[^>]*>/gi)].flatMap((match) => {
    const name = (match[0].match(/\bname=["'](citation_[^"']*)["']/i) || [])[1];
    if (!name) return [];
    const contentMatch = match[0].match(/\bcontent=(?:"([^"]*)"|'([^']*)')/i);
    const content = contentMatch?.[1] ?? contentMatch?.[2];
    return [[name, content === undefined ? null : decodeHtml(content)]];
  });
  const expected = expectedCitation.get(label) || [];
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failures.push(
      `${label}: citation metadata ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
    );
  }
}
for (const label of expectedCitation.keys()) {
  if (!fs.existsSync(path.join(siteRoot, label))) {
    failures.push(`${label}: published post missing from built site`);
  }
}

// --- Homepage recent posts -----------------------------------------------
// Exactly the newest posts, in listing order, as plain static links: the
// point is a one-hop crawl path from the indexed homepage, so a stale,
// reordered, or script-loaded list must fail the build.
{
  const homepage = fs.readFileSync(path.join(siteRoot, "index.html"), "utf8");
  const actual = [...homepage.matchAll(/<h3\b[^>]*\bclass="post-title"[^>]*>\s*<a\b[^>]*\bhref="([^"]+)"/gi)]
    .map((match) => match[1].replace(/^\.\//, "/")); // Quarto relativizes root links
  const expected = loadRecentPosts().map((post) => `/posts/${post.slug}`);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failures.push(
      `index.html: recent posts ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
    );
  }
}

// --- Public resource boundary -------------------------------------------
// Collect every local reference the built site makes (page href/src/srcset,
// Open Graph/Twitter/JSON-LD absolute URLs, CSS url(), manifest icons, and
// absolute paths in scripts such as the service-worker registration and
// precache list), then require that each one exists and that nothing else
// was published. This keeps _quarto.yml's resource list honest in both
// directions: a referenced asset missing from it, and an unreferenced or
// source file (TeX exam/answer sources, the unminified stylesheet, unused
// images) re-entering _site, both fail the build. Quarto's own site_libs/
// and the HTML pages themselves are outside this boundary.
const referenced = new Map();
function addReference(raw, from) {
  if (!raw) return;
  let value = raw.trim();
  if (value.startsWith(baseUrl)) {
    value = value.slice(baseUrl.length) || "/";
    if (!/^[/?#]/.test(value)) return;
  }
  if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(value)) return;
  let pathname = value.split(/[?#]/, 1)[0];
  if (!pathname) return;
  try { pathname = decodeURIComponent(pathname); } catch {}
  let relative = pathname.startsWith("/")
    ? path.posix.normalize(pathname.slice(1))
    : path.posix.normalize(path.posix.join(path.posix.dirname(from), pathname));
  const full = path.join(siteRoot, relative);
  if (relative === ".") relative = "index.html";
  else if (pathname.endsWith("/") || (fs.existsSync(full) && fs.statSync(full).isDirectory())) {
    relative = path.posix.join(relative, "index.html");
  }
  if (!referenced.has(relative)) referenced.set(relative, from);
}

for (const label of allFiles) {
  if (label.startsWith("site_libs/") || !/\.(html|css|js|json|xml|txt)$/.test(label)) continue;
  const text = fs.readFileSync(path.join(siteRoot, label), "utf8");
  if (label.endsWith(".html")) {
    for (const m of text.matchAll(/\b(?:href|src|poster)=["']([^"']+)["']/gi)) addReference(m[1], label);
    for (const m of text.matchAll(/\bsrcset=["']([^"']+)["']/gi)) {
      for (const part of m[1].split(",")) addReference(part.trim().split(/\s+/)[0], label);
    }
    // og:image / twitter:image and friends; other meta content is prose.
    for (const m of text.matchAll(/\bcontent=["'](\/[^"']*)["']/gi)) {
      addReference(m[1], label);
    }
    // Inline scripts, e.g. navigator.serviceWorker.register('/sw.js').
    for (const m of text.matchAll(/["'](\/[A-Za-z0-9_.\/-]+\.[A-Za-z0-9]+)["']/g)) addReference(m[1], label);
  }
  if (label.endsWith(".css")) {
    for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) addReference(m[1], label);
  }
  if (label.endsWith(".js")) {
    // Absolute paths with a file extension only: Supabase REST paths
    // (/rest/v1/...) and cache directory prefixes (/image/) are not files.
    for (const m of text.matchAll(/["'`](\/[^"'`\s]+)["'`]/g)) {
      if (/\.[A-Za-z0-9]+$/.test(m[1].split(/[?#]/, 1)[0])) addReference(m[1], label);
    }
  }
  if (label.endsWith(".json")) {
    let data;
    try { data = JSON.parse(text); } catch { failures.push(`${label}: invalid JSON`); }
    for (const icon of data?.icons || []) addReference(icon.src, label);
    addReference(data?.start_url, label);
  }
  // Canonical/JSON-LD/feed/sitemap/robots absolute URLs anywhere.
  for (const suffix of text.split(baseUrl).slice(1)) {
    const pathname = suffix.match(/^\/[^\s"'<>\\)]*/)?.[0];
    if (pathname) addReference(pathname, label);
  }
}

for (const [relative, from] of referenced) {
  if (!fs.existsSync(path.join(siteRoot, relative))) {
    failures.push(`${from}: missing referenced file ${relative}`);
  }
}

// Well-known/generated files nobody has to link to, and the two TeX
// templates the teaching page links deliberately. Publishing another
// source file means adding it here on purpose, not widening a glob.
const unlinkedAllowed = new Set([
  "robots.txt", "sitemap.xml", "feed.xml", "rss.xml", "BingSiteAuth.xml", "favicon.ico",
  "80ea40aecaa4140ba4b2bd64a674769c.txt", // IndexNow ownership key, fetched by search engines
]);
const linkedTex = new Set(["teaching/latex-article.tex", "teaching/latex-beamer.tex"]);
for (const label of allFiles) {
  if (label.startsWith("site_libs/") || label.endsWith(".html")) continue;
  if ((label.endsWith(".tex") && !linkedTex.has(label))
    || (label.startsWith("stylesheets/") && label !== "stylesheets/styles.min.css")
    || /\.(qmd|yml|yaml|sql|md)$/.test(label)
    || /^(?:_data|_generated|scripts|supabase|includes|tikz-src)\//.test(label)) {
    failures.push(`${label}: source file must not be published`);
  } else if (!referenced.has(label) && !unlinkedAllowed.has(label)) {
    failures.push(`${label}: published but referenced nowhere`);
  }
}

const serviceWorker = path.join(siteRoot, "sw.js");
if (!fs.existsSync(serviceWorker)) failures.push("sw.js: missing service worker");
else {
  require("child_process").execFileSync(process.execPath, ["--check", serviceWorker], { stdio: "inherit" });
}

const sitemapPath = path.join(siteRoot, "sitemap.xml");
if (fs.existsSync(sitemapPath)) {
  const sitemap = fs.readFileSync(sitemapPath, "utf8");
  if (!/<urlset\b[^>]*xmlns=["']http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9["']/i.test(sitemap)) {
    failures.push("sitemap.xml: invalid sitemap namespace");
  }
  const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/gi)].map((match) => match[1]);
  if (sitemapUrls.length === 0) failures.push("sitemap.xml: no URLs found");
  // Every URL needs one real, non-future YYYY-MM-DD lastmod; the generator
  // refuses missing dates, and this catches a hand-edited or stale sitemap.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
  for (const entry of sitemap.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
    const loc = (entry[1].match(/<loc>([^<]+)<\/loc>/i) || [])[1] || "(no loc)";
    const dates = [...entry[1].matchAll(/<lastmod>([^<]*)<\/lastmod>/gi)].map((m) => m[1].trim());
    if (dates.length !== 1) {
      failures.push(`sitemap.xml: ${loc} has ${dates.length} lastmod dates, expected one`);
      continue;
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dates[0]);
    const parsed = match && new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
    if (!parsed || parsed.toISOString().slice(0, 10) !== dates[0]) {
      failures.push(`sitemap.xml: ${loc} has illegal lastmod ${JSON.stringify(dates[0])}`);
    } else if (dates[0] > today) {
      failures.push(`sitemap.xml: ${loc} has future lastmod ${dates[0]}`);
    }
  }
  if (new Set(sitemapUrls).size !== sitemapUrls.length) failures.push("sitemap.xml: duplicate URLs found");
  for (const url of sitemapUrls) {
    if (url !== baseUrl && !url.startsWith(baseUrl + "/")) failures.push(`sitemap.xml: non-canonical URL ${url}`);
    else {
      const pathname = new URL(url).pathname;
      const target = pathname.endsWith("/") ? path.join(siteRoot, pathname, "index.html") : path.join(siteRoot, pathname);
      if (!fs.existsSync(target)) failures.push(`sitemap.xml: missing file for ${url}`);
    }
  }
  for (const canonical of aliasCanonicals) {
    if (!sitemapUrls.includes(canonical)) failures.push(`alias canonical not in sitemap: ${canonical}`);
  }
} else {
  failures.push("sitemap.xml: missing sitemap");
}

const expectedUrls = loadPosts().map((post) => `${baseUrl}/posts/${post.slug}`);
for (const [name, pattern] of [
  ["feed.xml", /<entry>[\s\S]*?<id>([^<]+)<\/id>/g],
  ["rss.xml", /<guid\b[^>]*>([^<]+)<\/guid>/g],
]) {
  const feedPath = path.join(siteRoot, name);
  if (!fs.existsSync(feedPath)) failures.push(`${name}: missing feed`);
  else {
    const feed = fs.readFileSync(feedPath, "utf8");
    const urls = [...feed.matchAll(pattern)].map((m) => decodeHtml(m[1]));
    if (!urls.length || JSON.stringify(urls) !== JSON.stringify(expectedUrls)) {
      failures.push(`${name}: entries differ from published posts or are out of order`);
    }
    if (feed.includes(`${baseUrl}/blog/`)) failures.push(`${name}: legacy /blog/ URL`);
  }
}

if (failures.length) throw new Error(`Site validation failed:\n${failures.join("\n")}`);
console.log(`Validated ${htmlFiles.length} HTML files and sitemap.xml.`);
