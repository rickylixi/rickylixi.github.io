// Shared post front-matter reader for the static listing and the feeds, so
// draft handling, required fields, and ordering cannot drift apart.
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const postsDir = path.join(__dirname, "..", "posts");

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
    throw new Error(`${filename}: title and description are required`);
  }
  return {
    filename,
    slug: filename.replace(/\.qmd$/, ".html"),
    title: String(data.title),
    description: String(data.description),
    author: typeof data.author === "string" ? data.author : "Xi Li",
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

module.exports = { loadPosts };
