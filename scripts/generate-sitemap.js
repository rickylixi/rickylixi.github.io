const fs = require("fs");
const path = require("path");
const { readFrontMatter, dateOnly } = require("./metadata");
const { modified, dependencies } = require("./sitemap-dates");
const { loadPosts, loadRecentPosts } = require("./posts");

const root = path.resolve(__dirname, "..");
const site = path.join(root, "_site");
const { baseUrl } = require("./config");

// <lastmod> comes only from front matter and scripts/sitemap-dates.js:
// never from git (a shallow checkout would date every page at HEAD), file
// mtimes (checkout time), or the build date. A page with no explicit date
// fails the build so the omission is fixed rather than papered over.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" })
  .format(new Date());

function sitemapDate(value, label) {
  const date = dateOnly(value, label);
  if (date > today) throw new Error(`${label}: sitemap date ${date} is in the future`);
  return date;
}

for (const [file, date] of Object.entries(modified)) {
  if (!fs.existsSync(path.join(root, file))) {
    throw new Error(`sitemap-dates.js: no such file ${file}`);
  }
  modified[file] = sitemapDate(date, `sitemap-dates.js ${file}`);
}
for (const [file, deps] of Object.entries(dependencies)) {
  if (!fs.existsSync(path.join(root, file))) {
    throw new Error(`sitemap-dates.js: no such file ${file}`);
  }
  for (const dep of deps) {
    if (!["@posts", "@recent-posts"].includes(dep) && !modified[dep]) {
      throw new Error(`sitemap-dates.js: dependency ${dep} of ${file} has no date`);
    }
  }
}

// Newest explicit date for one source file: front-matter publication date,
// front-matter date-modified, or the central config, whichever is latest.
function ownDate(relative) {
  const data = relative.endsWith(".qmd") ? readFrontMatter(path.join(root, relative)) : {};
  const dates = [data.date, data["date-modified"], modified[relative]]
    .filter((value) => value !== undefined && value !== null)
    .map((value) => sitemapDate(value, relative));
  if (!dates.length) {
    throw new Error(
      `${relative}: no sitemap date; add date-modified to its front matter ` +
      "or an entry in scripts/sitemap-dates.js",
    );
  }
  return dates.sort().at(-1);
}

function newestPostDate(posts) {
  if (!posts.length) throw new Error("sitemap: no articles");
  return posts.map((post) => ownDate(`posts/${post.filename}`)).sort().at(-1);
}

function getLastModified(relative) {
  if (!fs.existsSync(path.join(root, relative))) {
    throw new Error(`sitemap: rendered page has no source file ${relative}`);
  }
  const dates = [ownDate(relative)];
  for (const dep of dependencies[relative] || []) {
    dates.push(dep === "@posts" ? newestPostDate(loadPosts())
      : dep === "@recent-posts" ? newestPostDate(loadRecentPosts())
      : modified[dep]);
  }
  return dates.sort().at(-1);
}

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (entry.isFile() && entry.name.endsWith(".html")) files.push(full);
  }
  return files;
}

function canonicalUrl(relative) {
  if (relative === "index.html") return `${baseUrl}/`;
  if (relative === "posts/index.html") return `${baseUrl}/posts/`;

  return `${baseUrl}/${relative}`;
}

if (!fs.existsSync(site)) throw new Error("Missing _site directory");

const urls = walk(site)
  .map((file) => path.relative(site, file).replace(/\\/g, "/"))
  .filter((relative) => !relative.startsWith("site_libs/"))
  .filter((relative) => !/^(404|offline)\.html$/.test(relative))
  .filter((relative) => !/^(google|yandex)[^/]*\.html$/i.test(relative))
  .filter((relative) => {
    const html = fs.readFileSync(path.join(site, relative), "utf8");
    return !/<title>Redirect<\/title>/i.test(html);
  })
  .map((relative) => ({
    loc: canonicalUrl(relative),
    lastmod: getLastModified(relative.replace(/\.html$/, ".qmd")),
  }))
  .sort((a, b) => a.loc.localeCompare(b.loc));

const uniqueUrls = [...new Map(urls.map((url) => [url.loc, url])).values()];
const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...uniqueUrls.flatMap((url) => [
    "  <url>",
    `    <loc>${url.loc}</loc>`,
    `    <lastmod>${url.lastmod}</lastmod>`,
    "  </url>",
  ]),
  '</urlset>',
  "",
].join("\n");

fs.writeFileSync(path.join(site, "sitemap.xml"), xml);
console.log(`Generated sitemap.xml with ${uniqueUrls.length} canonical URLs.`);
