// Cada texto de la interfaz (t("…") en main.js, tablas de claves e index.html) tiene sus cuatro traducciones, con los mismos {huecos}.
// Uso: node tests/i18n_check.mjs [--list]
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL("../app/" + p, import.meta.url), "utf8");
const js = read("public/main.js"), html = read("templates/index.html");
const unq = (s) => JSON.parse(`"${s}"`), keys = new Set();
for (const m of js.matchAll(/(?<![\w.$])t\(/g)) {   // literales del primer argumento, con paréntesis balanceados
  let depth = 1, i = m.index + 2;
  while (depth > 0 && i < js.length) {
    const lit = /^"((?:[^"\\]|\\.)*)"/.exec(js.slice(i, i + 400));
    if (lit) { if (depth === 1) keys.add(unq(lit[1])); i += lit[0].length; continue; }
    if ("({[".includes(js[i])) depth++; else if (")}]".includes(js[i])) depth--; else if (js[i] === "," && depth === 1) break;
    i++;
  }
}
for (const m of js.matchAll(/^const (?:ROLES|MOVED|FOLDER_ERRORS) = .*$/gm)) for (const s of m[0].matchAll(/(?:: |\", )"((?:[^"\\]|\\.)*)"/g)) keys.add(unq(s[1]));
for (const s of js.match(/const HELP = [^;]*/)[0].matchAll(/", "((?:[^"\\]|\\.)*)"/g)) keys.add(s[1]);
for (const s of js.matchAll(/\["((?:To|Cc|Bcc): \{who\})"/g)) keys.add(s[1]);
const clean = html.replace(/<!--[^]*?-->|<script[^]*?<\/script>|<(\w+)[^>]*data-dynamic[^>]*>[^<]*<\/\1>/g, "");
const skip = new Set(["Lux Mail", "Mail", "✦", "IMAP", "SMTP", "TLS", "STARTTLS", "English", "Español", "Italiano", "Français", "Deutsch", "B", "I", "U", "Tx", "OK", "https://…", "Cc"]);
for (const m of clean.matchAll(/>([^<]+)</g)) if (m[1].trim()) keys.add(m[1].trim());
for (const m of clean.matchAll(/ (?:title|aria-label|placeholder)="([^"]+)"/g)) keys.add(m[1]);
for (const k of [...keys]) if (skip.has(k) || k === "" || k === "archive" || k === "inbox") keys.delete(k);
if (process.argv.includes("--list")) { console.log([...keys].join("\n")); process.exit(); }
const TEXTS = new Function(read("public/i18n.js").split("// ── aplicar")[0] + "; return TEXTS;")();
const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join(), bad = [];
for (const k of keys) if (!TEXTS[k]) bad.push("falta: " + k);
for (const [k, v] of Object.entries(TEXTS)) {
  if (v.length !== 4 || v.some((x) => !x || holes(x) !== holes(k))) bad.push("incompleta: " + k);
  if (!keys.has(k)) bad.push("sobra: " + k);
}
console.log(bad.length ? bad.join("\n") : `ok   ${keys.size} textos en 5 idiomas`);
process.exit(bad.length ? 1 : 0);
