const fs = require("node:fs");
const yaml = require("js-yaml");

function readFrontMatter(file) {
  const text = fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  if (!match) throw new Error(`${file}: missing front matter`);
  return yaml.load(match[1]) || {};
}

function dateOnly(value, label) {
  const text = value instanceof Date && !Number.isNaN(value.getTime())
    ? value.toISOString().slice(0, 10)
    : String(value ?? "");
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/.exec(text);
  const date = match && new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  if (!date || date.toISOString().slice(0, 10) !== text.slice(0, 10)) {
    throw new Error(`${label}: invalid date ${JSON.stringify(value)}`);
  }
  return text.slice(0, 10);
}

module.exports = { readFrontMatter, dateOnly };
