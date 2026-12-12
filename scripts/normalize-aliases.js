// Strengthen Quarto's JavaScript-only alias pages for search engines.
//
// GitHub Pages cannot issue site-defined 301 responses. Quarto therefore
// writes a small script that calls location.replace(). This post-render step
// keeps that behaviour, but points it at the canonical URL (for example
// /posts/, not /posts/index.html) and adds an explicit canonical link, an
// immediate meta refresh for ordinary aliases, and a crawlable fallback link.
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const siteDir = path.join(root, "_site");
const baseUrl = "https://rickylixi.github.io";

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function canonicalUrl(target, aliasPath) {
  const url = new URL(target, `${baseUrl}/${aliasPath}`);
  if (url.pathname === "/index.html") url.pathname = "/";
  else if (url.pathname.endsWith("/index.html")) {
    url.pathname = url.pathname.slice(0, -"index.html".length);
  }
  return url;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.isFile() && entry.name.endsWith(".html") ? [full] : [];
  });
}

let normalized = 0;

for (const file of walk(siteDir)) {
  let html = fs.readFileSync(file, "utf8");
  if (!/<title>Redirect<\/title>/i.test(html)) continue;

  const aliasPath = path.relative(siteDir, file).replace(/\\/g, "/");
  const match = /var redirects = (\{.*?\});/.exec(html);
  if (!match) throw new Error(`${aliasPath}: redirect target not found`);

  let redirects;
  try {
    redirects = JSON.parse(match[1]);
  } catch {
    throw new Error(`${aliasPath}: redirect target is not valid JSON`);
  }
  if (!redirects[""]) throw new Error(`${aliasPath}: missing default redirect`);

  const canonicalRedirects = {};
  for (const [hash, target] of Object.entries(redirects)) {
    const url = canonicalUrl(target, aliasPath);
    canonicalRedirects[hash] = `${url.pathname}${url.search}${url.hash}`;
  }

  const destination = canonicalUrl(redirects[""], aliasPath);
  destination.hash = "";
  const destinationUrl = destination.toString();
  const ordinaryAlias = Object.keys(redirects).length === 1;

  html = html.replace(
    match[0],
    `var redirects = ${JSON.stringify(canonicalRedirects)};`,
  );
  html = html.replace(
    /<title>Redirect<\/title>/i,
    [
      "<title>Redirect</title>",
      '  <meta charset="utf-8">',
      `  <link rel="canonical" href="${escapeHtml(destinationUrl)}">`,
      ...(ordinaryAlias
        ? [
            `  <meta http-equiv="refresh" content="0; url=${escapeHtml(destinationUrl)}">`,
          ]
        : []),
    ].join("\n"),
  );
  html = html.replace(
    /<body>\s*<\/body>/i,
    `<body>\n  <p><a href="${escapeHtml(destinationUrl)}">Continue to the canonical page</a></p>\n</body>`,
  );

  fs.writeFileSync(file, html);
  normalized += 1;
}

console.log(`Normalized ${normalized} alias redirect pages.`);
