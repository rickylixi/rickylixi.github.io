const fs = require("node:fs");
const path = require("node:path");
const yaml = require("js-yaml");

const config = yaml.load(fs.readFileSync(path.join(__dirname, "../_quarto.yml"), "utf8"));
const baseUrl = new URL(config.website["site-url"]).origin;

function opensNewTab(url) {
  return url.origin !== baseUrl || /\.pdf$/i.test(url.pathname);
}

module.exports = {
  baseUrl,
  siteTitle: config.website.title,
  authorName: config["site-author"],
  opensNewTab,
};
