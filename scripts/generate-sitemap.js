const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");
const { modified, dependencies } = require("./sitemap-dates");
const { loadRecentPosts } = require("./posts");

const root = path.resolve(__dirname, "..");
const site = path.join(root, "_site");
const baseUrl = "https://rickylixi.github.io";

// <lastmod> comes only from front matter and scripts/sitemap-dates.js:
// never from git (a shallow checkout would date every page at HEAD), file
// mtimes (checkout time), or the build date. A page with no explicit date
// fails the build so the omission is fixed rather than papered over.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" })
  .format(new Date());

function dateOnly(value, label) {
  const text = value instanceof Date && !Number.isNaN(value.getTime())
    ? value.toISOString().slice(0, 10)
    : String(value ?? "");
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/.exec(text);
  const date = match && new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  if (!date || date.toISOString().slice(0, 10) !== text.slice(0, 10)) {
    throw new Error(`${label}: illegal sitemap date ${JSON.stringify(value)}`);
  }
  if (text.slice(0, 10) > today) {
    throw new Error(`${label}: sitemap date ${text.slice(0, 10)} is in the future`);
  }
  return text.slice(0, 10);
}

for (const [file, date] of Object.entries(modified)) {
  if (!fs.existsSync(path.join(root, file))) {
    throw new Error(`sitemap-dates.js: no such file ${file}`);
  }
  modified[file] = dateOnly(date, `sitemap-dates.js ${file}`);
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

function frontMatter(relative) {
  const text = fs.readFileSync(path.join(root, relative), "utf8").replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  return (match && yaml.load(match[1])) || {};
}

// Newest explicit date for one source file: front-matter publication date,
// front-matter date-modified, or the central config, whichever is latest.
function ownDate(relative) {
  const data = relative.endsWith(".qmd") ? frontMatter(relative) : {};
  const dates = [data.date, data["date-modified"], modified[relative]]
    .filter((value) => value !== undefined && value !== null)
    .map((value) => dateOnly(value, relative));
  if (!dates.length) {
    throw new Error(
      `${relative}: no sitemap date; add date-modified to its front matter ` +
      "or an entry in scripts/sitemap-dates.js",
    );
  }
  return dates.sort().at(-1);
}

function newestPostDate() {
  const posts = fs.readdirSync(path.join(root, "posts"))
    .filter((name) => name.endsWith(".qmd") && name !== "index.qmd")
    .map((name) => `posts/${name}`)
    .filter((relative) => frontMatter(relative).draft !== true);
  if (!posts.length) throw new Error("sitemap: @posts dependency but no articles");
  return posts.map(ownDate).sort().at(-1);
}

function newestRecentPostDate() {
  const recent = loadRecentPosts();
  if (!recent.length) throw new Error("sitemap: @recent-posts dependency but no articles");
  return recent.map((post) => ownDate(`posts/${post.filename}`)).sort().at(-1);
}

function getLastModified(relative) {
  if (!fs.existsSync(path.join(root, relative))) {
    throw new Error(`sitemap: rendered page has no source file ${relative}`);
  }
  const dates = [ownDate(relative)];
  for (const dep of dependencies[relative] || []) {
    dates.push(dep === "@posts" ? newestPostDate()
      : dep === "@recent-posts" ? newestRecentPostDate()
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
