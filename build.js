#!/usr/bin/env node
/**
 * MURAVEN - Build script
 *
 * 1. Skleja src/index.template.html + src/partials/** w gotowy index.html.
 * 2. Łączy moduły CSS (css/*.css w kolejności z src/index.template.html)
 *    w jeden produkcyjny plik css/app.css z automatycznym hashem (?v=...),
 *    aby wyeliminować częściowe błędy ładowania i blokowanie nazw plików
 *    (np. mobile-bar.css / cookie-banner.css) przez filtry przeglądarek.
 * 3. Dodaje automatyczny hash treści (?v=...) do lokalnych skryptów js/*.js.
 *
 * Użycie:  node build.js
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'src', 'index.template.html');
const OUT = path.join(__dirname, 'index.html');
const CSS_BUNDLE_REL = 'css/app.css';
const CSS_BUNDLE_OUT = path.join(__dirname, CSS_BUNDLE_REL);

const INCLUDE_RE = /^([ \t]*)<!--\s*@include\s+(\S+)\s*-->[ \t]*$/;
const CSS_LINK_RE = /^([ \t]*)<link\s+rel="stylesheet"\s+href="(css\/[^"?]+)(?:\?[^"]*)?"\s*\/?>[ \t]*$/i;
const JS_SCRIPT_RE = /^([ \t]*)<script\s+src="(js\/[^"?]+)(?:\?[^"]*)?"([^>]*)><\/script>[ \t]*$/i;

const BANNER =
  '<!-- PLIK GENEROWANY AUTOMATYCZNIE – nie edytuj ręcznie!\n' +
  '     Edytuj pliki w folderze src/ oraz css/, a następnie uruchom: node build.js -->';

const CSS_BANNER =
  '/* PLIK GENEROWANY AUTOMATYCZNIE – nie edytuj ręcznie!\n' +
  '   Edytuj poszczególne moduły w folderze css/, a następnie uruchom: node build.js */\n\n';

function shortHash(content) {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 8);
}

function render(file, stack = []) {
  if (stack.includes(file)) {
    throw new Error(`Cykliczny include: ${[...stack, file].join(' -> ')}`);
  }
  if (!fs.existsSync(file)) {
    throw new Error(`Brak pliku: ${path.relative(__dirname, file)}` +
      (stack.length ? ` (include w ${path.relative(__dirname, stack[stack.length - 1])})` : ''));
  }

  const lines = fs.readFileSync(file, 'utf8').replace(/\n$/, '').split('\n');
  const out = [];

  for (const line of lines) {
    const m = line.match(INCLUDE_RE);
    if (!m) {
      out.push(line);
      continue;
    }
    const [, indent, rel] = m;
    const target = path.resolve(path.dirname(file), rel);
    for (const inc of render(target, [...stack, file])) {
      out.push(inc.trim() ? indent + inc : '');
    }
  }
  return out;
}

const rawLines = render(SRC);

// Zbierz lokalne arkusze CSS w dokładnej kolejności z szablonu
const cssFiles = [];
for (const line of rawLines) {
  const m = line.match(CSS_LINK_RE);
  if (m && m[2] !== CSS_BUNDLE_REL) {
    cssFiles.push(m[2]);
  }
}

let cssHash = '';
if (cssFiles.length > 0) {
  const chunks = cssFiles.map((relPath) => {
    const absPath = path.join(__dirname, relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Brak pliku CSS: ${relPath}`);
    }
    return `/* --- SOURCE: ${relPath} --- */\n` + fs.readFileSync(absPath, 'utf8').trim();
  });

  const bundledCss = CSS_BANNER + chunks.join('\n\n') + '\n';
  cssHash = shortHash(bundledCss);
  fs.writeFileSync(CSS_BUNDLE_OUT, bundledCss);
}

// Zastąp wiele tagów <link> jednym zbundlowanym css/app.css?v=<hash> oraz odśwież hashe JS
const lines = [];
let cssLinkEmitted = false;

for (const line of rawLines) {
  const cssMatch = line.match(CSS_LINK_RE);
  if (cssMatch && cssFiles.length > 0) {
    if (!cssLinkEmitted) {
      const indent = cssMatch[1];
      lines.push(`${indent}<link rel="stylesheet" href="${CSS_BUNDLE_REL}?v=${cssHash}">`);
      cssLinkEmitted = true;
    }
    continue;
  }

  const jsMatch = line.match(JS_SCRIPT_RE);
  if (jsMatch) {
    const [, indent, jsRel, rest] = jsMatch;
    const jsAbs = path.join(__dirname, jsRel);
    if (!fs.existsSync(jsAbs)) {
      throw new Error(`Brak pliku JS: ${jsRel}`);
    }
    const jsHash = shortHash(fs.readFileSync(jsAbs));
    lines.push(`${indent}<script src="${jsRel}?v=${jsHash}"${rest}></script>`);
    continue;
  }

  lines.push(line);
}

// Banner tuż po <!DOCTYPE html>
const doctypeIdx = lines.findIndex(l => /^<!DOCTYPE/i.test(l));
lines.splice(doctypeIdx + 1, 0, BANNER);

fs.writeFileSync(OUT, lines.join('\n') + '\n');
console.log(`✔ Zbudowano ${CSS_BUNDLE_REL} (${cssFiles.length} modułów, v=${cssHash})`);
console.log(`✔ Zbudowano index.html (${lines.length} linii)`);
