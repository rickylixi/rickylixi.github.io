const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const site = path.join(root, "_site");
const baseUrl = "https://rickylixi.github.io";

function sourceFor(htmlFile) {
  const relative = path.relative(site, htmlFile).replace(/\\/g, "/");

  if (relative === "index.html") return path.join(root, "index.qmd");
  if (relative.startsWith("posts/")) {
    return path.join(root, relative.replace(/\.html$/, ".qmd"));
  }
  return path.join(root, relative.replace(/\.html$/, ".qmd"));
}

function getLastModified(sourceFile) {
  if (sourceFile.endsWith(".qmd") && fs.existsSync(sourceFile)) {
    const text = fs.readFileSync(sourceFile, "utf8");
    const frontMatter = /^---\n([\s\S]*?)\n---/.exec(text);
    const dateMatch = frontMatter?.[1].match(/^date:\s*(\d{4}-\d{2}-\d{2})/m);
    if (dateMatch) return dateMatch[1];

    try {
      const gitDate = execFileSync(
        "git",
        ["log", "-1", "--format=%cI", "--", path.relative(root, sourceFile)],
        { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      ).trim();
      if (gitDate) return gitDate.slice(0, 10);
    } catch {}
  }

  try {
    return fs.statSync(sourceFile).mtime.toISOString().slice(0, 10);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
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
    lastmod: getLastModified(sourceFor(path.join(site, relative))),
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
