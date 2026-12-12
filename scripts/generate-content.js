// Generate markdown partials from the _data YAML files so publications,
// teaching and books stay data-driven instead of being hard-coded in pages.
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");
const { loadPosts, loadRecentPosts } = require("./posts");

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

function mdLink(title, href) {
  let isInternal = false;
  try {
    const url = new URL(href, "https://rickylixi.github.io");
    isInternal = url.origin === "https://rickylixi.github.io";
  } catch (_) {}

  const isPdf = /\.pdf$/i.test(href.split(/[?#]/, 1)[0]);
  const shouldOpenNewTab = !isInternal || isPdf;
  const attrs = shouldOpenNewTab
    ? newTab
    : "";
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
<p class="publication-meta no-margin"><a href="${pub.link}" target="_blank" rel="noopener noreferrer">${pub.title}</a><br>
<i>${pub.journal}</i>, ${pub.year}${volume}${issue}${pages}.</p>

<div class="publication-disclosures">

<details class="publication-disclosure">
<summary>Abstract</summary>
<div class="publication-disclosure-content">

${pub.abstract}

</div>
</details>

<details class="publication-disclosure">
<summary>PDF Document</summary>
<div class="publication-disclosure-content">

[Download PDF](${pub.replication_link}){target="_blank" rel="noopener noreferrer"}

</div>
</details>

<details class="publication-disclosure">
<summary>BibTeX citation</summary>
<div class="publication-disclosure-content">

\`\`\`text
${pub.bibtex}
\`\`\`

</div>
</details>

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
  return `## ${course.title}\n\n${course.description}\n\n${linkList(course.resources)}\n`;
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
// Titles are h2 directly under the page h1; .post-title keeps the former
// h3 size so the outline fix does not change the listing's appearance.
const posts = loadPosts();

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

write(
  "posts.md",
  posts.map((post) => `## ${mdLink(post.title, "/posts/" + post.slug)} {.post-title}\n\n${post.date} — ${post.description}\n`).join("\n")
);

// The newest posts, linked directly from the homepage so crawlers that
// have indexed it need not pass through the blog listing first. Plain
// static HTML (crawlable without JavaScript), h3 under the homepage
// "Recent Posts" h2, reusing the listing's .post-title style.
write(
  "recent-posts.md",
  loadRecentPosts().map((post) =>
    `<h3 class="post-title"><a href="/posts/${escapeHtml(post.slug)}">${escapeHtml(post.title)}</a></h3>\n\n<p><time datetime="${post.date}">${post.date}</time> — ${escapeHtml(post.description)}</p>\n`
  ).join("\n")
);

console.log("内容生成完成。");
