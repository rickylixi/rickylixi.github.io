// One-time migration of Jekyll _posts/*.md into Quarto posts/*.qmd.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "_posts");
const OUT = path.join(ROOT, "posts");

function field(frontMatter, key) {
  const match = new RegExp("^" + key + ":\\s*(.*)$", "m").exec(frontMatter);
  return match ? match[1].trim() : "";
}

function unquote(value) {
  if (value.length >= 2 && /^["']/.test(value) && /["']$/.test(value)) {
    return value.slice(1, -1);
  }
  return value;
}

function replacePictureIncludes(body) {
  return body.replace(/\{%\s*include optimized-picture\.html([^%]*?)%\}/g, (_, rawAttrs) => {
    const attrs = {};
    rawAttrs.replace(/(\w+)=["']([^"']*)["']/g, (__, key, value) => {
      attrs[key] = value;
    });
    const name = attrs.src.split("/").pop().split(".")[0];
    const webp =
      attrs.webp === "false"
        ? ""
        : `  <source type="image/webp" srcset="/image/optimized/${name}.webp">\n`;
    return (
      `<picture>\n` +
      `  <source type="image/avif" srcset="/image/optimized/${name}.avif">\n` +
      webp +
      `  <img src="${attrs.src}" alt="${attrs.alt}" class="responsive-img" loading="lazy" width="${attrs.width}" height="${attrs.height}">\n` +
      `</picture>`
    );
  });
}

if (!fs.existsSync(SRC)) {
  console.log("  ! _posts 不存在（迁移已完成），跳过。");
  process.exit(0);
}

fs.mkdirSync(OUT, { recursive: true });

for (const file of fs.readdirSync(SRC).filter((name) => name.endsWith(".md"))) {
  const text = fs.readFileSync(path.join(SRC, file), "utf8").replace(/\r\n/g, "\n");
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!parts) {
    console.log("  ! 跳过（无 front matter）:", file);
    continue;
  }

  const frontMatter = parts[1];
  const title = unquote(field(frontMatter, "title"));
  const date = field(frontMatter, "date").slice(0, 10);
  const description = unquote(field(frontMatter, "description"));
  const tags = field(frontMatter, "tags");
  const lang = unquote(field(frontMatter, "lang"));
  const [year, month, day] = date.split("-");
  const slug = file.replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/\.md$/, "");

  let out =
    "---\n" +
    `title: ${JSON.stringify(title)}\n` +
    `date: ${date}\n` +
    `description: ${JSON.stringify(description)}\n` +
    `categories: ${tags}\n` +
    "aliases:\n" +
    `  - /blog/${year}/${month}/${day}/${slug}.html\n`;
  if (lang) out += `lang: ${lang}\n`;
  out += "---\n\n" + `<h1 class="post-title">${title}</h1>\n\n` + replacePictureIncludes(parts[2]);

  const target = `${date}-${slug}.qmd`;
  fs.writeFileSync(path.join(OUT, target), out);
  console.log("  ✓", target);
}

console.log("博客迁移完成。");
