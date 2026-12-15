// Shared post front-matter reader for the static listings, feeds, citation
// metadata, and sitemap dates, so draft handling, required fields, and
// ordering cannot drift.
const fs = require("fs");
const path = require("path");
const { readFrontMatter, dateOnly } = require("./metadata");
const { authorName } = require("./config");

const postsDir = path.join(__dirname, "..", "posts");

function parsePost(filename, data) {
  const citationFields = Object.keys(data).filter((key) => key.startsWith("citation_"));
  if (citationFields.length) {
    throw new Error(
      `${filename}: remove generated citation metadata fields: ${citationFields.join(", ")}`,
    );
  }
  if (data.draft === true) return null;
  if (!data.title || !data.description || !data.lang) {
    throw new Error(`${filename}: title, description, and lang are required`);
  }
  return {
    filename,
    slug: filename.replace(/\.qmd$/, ".html"),
    title: String(data.title),
    description: String(data.description),
    author: typeof data.author === "string" ? data.author : authorName,
    lang: String(data.lang),
    categories: Array.isArray(data.categories)
      ? data.categories.map(String)
      : data.categories ? [String(data.categories)] : [],
    date: dateOnly(data.date, filename),
  };
}

function loadPosts() {
  return fs.readdirSync(postsDir)
    .filter((name) => /^\d{4}-\d{2}-\d{2}-.*\.qmd$/.test(name))
    .map((name) => parsePost(name, readFrontMatter(path.join(postsDir, name))))
    .filter(Boolean)
    .sort((a, b) => b.date.localeCompare(a.date) || a.filename.localeCompare(b.filename));
}

// The homepage shows this many newest posts; the generator, sitemap date
// dependency, and validator all read the same selection.
const recentPostCount = 3;

function loadRecentPosts() {
  return loadPosts().slice(0, recentPostCount);
}

module.exports = { loadPosts, loadRecentPosts, parsePost };
