// Local-only helper: pre-compile tikz-src/*.tex into assets/tikz/*.svg with
// real LaTeX. The SVGs are committed, so CI never needs TeX Live. Override the
// TeX bin directory with TEXLIVE_BIN if it is not in the default location.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const srcDir = path.join(root, "tikz-src");
const buildDir = path.join(srcDir, ".build");
const outDir = path.join(root, "assets", "tikz");
const bin = process.env.TEXLIVE_BIN || (process.platform === "win32" ? "D:/texlive/2026/bin/windows" : "");
const exe = (name) => path.join(bin, process.platform === "win32" ? `${name}.exe` : name);

fs.mkdirSync(buildDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const names = fs.readdirSync(srcDir).filter((f) => f.endsWith(".tex")).map((f) => f.slice(0, -4));
for (const name of names) {
  execFileSync(exe("latex"), ["-interaction=nonstopmode", "-halt-on-error", `-output-directory=${buildDir}`, path.join(srcDir, `${name}.tex`)], { cwd: root });
  const output = path.join(outDir, `${name}.svg`);
  execFileSync(exe("dvisvgm"), ["--no-fonts", "--exact", `--output=${output}`, path.join(buildDir, `${name}.dvi`)], { cwd: root });

  // dvisvgm uses black glyph paths on a transparent canvas; add an opaque
  // white backdrop so the diagrams stay readable in the site's dark theme.
  let svg = fs.readFileSync(output, "utf8");
  const [, x, y, w, h] = svg.match(/viewBox='([\d.-]+) ([\d.-]+) ([\d.]+) ([\d.]+)'/).map(Number);
  svg = svg.replace(/(<svg[^>]*>)/, `$1\n<rect x='${x}' y='${y}' width='${w}' height='${h}' fill='#fff'/>`);
  fs.writeFileSync(output, svg);
  console.log(`built ${name}.svg`);
}
