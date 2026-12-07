// Remove authoring-only directories from the rendered site.
const fs = require("fs");
const path = require("path");

const SITE = path.join(__dirname, "..", "_site");
const REMOVE = ["_generated", "includes", "supabase", "scripts", ".quarto"];

for (const name of REMOVE) {
  const target = path.join(SITE, name);
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
    console.log("  ✓ 清理 _site/" + name);
  }
}
