// Copies the shared drawing and picture code from the Personal ClickUp Manager extension folder.
// Usage: node scripts/sync-shared.js <path to the extension folder>
const fs = require("fs"), path = require("path");
const ext = process.argv[2]; if (!ext) { console.error("Give the extension folder."); process.exit(1); }
fs.copyFileSync(path.join(ext, "ranky-art.js"), path.join(__dirname, "../src/ranky-art.js"));
const L = fs.readFileSync(path.join(ext, "pet.js"), "utf8").split(/\r?\n/);
const at = (re, from = 0) => { const i = L.findIndex((l, k) => k >= from && re.test(l)); if (i < 0) throw new Error("not found: " + re); return i; };
const block = (startRe, endRe) => { const a = at(startRe), b = at(endRe, a + 1); return L.slice(a, b).join("\n"); };
// picture helpers: eyes, logo spot, aura fill, small copies, tone (stops at the eye-filling loop, which is extension-only)
const part1 = block(/^  async function findEyes\(/, /^  \/\/ looks added before eyes were found/);
// sheet splitting: plain sheets, named sheets (pcm-looks note), grids from a prompt
const part2 = block(/^  async function sliceSheet\(/, /^  window\.PcmRankySheet = /);
const out = "// Copied from the Personal ClickUp Manager extension (pet.js) by scripts/sync-shared.js: do not edit here.\n(function () {\n  \"use strict\";\n" +
  part1 + "\n" + part2 + "\n  window.ScreenPetSheet = { sliceSheet, sheetList, cutPoses, gridMeta, smallOf, toneOf, findEyes };\n})();\n";
fs.writeFileSync(path.join(__dirname, "../src/sheet.js"), out);
console.log("ok", out.length);
