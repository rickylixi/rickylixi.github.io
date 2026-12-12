// Shared post front-matter reader for the static listings, feeds, citation
// metadata, and sitemap dates, so draft handling, required fields, and
// ordering cannot drift.
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const postsDir = path.join(__dirname, "..", "posts");
// RevealJS posts omit author because Quarto would show it on the title slide.
const defaultAuthor = "Xi Li";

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
    author: typeof data.author === "string" ? data.author : defaultAuthor,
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
    .map(readPost)
    .filter(Boolean)
    .sort((a, b) => b.date.localeCompare(a.date) || a.filename.localeCompare(b.filename));
}

// The homepage shows this many newest posts; the generator, sitemap date
// dependency, and validator all read the same selection.
const recentPostCount = 3;

function loadRecentPosts() {
  return loadPosts().slice(0, recentPostCount);
}

module.exports = { loadPosts, loadRecentPosts };
