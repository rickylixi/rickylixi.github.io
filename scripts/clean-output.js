// Remove authoring-only directories and stray build artefacts from the
// rendered site.
const fs = require("fs");
const path = require("path");

const SITE = path.join(__dirname, "..", "_site");
// Quarto still writes search.json even with `website.search: false`; the site
// has no search UI, so the index is dead weight.
const REMOVE = [
  "_generated",
  "includes",
  "supabase",
  "scripts",
  ".quarto",
  "search.json",
];

for (const name of REMOVE) {
  const target = path.join(SITE, name);
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
    console.log("  ✓ 清理 _site/" + name);
  }
}
