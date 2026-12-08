const fs = require("fs");
const path = require("path");

const siteRoot = path.resolve(process.argv[2] || "_site");
if (!fs.existsSync(siteRoot)) throw new Error(`Built site directory does not exist: ${siteRoot}`);

const htmlFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && entry.name.endsWith(".html")) htmlFiles.push(full);
  }
}

function localTarget(raw, fromFile) {
  if (!raw || /^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(raw)) return null;
  const pathname = raw.split(/[?#]/, 1)[0];
  if (!pathname) return null;
  const baseDir = fromFile ? path.dirname(fromFile) : siteRoot;
  const direct = path.resolve(baseDir, pathname.replace(/^\//, ""));
  if (fs.existsSync(direct)) return direct;
  return path.join(direct, "index.html");
}

walk(siteRoot);
const failures = [];
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, "utf8");
  const label = path.relative(siteRoot, file).replace(/\\/g, "/");
  if (/^(?:google|yandex)[^/]*\.html$|^(?:404|offline)\.html$/i.test(label)) continue;
  // Quarto RevealJS pages and generated presentation support files are
  // standalone presentations, not normal document-layout pages.
  if (/^posts\/.*\.html$/i.test(label) && /class=["'][^"']*\breveal\b/i.test(html)) continue;
  if (/^site_libs\//i.test(label)) continue;
  // Quarto alias pages are JS redirects, not authored content pages.
  if (/<title>Redirect<\/title>/i.test(html)) continue;
  if (!/<meta\b[^>]*\bname=["']description["'][^>]*\bcontent=["'][^"']+["']/i.test(html)) failures.push(`${label}: missing meta description`);
  if (!/<link\b[^>]*\brel=["']canonical["']/i.test(html)) failures.push(`${label}: missing canonical URL`);
  if (!/<meta\b[^>]*\bproperty=["']og:title["']/i.test(html)) failures.push(`${label}: missing Open Graph title`);
  if (!/<meta\b[^>]*\bname=["']twitter:card["']/i.test(html)) failures.push(`${label}: missing Twitter card metadata`);
  if (!/<html\b[^>]*\blang=["'][^"']+["']/i.test(html)) failures.push(`${label}: missing html lang`);
  if ((html.match(/<h1\b/gi) || []).length !== 1) failures.push(`${label}: expected exactly one h1`);
  if (!/<a\b[^>]*\bclass=["'][^"']*\bskip-link\b/i.test(html)) failures.push(`${label}: missing skip link`);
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
  }
  for (const link of html.matchAll(/<a\b([^>]*)>/gi)) {
    const attrs = link[1];
    if (/\btarget=["']_blank["']/i.test(attrs) && !/\brel=["'][^"']*\bnoopener\b/i.test(attrs)) failures.push(`${label}: target=_blank link lacks rel=noopener`);
  }
  for (const ref of html.matchAll(/\b(?:href|src)=["']([^"']+)["']/gi)) {
    const target = localTarget(ref[1], file);
    if (target && !fs.existsSync(target)) failures.push(`${label}: missing local asset ${ref[1]}`);
  }
}

const serviceWorker = path.join(siteRoot, "sw.js");
if (fs.existsSync(serviceWorker)) {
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
  if (new Set(sitemapUrls).size !== sitemapUrls.length) failures.push("sitemap.xml: duplicate URLs found");
  for (const url of sitemapUrls) {
    if (!/^https:\/\/rickylixi\.github\.io(?:\/|$)/.test(url)) failures.push(`sitemap.xml: non-canonical URL ${url}`);
  }
} else {
  failures.push("sitemap.xml: missing sitemap");
}

if (failures.length) throw new Error(`Site validation failed:\n${failures.join("\n")}`);
console.log(`Validated ${htmlFiles.length} HTML files and sitemap.xml.`);
