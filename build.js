const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { transform } = require("lightningcss");
const { PurgeCSS } = require("purgecss");

const ROOT = __dirname;
const INPUT_CSS = path.join(ROOT, "stylesheets", "styles.css");
const OUTPUT_MIN_PATH = path.join(ROOT, "stylesheets", "styles.min.css");

// Match the authored pages and their inputs, never build output or tooling.
const contentFiles = fs.globSync([
  "*.qmd", "posts/*.qmd", "*.html", "includes/*.html", "_generated/*.md", "assets/js/*.js",
], { cwd: ROOT }).sort();

// Selectors whose removal would visibly break the site. PurgeCSS output is
// verified against this list so a broken content scan fails the build loudly
// instead of silently shipping a skeletal stylesheet.
const ESSENTIAL_SELECTORS = [
  ".wrapper",
  "#main-content",
  ".social-row",
  ".skip-link",
  ".publication-disclosure",
  ".gb-form",
  ".site-title",
  ".breadcrumb",
  ".publication-entry",
  ".responsive-img",
  ".math",
  "@font-face",
];
// NOTE: every entry above must exist in stylesheets/styles.css — this check
// catches a broken content scan, not a missing rule. Do NOT add classes that
// appear only in markup (e.g. .md-demo-result), or the build fails every time.

// Browser targets for the CSS minifier. lightningcss defaults to "latest
// everything" and emits modern range syntax (@media (width<=700px)), which
// Safari < 16.4 (i.e. iOS 16.3 and older) does not understand — every
// responsive rule is silently dropped there. Pinning conservative targets
// keeps the classic max-width syntax. Verified cost: ~120 bytes.
// Encoding is (major << 16) | (minor << 8) | patch.
const CSS_TARGETS = {
  safari: (15 << 16) | (6 << 8), // Safari 15.6
  chrome: (109 << 16),
  firefox: (110 << 16),
  edge: (109 << 16),
};

async function purgeUnusedCSS(css) {
  console.log("  → 正在清理未使用的 CSS ...");

  const [{ css: purged }] = await new PurgeCSS().purge({
    content: contentFiles.map(file => path.join(ROOT, file)),
    css: [{ raw: css }],
    defaultExtractor: text => text.match(/[A-Za-z0-9_:/-]+/g) || [],
    fontFace: false, // Inter is used via a CSS variable.
    safelist: {
      standard: [
        // Markdown / Quarto elements generated after pre-render
        "h1", "h2", "h3", "h4", "h5", "h6",
        "p", "a", "ul", "ol", "li", "blockquote",
        "table", "thead", "tbody", "tr", "th", "td",
        "pre", "code", "hr", "em", "strong",
        // Theme & UI states
        /^data-theme/,
        /^theme-/,
        /^active$/,
        /^show$/,
        /^loading$/,
        /^aria-/,
        // Visitor counter elements are updated at runtime.
        /^visitor-/,
        // MathJax writes these into the DOM at runtime, so they never appear
        // in the content scan — PurgeCSS would drop the display-math overflow
        // rule and let wide equations break the mobile layout again.
        "math", /^mjx-/,
      ],
      deep: [],
      greedy: [
        /:hover/,
        /:focus/,
        /:active/,
        /\[data-/,
      ],
    },
  });

  const missing = ESSENTIAL_SELECTORS.filter(sel => !purged.includes(sel));
  if (missing.length) {
    throw new Error(
      `PurgeCSS removed essential selectors: ${missing.join(", ")} — aborting build.`
    );
  }
  console.log(`  ✓ PurgeCSS 完成: 移除了未使用的样式（关键选择器校验通过）`);
  return purged;
}

async function buildStyles() {
  console.log("→ 正在编译 CSS ...");
  const source = fs.readFileSync(INPUT_CSS, "utf8");

  // Apply PurgeCSS to remove unused styles
  const purgedCSS = await purgeUnusedCSS(source);

  const { code } = transform({
    filename: INPUT_CSS,
    code: Buffer.from(purgedCSS),
    minify: true,
    sourceMap: false,
    targets: CSS_TARGETS,
  });

  fs.writeFileSync(OUTPUT_MIN_PATH, code);
  return code;
}

function readText(file) {
  return fs.readFileSync(path.join(ROOT, file), "utf8").replaceAll("\r\n", "\n");
}

function renderWorker(styles, read = readText) {
  const template = read("sw.template.txt");
  // The cache key covers every script and the offline shell. Normalizing
  // checkout line endings keeps the generated worker identical on Windows and CI.
  const hash = crypto.createHash("sha256").update(styles).update(template);
  const scripts = contentFiles.filter(file => file.endsWith(".js"));
  for (const file of [...scripts, "offline.html", "404.html"]) {
    hash.update(path.basename(file)).update(read(file));
  }
  return template.replace("__CACHE_VERSION__", hash.digest("hex").slice(0, 10));
}

async function build() {
  const output = renderWorker(await buildStyles());
  fs.writeFileSync(path.join(ROOT, "sw.js"), output);
  console.log("✓ styles.min.css 和 sw.js 构建完成");
}

module.exports = { renderWorker };

if (require.main === module) build().catch(error => {
  console.error("构建失败:", error);
  process.exit(1);
});
