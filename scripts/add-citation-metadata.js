// Add Highwire Press citation metadata to published blog posts.
//
// Values come from scripts/posts.js, the same title/date/author/language
// source as the listing and feeds; QMD files do not repeat citation_* fields.
// These are blog posts, not journal articles, so no journal, DOI, volume, or
// PDF is invented. citation_public_url (rather than an abstract URL, since
// each page is the full text) and citation_language are the Highwire fields
// Zotero's embedded-metadata translator reads alongside the core fields.
const fs = require("fs");
const path = require("path");
const { loadPosts } = require("./posts");

const baseUrl = "https://rickylixi.github.io";

function citationMetadata(post) {
  // Google Scholar asks for full dates in YYYY/MM/DD form.
  const date = post.date.replaceAll("-", "/");
  return [
    ["citation_title", post.title],
    ["citation_author", post.author],
    ["citation_publication_date", date],
    ["citation_online_date", date],
    ["citation_public_url", `${baseUrl}/posts/${post.slug}`],
    ["citation_language", post.lang],
  ];
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function main() {
  const siteDir = path.join(__dirname, "..", "_site");
  const posts = loadPosts();
  for (const post of posts) {
    const file = path.join(siteDir, "posts", post.slug);
    let html = fs.readFileSync(file, "utf8");
    // Replace rather than accumulate if post-render is run again.
    html = html.replace(
      /[ \t]*<meta\b[^>]*\bname=["']citation_[^"']*["'][^>]*>\n?/gi,
      "",
    );
    if ((html.match(/<\/head>/gi) || []).length !== 1) {
      throw new Error(`${post.slug}: expected exactly one </head>`);
    }
    const tags = citationMetadata(post)
      .map(([name, value]) => `<meta name="${name}" content="${escapeHtml(value)}">`)
      .join("\n");
    fs.writeFileSync(file, html.replace(/<\/head>/i, `${tags}\n</head>`));
  }
  console.log(`Added citation metadata to ${posts.length} posts.`);
}

if (require.main === module) main();

module.exports = { citationMetadata };
