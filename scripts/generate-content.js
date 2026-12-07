// Generate markdown partials from the _data YAML files so publications,
// teaching and books stay data-driven instead of being hard-coded in pages.
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const ROOT = path.join(__dirname, "..");
const DATA_DIR = path.join(ROOT, "_data");
const OUT_DIR = path.join(ROOT, "_generated");

function load(name) {
  return yaml.load(fs.readFileSync(path.join(DATA_DIR, name), "utf8"));
}

function write(name, content) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, name), content.trim() + "\n");
  console.log("  ✓ _generated/" + name);
}

const newTab = '{target="_blank" rel="noopener noreferrer"}';

function mdLink(title, href, className) {
  let isInternal = false;
  try {
    const url = new URL(href, "https://rickylixi.github.io");
    isInternal = url.origin === "https://rickylixi.github.io";
  } catch (_) {}

  const isPdf = /\.pdf$/i.test(href.split(/[?#]/, 1)[0]);
  const shouldOpenNewTab = !isInternal || isPdf;
  const attrs = shouldOpenNewTab
    ? (className ? `{.${className} target="_blank" rel="noopener noreferrer"}` : newTab)
    : (className ? `{.${className}}` : "");
  return `[${title}](${href})${attrs}`;
}

function linkList(items) {
  return (items || [])
    .map((item) => `- ${mdLink(item.title, item.link)}`)
    .join("\n");
}

// --- publications -------------------------------------------------------
const publications = load("publications.yml");
const pubMarkdown = publications
  .map((pub) => {
    // Not every journal uses volume numbers, so build the citation tail from
    // whichever fields the entry actually provides.
    const volume = pub.volume ? `, ${pub.volume}` : "";
    const issue = pub.issue ? ` (${pub.issue})` : "";
    const pages = pub.pages ? `: ${pub.pages}` : "";
    return `<article class="publication-entry">
<p class="publication-meta no-margin"><a class="publication-link" href="${pub.link}" target="_blank" rel="noopener noreferrer">${pub.title}</a><br>
<i>${pub.journal}</i>, ${pub.year}${volume}${issue}${pages}.</p>

<div class="button-container publication-entry-button-container">

<button class="accordion" type="button">Abstract</button>

<div class="panel">

${pub.abstract}

</div>

<button class="accordion" type="button">PDF Document</button>

<div class="panel">

[Download PDF](${pub.replication_link}){target="_blank" rel="noopener noreferrer"}

</div>

<button class="accordion" type="button">BibTeX citation</button>

<div class="panel">

\`\`\`text
${pub.bibtex}
\`\`\`

</div>

</div>

</article>`;
  })
  .join("\n\n");
write("publications.md", pubMarkdown);

// --- teaching -----------------------------------------------------------
const teaching = load("teaching.yml");
const courseKeys = Object.keys(teaching).filter(
  (key) => key !== "causality_reading_group" && key !== "prospective_students"
);
const courseSections = courseKeys.map((key) => {
  const course = teaching[key];
  const advanced = course.advanced_material
    ? `\n${mdLink(course.advanced_material.text, course.advanced_material.link, "advanced-material")}\n`
    : "";
  return `## ${course.title}\n\n${course.description}\n${advanced}\n${linkList(course.resources)}\n`;
});

const group = teaching.causality_reading_group;
const groupSection = group
  ? `
## 因果读书会 / Causality Reading Group

${(group.info || []).map((line) => `- ${line}`).join("\n")}

### 主题 / Topics

${linkList(group.topics)}

### 相关网站 / Websites

${linkList(group.websites)}

### 参考书 / Books

${group.books.intro}

${group.books.list.map((item) => `- ${item}`).join("\n")}
`
  : "";

const prospective = teaching.prospective_students;
const prospectiveSection = prospective
  ? `
## ${prospective.title}

${prospective.content}
`
  : "";

// The LaTeX tutorial block lived directly in the old teaching.html, not in
// the YAML data, so it has to be carried over explicitly.
const teachingIntro = `
## Teaching Experience

- [哲学论文写作指南](/teaching/template.pdf){target="_blank" rel="noopener noreferrer"}
- [LaTeX](https://www.logicmatters.net/latex-for-logicians/){target="_blank" rel="noopener noreferrer"}
- [An Article Template](/teaching/latex-article.tex)
- [A Beamer Template](/teaching/latex-beamer.tex)

---
`;

write("teaching.md", [teachingIntro, ...courseSections, groupSection, prospectiveSection].join("\n"));

// --- books --------------------------------------------------------------
const books = load("books.yml");
const bookSection = (title, list) =>
  `## ${title}\n\n` +
  list
    .map((book) => {
      const extra = book.extra_book
        ? ` (also: ${mdLink(book.extra_book.title, book.extra_book.link)})`
        : "";
      return `- ${mdLink(book.title, book.link)} — ${book.author}${extra}`;
    })
    .join("\n");

write(
  "books.md",
  [
    bookSection("Fiction", books.fiction),
    bookSection("Science", books.science),
    bookSection("Popular", books.popular),
  ].join("\n\n")
);

// --- blog listing -------------------------------------------------------
// A static list avoids Quarto's two listing scripts on /posts/.
const postsDir = path.join(ROOT, "posts");
const posts = fs
  .readdirSync(postsDir)
  .filter((name) => /^\d{4}-\d{2}-\d{2}-.*\.qmd$/.test(name))
  .map((name) => {
    const text = fs.readFileSync(path.join(postsDir, name), "utf8").replace(/\r\n/g, "\n");
    const frontMatter = /^---\n([\s\S]*?)\n---/.exec(text);
    if (!frontMatter) return null;
    const get = (key) => {
      const match = new RegExp("^" + key + ":\\s*(.*)$", "m").exec(frontMatter[1]);
      if (!match) return "";
      return match[1].trim().replace(/^["']|["']$/g, "");
    };
    return { date: get("date"), title: get("title"), description: get("description"), slug: name.replace(/\.qmd$/, ".html") };
  })
  .filter(Boolean)
  .sort((a, b) => b.date.localeCompare(a.date));

write(
  "posts.md",
  posts.map((post) => `### ${mdLink(post.title, "/posts/" + post.slug)}\n\n${post.date} — ${post.description}\n`).join("\n")
);

console.log("内容生成完成。");
