// Explicit content dates for sitemap <lastmod>, so the result is identical
// under a shallow CI checkout and a full clone. Nothing here is derived from
// HEAD, file mtimes, or the build date.
//
// Maintenance: when a page's or data file's *content* changes, bump its date
// below (articles may instead set `date-modified:` in front matter; the
// newest of front-matter date, date-modified, and the entry here wins).
// A rendered page with no date from any of those sources fails the build
// instead of silently inheriting the checkout date. New articles need no
// entry here until they are revised after publication.
//
// Seeded 2026-12-12 from the last commit touching each file at baseline
// b853f44 (UTC commit dates, checked against the GitHub history), except
// the relational-cosmology deck, whose 2026-12-12 commit only added feeds
// and alias plumbing, so it keeps its 2026-12-08 content date. Metadata,
// styling, and other mechanical edits are deliberately not re-dated.
module.exports = {
  modified: {
    "index.qmd": "2026-12-12", // Recent Posts section added
    "guestbook.qmd": "2026-12-07",
    "personal.qmd": "2026-12-07",
    "research.qmd": "2026-12-07",
    "teaching.qmd": "2026-12-07",
    "posts/index.qmd": "2026-12-07",
    // Article revisions after the front-matter publication date.
    "posts/2025-10-03-markdown.qmd": "2026-12-07",
    "posts/2025-10-04-latex.qmd": "2026-12-09",
    "posts/2025-10-08-leibniz-quotes.qmd": "2026-12-07",
    "posts/2025-10-27-music.qmd": "2026-12-07",
    "posts/2026-12-08-relational-cosmology.qmd": "2026-12-08",
    "posts/2026-12-08-strong-rsi.qmd": "2026-12-09",
    // Data files behind the generated fragments (_generated/*.md).
    "_data/books.yml": "2026-11-27",
    "_data/publications.yml": "2026-09-03",
    "_data/teaching.yml": "2026-12-08",
  },
  // A page's lastmod is the newest of its own date and these dependencies.
  // "@posts" means every non-draft article, for the blog listing;
  // "@recent-posts" only the newest few the homepage actually shows, so
  // revising an older article does not re-date the homepage.
  dependencies: {
    "index.qmd": ["@recent-posts"],
    "personal.qmd": ["_data/books.yml"],
    "research.qmd": ["_data/publications.yml"],
    "teaching.qmd": ["_data/teaching.yml"],
    "posts/index.qmd": ["@posts"],
  },
};
