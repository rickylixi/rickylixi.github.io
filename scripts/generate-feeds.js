// Generate Atom and RSS feeds from post front matter.
//
// The blog listing is deliberately static (see generate-content.js), so this
// avoids enabling Quarto listings merely to obtain a feed. Feed entries use
// the canonical /posts/ URLs, never the legacy /blog/ aliases.
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const root = path.resolve(__dirname, "..");
const postsDir = path.join(root, "posts");
const siteDir = path.join(root, "_site");
const baseUrl = "https://rickylixi.github.io";
const siteTitle = "李熙 | Xi Li";
const blogTitle = "Xi's Blog";
const blogDescription =
  "Academic insights, research notes, and philosophical reflections on mathematics, logic, artificial intelligence, and computational theory";
const authorName = "Xi Li";

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function dateOnly(value, filename) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value ?? ""));
  if (!match) throw new Error(`${filename}: missing or invalid date`);
  return match[1];
}

function readPost(filename) {
  const text = fs
    .readFileSync(path.join(postsDir, filename), "utf8")
    .replace(/\r\n/g, "\n");
  const frontMatter = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  if (!frontMatter) throw new Error(`${filename}: missing front matter`);

  const data = yaml.load(frontMatter[1]) || {};
  if (data.draft === true) return null;
  if (!data.title || !data.description) {
    throw new Error(`${filename}: title and description are required for feeds`);
  }

  const date = dateOnly(data.date, filename);
  const categories = Array.isArray(data.categories)
    ? data.categories.map(String)
    : data.categories
      ? [String(data.categories)]
      : [];

  return {
    filename,
    title: String(data.title),
    description: String(data.description),
    author: String(data.author || authorName),
    language: String(data.lang || ""),
    categories,
    date,
    // Front matter has a date but no time. Use the start of that date in
    // the author's time zone consistently in both feed formats.
    timestamp: `${date}T00:00:00+08:00`,
    url: `${baseUrl}/posts/${filename.replace(/\.qmd$/, ".html")}`,
  };
}

const posts = fs
  .readdirSync(postsDir)
  .filter((name) => /^\d{4}-\d{2}-\d{2}-.*\.qmd$/.test(name))
  .map(readPost)
  .filter(Boolean)
  .sort(
    (a, b) =>
      b.date.localeCompare(a.date) || a.filename.localeCompare(b.filename),
  );

if (posts.length === 0) throw new Error("No published posts found for feeds");
if (!fs.existsSync(siteDir)) throw new Error("Missing _site directory");

const updated = posts[0].timestamp;

const atomEntries = posts.flatMap((post) => [
  "  <entry>",
  `    <title>${escapeXml(post.title)}</title>`,
  `    <id>${escapeXml(post.url)}</id>`,
  `    <link rel="alternate" type="text/html" href="${escapeXml(post.url)}" />`,
  `    <published>${post.timestamp}</published>`,
  `    <updated>${post.timestamp}</updated>`,
  "    <author>",
  `      <name>${escapeXml(post.author)}</name>`,
  "    </author>",
  ...post.categories.map(
    (category) => `    <category term="${escapeXml(category)}" />`,
  ),
  `    <summary>${escapeXml(post.description)}</summary>`,
  "  </entry>",
]);

const atom = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<feed xmlns="http://www.w3.org/2005/Atom">',
  `  <title>${escapeXml(`${blogTitle} — ${siteTitle}`)}</title>`,
  `  <subtitle>${escapeXml(blogDescription)}</subtitle>`,
  `  <id>${baseUrl}/posts/</id>`,
  `  <link rel="alternate" type="text/html" href="${baseUrl}/posts/" />`,
  `  <link rel="self" type="application/atom+xml" href="${baseUrl}/feed.xml" />`,
  `  <updated>${updated}</updated>`,
  "  <author>",
  `    <name>${authorName}</name>`,
  `    <uri>${baseUrl}/</uri>`,
  "  </author>",
  ...atomEntries,
  "</feed>",
  "",
].join("\n");

const rssItems = posts.flatMap((post) => [
  "    <item>",
  `      <title>${escapeXml(post.title)}</title>`,
  `      <link>${escapeXml(post.url)}</link>`,
  `      <guid isPermaLink="true">${escapeXml(post.url)}</guid>`,
  `      <pubDate>${new Date(post.timestamp).toUTCString()}</pubDate>`,
  `      <description>${escapeXml(post.description)}</description>`,
  ...post.categories.map(
    (category) => `      <category>${escapeXml(category)}</category>`,
  ),
  "    </item>",
]);

const rss = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
  "  <channel>",
  `    <title>${escapeXml(`${blogTitle} — ${siteTitle}`)}</title>`,
  `    <link>${baseUrl}/posts/</link>`,
  `    <description>${escapeXml(blogDescription)}</description>`,
  `    <atom:link href="${baseUrl}/rss.xml" rel="self" type="application/rss+xml" />`,
  `    <lastBuildDate>${new Date(updated).toUTCString()}</lastBuildDate>`,
  ...rssItems,
  "  </channel>",
  "</rss>",
  "",
].join("\n");

fs.writeFileSync(path.join(siteDir, "feed.xml"), atom);
fs.writeFileSync(path.join(siteDir, "rss.xml"), rss);
console.log(`Generated feed.xml and rss.xml with ${posts.length} posts.`);
