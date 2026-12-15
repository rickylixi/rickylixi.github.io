const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { baseUrl, opensNewTab } = require("../scripts/config");
const { dateOnly } = require("../scripts/metadata");
const { loadPosts, loadRecentPosts, parsePost } = require("../scripts/posts");
const { renderWorker } = require("../build");

test("dates preserve leap days and reject invalid calendar dates", () => {
  assert.equal(dateOnly("2024-02-29T23:59:00+08:00", "post"), "2024-02-29");
  for (const value of ["2025-02-29", "2026-13-01", "2026-01-01x", null]) {
    assert.throws(() => dateOnly(value, "post"), /post: invalid date/);
  }
});

test("drafts are excluded and the homepage lists the latest three published posts", () => {
  assert.equal(parsePost("draft.qmd", { draft: true }), null);
  const posts = loadPosts();
  assert.deepEqual(loadRecentPosts(), posts.slice(0, 3));
  assert.ok(posts.every((post, i) => !i || posts[i - 1].date >= post.date));
});

test("only external links and PDFs open in a new tab", () => {
  for (const [href, expected] of [
    ["/posts/", false], [baseUrl + "/index.html#top", false],
    ["/notes.PDF?download=1", true], [baseUrl + ".example.org/", true],
    ["mailto:author@example.org", true],
  ]) assert.equal(opensNewTab(new URL(href, baseUrl)), expected);
});

test("worker version is reproducible and covers CSS, scripts and fallback pages", () => {
  const read = file => fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  const initial = renderWorker("css");
  assert.equal(renderWorker("css"), initial);
  assert.notEqual(renderWorker("changed"), initial);
  for (const file of [...fs.globSync("assets/js/*.js"), "offline.html", "404.html"]) {
    const changed = renderWorker("css", name => read(name) + (name === file ? "!" : ""));
    assert.notEqual(changed, initial, file);
  }
});

test("daily counter honors legacy keys and records only successful increments", async () => {
  const values = new Map();
  const context = vm.createContext({
    document: { hidden: true },
    window: {},
    localStorage: {
      getItem: key => values.get(key),
      setItem: (key, value) => values.set(key, value),
    },
  });
  vm.runInContext(fs.readFileSync("assets/js/visitor-counter.js", "utf8"), context);
  const key = "visitor-counter:post";
  const today = new Date().toISOString().slice(0, 10);
  const client = { request: async () => Response.json(42) };
  values.set(key + ":" + today, "1");
  assert.equal(await context.incrementPageView(client, "post"), null);
  values.clear();
  values.set(key, "2000-01-01");
  const failed = { request: async () => new Response(null, { status: 503 }) };
  await assert.rejects(context.incrementPageView(failed, "post"), /503/);
  assert.equal(values.get(key), "2000-01-01");
  assert.equal(await context.incrementPageView(client, "post"), 42);
  assert.equal(await context.incrementPageView(client, "post"), null);
  assert.deepEqual([...values], [[key, today]]);
});
