// main.js — carpetas | lista | lector. Los textos van en inglés dentro de t(): sus traducciones, en i18n.js. Todo texto externo se inserta con textContent.
// El secreto de la API local llega en la URL como #t=… (lo pone el shell: ventana de escritorio o actividad de Android);
// todas las peticiones a /api (y /menu) lo llevan en X-Mail-Token. Sin él el servidor responde 401.
const TOKEN = (() => {
  const m = /[#&]t=([^&]+)/.exec(location.hash);
  try { if (m) { sessionStorage.setItem("mailTok", m[1]); history.replaceState(null, "", location.pathname + location.search); } return sessionStorage.getItem("mailTok") || ""; }
  catch { return m ? m[1] : ""; }
})();
const nativeFetch = window.fetch.bind(window);
window.fetch = (url, opts = {}) => {
  if (typeof url === "string" && url.startsWith("/") && TOKEN) opts = { ...opts, headers: { ...(opts.headers || {}), "X-Mail-Token": TOKEN } };
  return nativeFetch(url, opts);
};
const $ = (s) => document.querySelector(s);
const NARROW = matchMedia("(max-width:820px)");   // una sola columna: las carpetas son un cajón y el lector tapa la lista
const PAGE = 200;
const state = { safe: new Set(), open: 0, current: null, thread: [], role: "inbox", account: 0, folder: 0, q: "", scope: "all", limit: PAGE, sel: 0, selThread: "", selAccount: 0,
  rows: [], loaded: false, selected: new Map(), anchor: -1, accounts: [], folders: [] };
const ROLES = [["inbox", "Inbox"], ["sent", "Sent"], ["drafts", "Drafts"], ["archive", "Archive"], ["junk", "Spam"], ["trash", "Trash"]];   // claves de i18n.js
const ROLE_NAME = Object.fromEntries(ROLES);
const roleName = (role) => t(ROLE_NAME[role] === "Archive" ? "Archive (folder)" : ROLE_NAME[role]);

const api = async (url, opts) => {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error(r.status);
  return r.status === 204 ? null : r.json();
};
const post = (url, data = {}) => api(url, { method: "POST", body: new URLSearchParams(data) });
const el = (tag, attrs = {}, text = "") => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === "style" ? e.style.cssText = v : e.setAttribute(k, v);
  if (text) e.textContent = text;
  return e;
};
// Iconos de trazo (24×24); decorativos: el nombre lo da el texto o el aria-label del botón.
const ICONS = {
  inbox: "M4 13l3-8h10l3 8v6H4zM4 13h5l1 3h4l1-3h5", sent: "M4 12l16-8-6 16-3-7z", drafts: "M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h4", archive: "M4 4h16v4H4zM6 8v12h12V8M10 12h4",
  junk: "M12 4l9 16H3zM12 10v4M12 17v.5", trash: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5", folder: "M3 6h6l2 2h10v11H3z", pen: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  plus: "M12 5v14M5 12h14", minus: "M6 12h12", x: "M6 6l12 12M18 6L6 18", menu: "M4 7h16M4 12h16M4 17h16", panel: "M4 5h16v14H4zM9 5v14", sync: "M20 11a8 8 0 00-14-4L4 9M4 4v5h5M4 13a8 8 0 0014 4l2-2M20 20v-5h-5",
  search: "M11 5a6 6 0 100 12 6 6 0 000-12M16 16l4 4", back: "M11 5l-7 7 7 7M4 12h16", reply: "M9 6l-6 6 6 6M3 12h11a6 6 0 016 6", more: "M5 12h.5M12 12h.5M19 12h.5", clip: "M8 12l6-6a3 3 0 014 4l-8 8a5 5 0 01-7-7l7-7",
  gear: "M12 9a3 3 0 100 6 3 3 0 000-6M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2",
};
function icon(name) {
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
  for (const [k, v] of Object.entries({ class: "icon", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) s.setAttribute(k, v);
  p.setAttribute("d", ICONS[name]);
  s.append(p);
  return s;
}
document.querySelectorAll("[data-icon]").forEach((e) => e.prepend(icon(e.dataset.icon)));
const iconBtn = (name, label, cls = "") => { const b = el("button", { type: "button", class: cls, title: label, "aria-label": label }); b.append(icon(name)); return b; };

// Iniciales para los avatares redondos de la lista y del lector.
const initials = (s) => (s || "?").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
const avatarEl = (label, color, tag = "span") => el(tag, { class: "avatar", style: `--c:${color || "#d97757"}`, ...(tag === "span" && { "aria-hidden": "true" }) }, initials(label));
const fmtDate = (ts) => {
  if (!ts) return "";
  const d = new Date(ts * 1000), now = new Date();
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(lang, { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
};
const fmtLong = (ts) => ts ? new Date(ts * 1000).toLocaleString(lang, { day: "numeric", month: "short", year: new Date(ts * 1000).getFullYear() === new Date().getFullYear() ? undefined : "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const accountOf = (id) => state.accounts.find((a) => a.id === id);

// Sustituye los hijos de `box` sin perder el foco del teclado: los elementos con data-key se reconocen entre un pintado y otro.
function repaint(box, nodes) {
  const key = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  box.replaceChildren(...nodes);
  if (key) [...box.querySelectorAll("[data-key]")].find((e) => e.dataset.key === key)?.focus({ preventScroll: true });
}

function renderNav() {
  const unseen = (acc, role) => state.folders.filter((f) => f.role === role && (!acc || f.account_id === acc)).reduce((n, f) => n + f.unseen, 0);
  const out = [];
  // role: carpeta con rol (Entrada, Archivo...); folder: carpeta propia del servidor, por id.
  const link = (label, acc, role, folder = null) => {
    const n = folder ? folder.unseen : unseen(acc, role);
    const here = state.account === acc && (folder ? state.folder === folder.id : !state.folder && state.role === role);
    const row = el("div", { class: "nav-row" + (here ? " on" : "") });
    const name = n ? t("{name}, {n} unread", { name: label, n }) : label;
    const a = el("button", { type: "button", class: "item", "data-key": `${acc}/${folder ? folder.id : role}`, title: name, "aria-label": name, ...(here && { "aria-current": "page" }) });
    a.append(icon(folder ? "folder" : role === "junk" ? "junk" : role), el("span", { class: "name" }, label));
    if (n) a.append(el("span", { class: "n" }, String(n)));
    a.onclick = () => goTo(acc, folder ? "" : role, folder ? folder.id : 0);
    row.append(a);
    if (folder) {
      const edit = iconBtn("pen", t("Rename or delete {name}", { name: label }), "edit");
      edit.onclick = () => openFolderDialog(acc, folder);
      row.append(edit);
    }
    return row;
  };
  const hasRole = (role, acc) => state.folders.some((f) => f.role === role && (!acc || f.account_id === acc));
  // Entrada, Enviados, Borradores y Papelera siempre; Archivo y Spam solo si el servidor los tiene.
  const shown = (role, acc) => ["inbox", "sent", "drafts", "trash"].includes(role) || hasRole(role, acc);
  const heading = (label, color) => { const h = el("h2", { title: label }); h.append(el("span", { class: "dot", style: `background:${color}` }), el("span", { class: "t" }, label)); return h; };

  if (state.accounts.length !== 1) {   // con una sola cuenta, "Todas las cuentas" repetiría lo mismo
    out.push(heading(t("All accounts"), "var(--accent)"));
    ROLES.filter(([role]) => shown(role, 0)).forEach(([role]) => out.push(link(roleName(role), 0, role)));
  }
  state.accounts.forEach((acc) => {
    const h = heading(acc.name, acc.color);
    const add = iconBtn("plus", t("New folder in {name}", { name: acc.name })), gear = iconBtn("gear", t("Settings for {name}", { name: acc.name }));
    add.onclick = () => openFolderDialog(acc.id, null);
    gear.onclick = () => openSettings(acc);
    h.append(add, gear);
    out.push(h);
    const id = state.accounts.length === 1 ? 0 : acc.id;
    ROLES.filter(([role]) => shown(role, acc.id)).forEach(([role]) => out.push(link(roleName(role), id, role)));
    state.folders.filter((f) => f.account_id === acc.id && !f.role).sort((a, b) => a.path.localeCompare(b.path))
      .forEach((f) => out.push(link(f.path, acc.id, "", f)));
  });
  repaint($("#nav"), out);
}
function goTo(account, role, folder = 0) {
  Object.assign(state, { account, role, folder, q: "", limit: PAGE, loaded: false, sel: 0, selThread: "", selAccount: 0 });
  $("#search").value = "";
  clearSelection();
  if (NARROW.matches) closeReader();
  $("#messages").scrollTop = 0;
  drawer(false);
  renderNav();
  return loadList();
}

// ---- selección múltiple -------------------------------------------------------------------
function togglePick(m, idx) {
  if (state.selected.has(m.id)) state.selected.delete(m.id); else state.selected.set(m.id, m);
  state.anchor = idx;
  syncSelectionUI();
}
function pickRange(idx) {
  const [a, b] = [Math.min(state.anchor, idx), Math.max(state.anchor, idx)];
  state.rows.slice(a, b + 1).forEach((m) => state.selected.set(m.id, m));
  syncSelectionUI();
}
function clearSelection() { state.selected.clear(); state.anchor = -1; syncSelectionUI(); }

// Marca las filas y pone en el lector el panel de acciones; sin selección, vuelve lo que hubiera en el lector.
let wasSelecting = false;
function syncSelectionUI() {
  const n = state.selected.size;
  $("#app").classList.toggle("selecting", n > 0);
  document.querySelectorAll("#messages li[data-id]").forEach((li) => {
    const picked = state.selected.has(Number(li.dataset.id));
    li.classList.toggle("picked", picked);
    li.querySelector(".avatar").setAttribute("aria-checked", picked);
  });
  if (n > 0) { wasSelecting = true; renderSelectionPanel(); }
  else if (wasSelecting) { wasSelecting = false; renderReader(); }
}

async function bulkSeen(seen) {
  const ids = [...state.selected.keys()];
  clearSelection();
  try { await post("/api/messages/seen", { ids: ids.join("\n"), seen }); }
  catch { toast(t("The action could not be completed. Check your connection.")); }
  await refreshAll();
  sync();
}

function renderSelectionPanel() {
  const rows = [...state.selected.values()];
  const box = el("div", { class: "selection" });
  box.append(el("h2", { role: "status" }, rows.length === 1 ? t("1 conversation selected") : t("{n} conversations selected", { n: rows.length })));
  const actions = el("div", { class: "actions" });
  const button = (label, fn) => { const b = el("button", { type: "button", "data-key": label }, label); b.onclick = () => fn(b); actions.append(b); };
  const every = (role) => rows.every((m) => m.role === role), some = (...r) => rows.some((m) => r.includes(m.role));
  if (!some("archive", "trash", "drafts")) button(t("Archive"), () => moveRows(rows, "archive"));
  if (every("junk")) button(t("Not spam"), () => moveRows(rows, "inbox"));
  else if (!some("junk", "trash", "drafts")) button(t("Spam"), () => moveRows(rows, "junk"));
  if (new Set(rows.map((m) => m.account_id)).size === 1) button(t("Move to…"), () => moveTo(rows));
  button(t("Mark as read"), () => bulkSeen(1));
  button(t("Mark as unread"), () => bulkSeen(0));
  button(every("trash") ? t("Delete permanently") : t("Delete"), (b) => deleteRows(rows, b));
  const more = el("div", { class: "actions" });
  const all = el("button", { type: "button", "data-key": "all" }, t("Select all loaded")), none = el("button", { type: "button", "data-key": "none" }, t("Cancel selection"));
  all.onclick = () => { visibleRows().forEach((m) => state.selected.set(m.id, m)); syncSelectionUI(); };
  none.onclick = clearSelection;
  more.append(all, none);
  box.append(actions, more, el("p", { class: "hint" }, t("Ctrl+click adds or removes · Shift+click selects a range · Esc cancels")));
  repaint($("#reader"), [box]);
}

// ---- lista ---------------------------------------------------------------------------------
const threadKey = (m) => `${m.account_id}:${m.folder_id}:${m.thread_id}`;
const hiddenThreads = new Set();   // movidas a la espera de confirmar (Deshacer): ya no se muestran
const visibleRows = () => state.rows.filter((m) => !hiddenThreads.has(threadKey(m)));
const isHere = (m) => m.id === state.sel || (m.thread_id === state.selThread && m.account_id === state.selAccount);
const current = () => visibleRows().findIndex((m) => m.id === state.sel) >= 0 ? visibleRows().findIndex((m) => m.id === state.sel) : visibleRows().findIndex(isHere);

let listSeq = 0, listPainted = "";
async function loadList() {
  const seq = ++listSeq, searching = state.q.trim() !== "";
  $("#search-scope").hidden = !searching;
  document.querySelectorAll("#search-scope button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.scope === state.scope));
  let rows;
  try { rows = await api(`/api/messages?${new URLSearchParams({ role: state.role, folder: state.folder, account: state.account, q: state.q, scope: state.scope, limit: state.limit })}`); }
  catch { if (seq === listSeq && !state.loaded) toast(t("The messages could not be loaded.")); return; }
  if (seq !== listSeq) return;   // llegó tarde: ya se pidió otra lista
  state.rows = rows;
  state.loaded = true;
  for (const id of [...state.selected.keys()]) if (!rows.some((r) => r.id === id)) state.selected.delete(id);   // ya no están en la lista
  renderList();
}
function renderTitle() {
  const folder = state.folders.find((f) => f.id === state.folder), acc = accountOf(state.account);
  $("#list-title").textContent = state.q.trim() ? t("Search results") : folder ? folder.path : roleName(state.role || "inbox");
  const where = acc ? acc.name : state.accounts.length === 1 ? state.accounts[0].email : state.accounts.length ? t("All accounts") : "";
  $("#list-sub").textContent = where + (lastSync ? ` · ${t("Updated {time}", { time: lastSync.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" }) })}` : "");
}
function renderList(reveal = false) {
  renderTitle();
  const ul = $("#messages"), rows = visibleRows(), searching = state.q.trim() !== "", cur = current();
  // El sondeo repinta cada 30 s: si no ha cambiado nada no se toca el DOM (foco, desplazamiento y lector de pantalla intactos).
  const sig = JSON.stringify([rows, cur, lang, state.loaded, state.limit, state.account, state.role, state.folder, searching, state.scope, state.accounts, state.rows.length, new Date().toDateString()]);
  if (sig !== listPainted) {
    listPainted = sig;
    const items = rows.map((m, idx) => {
      const li = el("li", { style: `--c:${m.color}`, "data-id": m.id, class: (m.thread_unseen > 0 ? "unseen " : "") + (idx === cur ? "on" : "") });
      const outgoing = m.role === "sent" || m.role === "drafts";   // ahí interesa el destinatario
      const who = outgoing ? m.to_text || t("(no recipient)") : m.from_name || m.from_email;
      const main = el("button", { type: "button", class: "msg-main", "data-key": "m" + m.id, tabindex: idx === Math.max(cur, 0) ? 0 : -1, ...(idx === cur && { "aria-current": "true" }) });
      const r1 = el("span", { class: "row" }), r2 = el("span", { class: "row" }), right = el("span", { class: "right" });
      if (m.thread_count > 1) { const c = el("span", { class: "count", title: t("{n} messages in the conversation", { n: m.thread_count }) }, String(m.thread_count)); right.append(c); }
      right.append(el("span", { class: "date" }, fmtDate(m.date)));
      const from = el("span", { class: "from" }, outgoing ? t("To: {who}", { who }) : who);
      if (m.thread_unseen > 0) from.prepend(el("span", { class: "sr" }, t("Unread") + ". "));
      r1.append(from, right);
      const subj = el("span", { class: "subj", title: m.subject || "" }, m.subject || t("(no subject)"));
      if (m.has_att) { const c = icon("clip"); c.removeAttribute("aria-hidden"); c.setAttribute("role", "img"); c.setAttribute("aria-label", t("Has attachments")); subj.prepend(c, " "); }
      r2.append(subj);
      // De qué cuenta (y, al buscar en todas, de qué carpeta) es: con texto, no solo con el color.
      const place = [searching && state.scope === "all" ? (m.role ? roleName(m.role) : m.path) : "", !state.account && state.accounts.length > 1 ? m.account_name : ""].filter(Boolean).join(" · ");
      if (place) r2.append(el("span", { class: "acc", title: place }, place));
      main.append(r1, r2);
      // el avatar es el selector: al marcarlo se vuelve un círculo de acento con ✓
      const av = avatarEl(who, m.color, "button");
      for (const [k, v] of Object.entries({ type: "button", role: "checkbox", title: t("Select"), "aria-label": t("Select the conversation with {who}", { who }), "aria-checked": "false", "data-key": "s" + m.id, tabindex: main.tabIndex })) av.setAttribute(k, v);
      av.onclick = (e) => { e.stopPropagation(); if (e.shiftKey && state.anchor >= 0) pickRange(idx); else togglePick(m, idx); };
      li.append(av, main);
      li.oncontextmenu = (e) => showMenu(e, rowMenu(m));
      li.onclick = (e) => {
        if (e.shiftKey && state.anchor >= 0) pickRange(idx);
        else if (e.ctrlKey || e.metaKey || state.selected.size) togglePick(m, idx);   // con una selección en curso, un clic añade o quita
        else openMessage(m.id);
      };
      li.ondblclick = () => { if (!NARROW.matches && !state.selected.size) openMessage(m.id, true); };
      li.onauxclick = (e) => { if (e.button === 1 && !NARROW.matches) openMessage(m.id, true); };
      return li;
    });
    if (!rows.length) items.push(el("li", { class: "none" }, !state.loaded ? t("Loading…") : !state.accounts.length ? t("No accounts yet") : searching ? t("No results") : t("No messages")));
    else if (state.rows.length >= state.limit) {   // el servidor cortó la lista
      const li = el("li", { class: "more" }), b = el("button", { type: "button", "data-key": "more" }, t("Load more"));
      b.onclick = () => { state.limit += PAGE; loadList(); };
      li.append(b); items.push(li);
    }
    repaint(ul, items);
  }
  syncSelectionUI();
  if (reveal) ul.querySelector("li.on")?.scrollIntoView({ block: "nearest" });
}

// El HTML del correo va en un iframe sin scripts ni acceso al origen, con CSP que solo deja
// cargar imágenes (también remotas); nada más sale del iframe.
// Antes se quitan las imágenes que declaran menos de 10 px o están ocultas: son los píxeles de seguimiento
// (salvo en los dominios que el usuario marcó como seguros).
// ponytail: solo se ve lo declarado; un píxel sin tamaño en el HTML (o un fondo CSS) sí se carga.
const tinyImg = (img) => {
  const st = img.getAttribute("style") || "";
  const dim = (k) => { const v = img.getAttribute(k) ?? st.match(new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([\\d.]+)(?:px)?\\s*(?:;|$)`, "i"))?.[1]; return v == null ? NaN : parseFloat(v); };
  return dim("width") < 10 || dim("height") < 10 || /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?\s*(?:;|$)/i.test(st);
};
// Convierte en enlaces las URL que aparecen como texto (fuera de <a>).
function linkify(root) {
  const re = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g, doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4), nodes = [];
  for (let n; (n = walker.nextNode());) if (!n.parentElement.closest("a") && n.data.includes("http") && n.data.search(re) >= 0) nodes.push(n);
  for (const n of nodes) {
    const f = doc.createDocumentFragment();
    let i = 0;
    for (const m of n.data.matchAll(re)) {
      f.append(n.data.slice(i, m.index));
      const a = doc.createElement("a"); a.href = a.textContent = m[0]; f.append(a);
      i = m.index + m[0].length;
    }
    f.append(n.data.slice(i));
    n.replaceWith(f);
  }
  return root;
}
// Los enlaces de un correo se abren fuera: en Android lo hace el shell (navegación a _top), en escritorio el servidor con xdg-open.
const WV = /; wv\)/.test(navigator.userAgent);
function openLink(e) {
  const a = e.target.closest?.("a[href]");
  if (!a || !/^(https?:|mailto:)/i.test(a.getAttribute("href"))) return;   // los href="#" son botones de la propia interfaz
  if (WV) { a.target = "_top"; return; }
  e.preventDefault();
  post("/api/open-url", { url: a.href }).catch((err) => console.error("open-url", err));
}
document.addEventListener("click", openLink);
// Cristal: los fondos claros del correo (blancos, grises muy claros) se quitan para que, invertido, se vea el panel detrás.
function clearLightBackgrounds(d) {
  for (const n of d.querySelectorAll("*")) {
    const c = d.defaultView.getComputedStyle(n).backgroundColor.match(/[\d.]+/g);
    if (c && (c[3] ?? 1) > 0 && Math.min(c[0], c[1], c[2]) >= 235) n.style.setProperty("background-color", "transparent", "important");
  }
}
const isLight = () => prefs.theme === "light" || (prefs.theme === "system" && matchMedia("(prefers-color-scheme:light)").matches);
const remoteImg = (d) => /(?:src|srcset|background)\s*=\s*["']?\s*https?:|url\(\s*["']?\s*https?:/i.test(d);
// Tema oscuro: el correo se pinta invertido y las imágenes se devuelven a su color. En el claro se ve tal cual.
function htmlDoc(html, safe, images) {
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data:${images ? " https: http:" : ""}`;
  const doc = new DOMParser().parseFromString(html, "text/html");   // inerte: no carga nada ni ejecuta scripts
  linkify(doc.body);
  doc.querySelectorAll("script,object,embed,iframe").forEach((n) => n.remove());
  doc.querySelectorAll("*").forEach((n) => [...n.attributes].forEach((a) => /^on/i.test(a.name) && n.removeAttribute(a.name)));
  // Los correos con su propio modo oscuro (Google, GitHub...) ya vienen oscuros: con la inversión de abajo quedarían claros al revés. Se les dice que no hay modo oscuro.
  doc.querySelectorAll("style").forEach((st) => { st.textContent = st.textContent.replace(/prefers-color-scheme\s*:\s*dark/gi, "prefers-color-scheme:light"); });
  if (!safe) doc.querySelectorAll("img").forEach((i) => tinyImg(i) && i.remove());
  const invert = isLight() ? "" : "html{filter:invert(1) hue-rotate(180deg)}img,video,picture,svg,[style*=background-image]{filter:invert(1) hue-rotate(180deg)}";
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="color-scheme" content="light"><style>html{background:transparent}${invert}</style><base target="_blank"><body style="font:${prefs.text_size}px system-ui;margin:16px;background:transparent;color:#222">${doc.head.innerHTML}${doc.body.innerHTML}`;
}

// Conversación del mensaje abierto: todos sus mensajes (también los enviados desde otra carpeta).
function threadList(thread, currentId) {
  const box = el("details", { class: "thread" });
  box.append(el("summary", {}, t("Conversation · {n} messages", { n: thread.length })));
  const ul = el("ul");
  thread.forEach((m) => {
    const li = el("li"), b = el("button", { type: "button", class: m.seen ? "" : "unseen", ...(m.id === currentId && { "aria-current": "true" }) });
    b.append(el("span", { class: "who" }, m.from_name || m.from_email), el("span", { class: "when" }, fmtLong(m.date) + (m.role && m.role !== "inbox" ? ` · ${roleName(m.role)}` : "")));
    b.onclick = () => m.id !== currentId && openMessage(m.id);
    li.append(b);
    ul.append(li);
  });
  box.append(ul);
  return box;
}

// ---- menú emergente (clic derecho, tecla Menú y "Más") ------------------------------------------
const domainOf = (email) => (email || "").split("@")[1]?.trim().toLowerCase() || "";
const ctx = el("ul", { id: "ctx", role: "menu", hidden: "" });
document.body.append(ctx);
let ctxOpener = null;
function hideCtx(refocus = false) {
  if (ctx.hidden) return;
  ctx.hidden = true;
  if (ctxOpener?.hasAttribute("aria-expanded")) ctxOpener.setAttribute("aria-expanded", "false");
  if (refocus) ctxOpener?.focus();
}
function showMenu(e, items) {
  items = items.filter(Boolean);
  if (!items.length) return;
  e.preventDefault(); e.stopPropagation();
  const byKey = e.type === "click" || (!e.clientX && !e.clientY);
  ctxOpener = byKey ? e.target.closest("button") || document.activeElement : document.activeElement;
  if (e.type === "click") ctxOpener.setAttribute("aria-expanded", "true");
  ctx.replaceChildren(...items.map(([label, fn]) => {
    const li = el("li", { role: "none" }), b = el("button", { type: "button", role: "menuitem", tabindex: -1 }, label);
    b.onclick = (ev) => { ev.stopPropagation(); hideCtx(true); fn(); };
    li.append(b);
    return li;
  }));
  ctx.hidden = false;
  const at = byKey ? ctxOpener.getBoundingClientRect() : null;
  ctx.style.left = Math.max(4, Math.min(at ? at.left : e.clientX, innerWidth - ctx.offsetWidth - 4)) + "px";
  ctx.style.top = Math.max(4, Math.min(at ? at.bottom + 4 : e.clientY, innerHeight - ctx.offsetHeight - 4)) + "px";
  ctx.querySelector("button").focus();
}
ctx.addEventListener("keydown", (e) => {
  const all = [...ctx.querySelectorAll("button")], i = all.indexOf(document.activeElement);
  const to = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
  if (to !== undefined) all[to].focus();
  else if (e.key === "Escape" || e.key === "Tab") hideCtx(true);
  else if (e.key !== "Enter" && e.key !== " ") { e.stopPropagation(); return; }
  else { e.stopPropagation(); return; }
  e.preventDefault(); e.stopPropagation();
});
document.addEventListener("click", () => hideCtx());
window.addEventListener("blur", () => hideCtx());
async function setSafe(domain, safe) {
  try { await post("/api/safe-domain", { domain, safe: safe ? 1 : 0 }); } catch { toast(t("The domain could not be saved.")); return; }
  safe ? state.safe.add(domain) : state.safe.delete(domain);
  toast(safe ? t("{domain}: its images always load.", { domain }) : t("{domain}: tracking pixels are filtered again.", { domain }));
  if (domainOf(state.current?.from_email) === domain) renderReader();   // repinta con el nuevo ajuste
}
const safeItem = (email) => {
  const domain = domainOf(email);
  if (!domain) return null;
  return state.safe.has(domain) ? [t("Remove {domain} from trusted image domains", { domain }), () => setSafe(domain, false)] : [t("Trust {domain} for images", { domain }), () => setSafe(domain, true)];
};
const canArchive = (m) => !["archive", "drafts", "trash"].includes(m.role);
const spamItem = (m) => m.role === "junk" ? [t("Not spam"), () => moveRows([m], "inbox")] : !["drafts", "trash"].includes(m.role) && [t("Mark as spam"), () => moveRows([m], "junk")];
const rowMenu = (m) => [
  !NARROW.matches && [t("Open in tab"), () => openMessage(m.id, true)],
  canArchive(m) && [t("Archive"), () => moveRows([m], "archive")],
  spamItem(m),
  [t("Move to…"), () => moveTo([m])],
  m.role !== "drafts" && [t("Mark as unread"), () => markUnread(m)],
  m.role !== "trash" && [t("Delete"), () => moveRows([m], "trash")],
  safeItem(m.from_email),
];

// ---- mover, archivar y eliminar, con Deshacer ----------------------------------------------------
// Las filas se ocultan al momento y la petición sale al acabar el plazo: deshacer es no enviarla.
// Si la app se cierra antes no se pierde nada: el mensaje sigue donde estaba.
const UNDO_MS = 8000;
let pendingMove = null;
const MOVED = { archive: "Archived", trash: "Moved to Trash", junk: "Marked as spam", inbox: "Moved to Inbox", folder: "Moved to {name}" };
function moveRows(rows, to, folderId = 0) {
  if (!rows.length) return;
  if (to !== "folder" && to !== "delete") {
    const lacking = rows.find((m) => !state.folders.some((f) => f.account_id === m.account_id && f.role === to));
    if (lacking) { toast(t("{account} has no such folder on the server.", { account: accountOf(lacking.account_id)?.name || "" })); return; }
  }
  flushMove();
  const before = visibleRows(), keys = rows.map(threadKey);
  const idx = before.findIndex((m) => keys.includes(threadKey(m)));
  const onScreen = state.current && keys.includes(threadKey(state.current)), hadFocus = $("#messages").contains(document.activeElement) || $("#reader").contains(document.activeElement);
  const move = { ids: rows.map((m) => m.id), keys, to, folderId, timer: 0 };
  keys.forEach((k) => hiddenThreads.add(k));
  state.selected.clear(); state.anchor = -1; wasSelecting = false;
  tabs.filter((x) => keys.includes(x.key)).map((x) => x.id).forEach(dropTab);
  if (onScreen) { state.open = 0; state.current = null; $("#app").classList.remove("reading"); }
  renderTabs(); renderReader();
  const after = visibleRows(), next = idx < 0 ? null : after[Math.min(idx, after.length - 1)];   // el resaltado pasa al siguiente, sin abrirlo (abrirlo lo marcaría leído)
  Object.assign(state, { sel: next?.id || 0, selThread: next?.thread_id || "", selAccount: next?.account_id || 0 });
  renderList(true);
  if (hadFocus) focusRow();
  if (to === "delete") { pendingMove = move; return flushMove(); }   // definitivo: ya se confirmó con la segunda pulsación
  const name = to === "folder" ? state.folders.find((f) => f.id === folderId)?.path : "";
  move.timer = setTimeout(flushMove, UNDO_MS);
  pendingMove = move;
  toast((rows.length > 1 ? rows.length + " · " : "") + t(MOVED[to], { name }), UNDO_MS, { label: t("Undo"), fn: undoMove });
}
function undoMove() {
  if (!pendingMove) return;
  clearTimeout(pendingMove.timer);
  pendingMove.keys.forEach((k) => hiddenThreads.delete(k));
  const id = pendingMove.ids[0];
  pendingMove = null;
  const m = state.rows.find((r) => r.id === id);
  if (m) Object.assign(state, { sel: m.id, selThread: m.thread_id, selAccount: m.account_id });
  renderList(true);
  toast(t("Undone"), 2000);
}
async function flushMove() {
  const move = pendingMove;
  if (!move) return;
  pendingMove = null;
  clearTimeout(move.timer);
  if (toastAction === undoMove) hideToast();
  try {
    const res = await post("/api/messages/move", { ids: move.ids.join("\n"), to: move.to, folder_id: move.folderId });
    if (res?.failed) toast(t("{n} could not be moved.", { n: res.failed }));
  } catch { toast(t("The action could not be completed. Check your connection.")); }
  await refreshAll().catch(() => {});
  move.keys.forEach((k) => hiddenThreads.delete(k));
  renderList();
  sync();   // lo movido aparece en su nueva carpeta
}
document.addEventListener("visibilitychange", () => { if (document.hidden) flushMove(); });
let confirmTimer;
function deleteRows(rows, btn) {
  const rest = rows.filter((m) => m.role !== "trash");
  if (rest.length) return moveRows(rest, "trash");   // recuperable: sin confirmación
  if (!btn) return toast(t("Delete permanently?"), 6000, { label: t("Delete"), fn: () => moveRows(rows, "delete") });
  if (btn.dataset.sure !== "1") {                    // definitivo: segunda pulsación para confirmar
    const label = btn.textContent;
    btn.dataset.sure = "1"; btn.textContent = t("Sure? Press again");
    clearTimeout(confirmTimer);
    confirmTimer = setTimeout(() => { btn.dataset.sure = ""; btn.textContent = label; }, 3000);
    return;
  }
  moveRows(rows, "delete");
}
function moveTo(rows) {
  const list = $("#move-list"), out = [], exclude = rows.map((m) => m.folder_id);
  const mine = state.folders.filter((f) => f.account_id === rows[0].account_id && !exclude.includes(f.id));
  const item = (label, f) => { const li = el("li"), b = el("button", { type: "button" }, label); b.onclick = () => { $("#move-dialog").close(); moveRows(rows, "folder", f.id); }; li.append(b); out.push(li); };
  ROLES.forEach(([role]) => mine.filter((f) => f.role === role).forEach((f) => item(roleName(role), f)));
  const custom = mine.filter((f) => !f.role).sort((a, b) => a.path.localeCompare(b.path));
  if (custom.length) out.push(el("li", { class: "sep" }, t("Other folders")));
  custom.forEach((f) => item(f.path, f));
  list.replaceChildren(...out);
  $("#move-dialog").showModal();
}
$("#move-cancel").onclick = () => $("#move-dialog").close();
async function markUnread(m) {
  if (state.open && state.current && threadKey(state.current) === threadKey(m)) closeReader();   // abierto volvería a marcarse leído
  try { await post(`/api/message/${m.id}/unseen`); } catch { toast(t("It could not be marked as unread.")); return; }
  refreshAll();
}

// ---- lector: un clic reutiliza la pestaña de vista previa; doble clic o clic central la fija ---------
const tabs = [];   // { id, title, key, pinned }
function renderTabs() {
  $("#tabs").hidden = !tabs.some((x) => x.pinned);
  repaint($("#tabs"), tabs.map((tab) => {
    const on = state.open === tab.id;
    const d = el("div", { class: "tab" + (on ? " on" : "") + (tab.pinned ? "" : " preview") });
    const b = el("button", { type: "button", class: "t", title: tab.title, "data-key": "t" + tab.id, ...(on && { "aria-current": "page" }) }, tab.title);
    b.onclick = () => openMessage(tab.id);
    b.ondblclick = () => openMessage(tab.id, true);
    d.onauxclick = (e) => { if (e.button === 1) closeTab(tab.id); };
    const x = iconBtn("x", t("Close tab (w)"), "x");
    x.onclick = () => closeTab(tab.id);
    d.append(b, x);
    return d;
  }));
}
function dropTab(id) { const i = tabs.findIndex((x) => x.id === id); if (i >= 0) tabs.splice(i, 1); return i; }
function closeTab(id) {
  const i = dropTab(id);
  if (state.open !== id) return renderTabs();
  const next = NARROW.matches ? null : tabs[i] || tabs[i - 1];
  if (next) return openMessage(next.id);
  state.open = 0; state.current = null;
  $("#app").classList.remove("reading");
  renderTabs(); renderReader(); renderList(); focusRow();
}
const closeReader = () => {   // sin saltar a la pestaña vecina
  if (!state.open) return;
  dropTab(state.open);
  state.open = 0; state.current = null;
  $("#app").classList.remove("reading");
  renderTabs(); renderReader();
};
function stepTab(delta) {
  if (!tabs.length) return;
  const i = tabs.findIndex((x) => x.id === state.open);
  openMessage(tabs[(i + delta + tabs.length) % tabs.length].id);
}
const focusRow = () => $("#messages .msg-main[tabindex='0']")?.focus({ preventScroll: true });

async function openMessage(id, pin = false) {
  if (state.selected.size) { state.selected.clear(); state.anchor = -1; wasSelecting = false; syncSelectionUI(); }
  let tab = tabs.find((x) => x.id === id);
  if (!tab) {
    if (!pin) { const p = tabs.findIndex((x) => !x.pinned); if (p >= 0) tabs.splice(p, 1); }
    tabs.push(tab = { id, title: "…", key: "", pinned: false });
  }
  if (pin) tab.pinned = true;
  $("#app").classList.add("reading");
  renderTabs();
  if (state.open === id && state.current?.id === id) { renderReader(); return; }
  state.open = id; state.current = null; state.sel = id;
  renderList(true);
  let m, thread;
  try { [m, thread] = await Promise.all([api(`/api/message/${id}`), api(`/api/thread/${id}`).catch(() => [])]); }
  catch { if (state.open === id) closeReader(); else dropTab(id); toast(t("The message could not be opened.")); return; }
  tab.title = m.subject || t("(no subject)"); tab.key = threadKey(m);
  renderTabs();
  if (state.open !== id) return;   // mientras cargaba se abrió otro
  Object.assign(state, { current: m, thread, selThread: m.thread_id, selAccount: m.account_id, images: false });
  renderReader();
  if (NARROW.matches) $("#reader").focus();
  await post(`/api/message/${id}/seen`).catch(() => {});   // sin red queda marcado en local y se envía luego
  await Promise.all([refreshFolders(), loadList()]).catch(() => {});
}

function welcome() {
  const box = el("div", { class: "welcome" }), b = el("button", { type: "button", class: "primary" }, t("Add account"));
  b.onclick = () => $("#add-account").click();
  box.append(el("h2", {}, t("Welcome to Lux Mail")), el("p", {}, t("Add an email account to start. Your password is kept in the system keyring.")), b);
  return box;
}

function renderReader() {
  const r = $("#reader"), m = state.current;
  if (state.selected.size) return renderSelectionPanel();
  if (!m) { r.replaceChildren(state.loaded && !state.accounts.length ? welcome() : el("p", { class: "empty" }, state.open ? t("Loading…") : t("Select a message"))); return; }
  const displayName = m.from_name || (m.from || "").replace(/<[^>]*>/g, "").replace(/"/g, "").trim() || m.from_email || t("Sender");
  const head = el("header", { style: `--c:${m.color}` });
  const top = el("div", { class: "reader-top" });
  const back = iconBtn("back", t("Back to the list"), "icon-btn reader-back");
  back.onclick = () => closeTab(state.open);
  top.append(back, el("h2", {}, m.subject || t("(no subject)")));

  const actions = el("div", { class: "actions", role: "group", "aria-label": t("Message actions") });
  const button = (label, ic, fn, cls = "") => { const b = el("button", { type: "button", ...(cls && { class: cls }) }); b.append(icon(ic), el("span", {}, label)); b.onclick = (e) => fn(b, e); actions.append(b); return b; };
  const others = recipientsOf(m).filter((a) => !ownEmails().has(emailOf(a)) && emailOf(a) !== (m.from_email || "").toLowerCase());
  if (m.role === "drafts") button(t("Edit draft"), "pen", () => editDraft(m), "primary");
  else {
    button(t("Reply"), "reply", () => composeFrom(m, "reply"), "primary");
    if (others.length) button(t("Reply all"), "reply", () => composeFrom(m, "all"));
  }
  if (canArchive(m)) button(t("Archive"), "archive", () => moveRows([m], "archive"));
  const del = el("button", { type: "button" }, m.role === "trash" ? t("Delete permanently") : t("Delete"));   // sin icono: deleteRows cambia su texto al confirmar
  del.onclick = () => deleteRows([m], del);
  actions.append(del);
  const more = button(t("More"), "more", (_b, e) => showMenu(e, [
    m.role !== "drafts" && [t("Forward"), () => composeFrom(m, "forward")],
    [t("Move to…"), () => moveTo([m])],
    spamItem(m),
    m.role !== "drafts" && [t("Mark as unread"), () => markUnread(m)],
    safeItem(m.from_email),
  ]));
  more.setAttribute("aria-haspopup", "menu"); more.setAttribute("aria-expanded", "false");

  const sender = el("div", { class: "reader-sender" }), who = el("div", { class: "who" }), nameLine = el("div", { class: "who-name" }, displayName);
  if (m.from_email && m.from_email !== displayName) nameLine.append(" ", el("span", { class: "who-email" }, `<${m.from_email}>`));
  const line = [["To: {who}", m.to], ["Cc: {who}", m.cc], ["Bcc: {who}", m.bcc]].filter(([, v]) => v).map(([k, v]) => t(k, { who: v }));
  const to = el("button", { type: "button", class: "who-to", "aria-expanded": "false", title: t("Show all recipients") }, line.join(" · ") || t("(no recipient)"));
  to.onclick = () => { const open = to.getAttribute("aria-expanded") !== "true"; to.setAttribute("aria-expanded", open); to.textContent = line.join(open ? "\n" : " · ") || t("(no recipient)"); };
  who.append(nameLine, to);
  sender.append(avatarEl(displayName, m.color), who);
  if (m.account_email && state.accounts.length > 1) sender.append(el("span", { class: "tag", title: m.account_email }, accountOf(m.account_id)?.name || m.account_email));
  sender.append(el("span", { class: "date" }, fmtLong(m.date)));
  sender.oncontextmenu = (e) => showMenu(e, [safeItem(m.from_email)]);
  head.append(top, sender, actions);

  const shown = m.attachments.filter((a) => !(a.cid && (m.html_cid || "").includes("cid:" + a.cid)));   // las imágenes del cuerpo no son "adjuntos"
  if (shown.length) {
    const att = el("div", { class: "att" });
    att.append(icon("clip"), " ");
    shown.forEach((a, i) => {
      const l = el("a", { href: "#", title: t("Open") }, `${a.name} (${Math.ceil(a.size / 1024)} KB)`);
      l.onclick = (e) => {
        e.preventDefault();
        if (WV) AndroidBridge.openFile(`${location.origin}/api/message/${m.id}/attachment/${a.part}`, a.name);   // el shell lo abre con otra app
        else post(`/api/message/${m.id}/open/${a.part}`).catch(() => toast(t("The attachment could not be opened.")));
      };
      att.append(i ? ", " : "", l);
      if (/\.ics$/i.test(a.name)) {
        const c = el("a", { href: "#", title: t("Import the event into Calendar") }, t("Add to Calendar"));
        c.onclick = async (e) => {
          e.preventDefault();
          if (WV) return AndroidBridge.openFile(`${location.origin}/api/message/${m.id}/attachment/${a.part}`, a.name);   // la app Calendar del móvil lo importa
          try { const res = await post(`/api/message/${m.id}/calendar/${a.part}`); toast(res.imported ? t("Added to Calendar: {titles}", { titles: res.titles.join(", ") }) : t("There were no events to import.")); }
          catch (err) { toast(t("It could not be added to Calendar ({code}). Is its service running, with at least one calendar?", { code: err.message })); }
        };
        att.append(" · ", c);
      }
    });
    head.append(att);
  }
  const body = el("div", { class: "reader-body" }), card = el("div", { class: "reader-card" }), out = [head];
  if (state.thread.length > 1) out.push(threadList(state.thread, m.id));
  if (m.html) {
    const safe = state.safe.has(domainOf(m.from_email)), images = safe || state.images || prefs.remote_images === "1";
    if (!images && remoteImg(m.html)) {
      const bar = el("div", { class: "images-bar" }), b = el("button", { type: "button" }, t("Show images"));
      b.onclick = () => { state.images = true; renderReader(); };
      bar.append(el("span", {}, t("Remote images are blocked.")), b);
      out.push(bar);
    }
    const frame = el("iframe", { title: t("Message content"), sandbox: "allow-same-origin allow-scripts allow-top-navigation-by-user-activation" });   // WebKit no ejecuta los listeners de la página padre en un iframe sin allow-scripts; el correo sigue sin ejecutar nada: CSP sin script-src + htmlDoc quita <script> y on*
    frame.onload = () => {
      const d = frame.contentDocument;
      d.addEventListener("click", (e) => { hideCtx(); openLink(e); });
      clearLightBackgrounds(d);
      // con el foco dentro del correo el documento principal no ve las teclas: se le reenvían las de la interfaz
      d.addEventListener("keydown", (e) => { if (e.key === "F5" || (e.key === "Escape" || KEYS[e.key]) && !/^(Arrow|Enter)/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); handleKey(e, document.body); } });
    };
    frame.srcdoc = htmlDoc(m.html, safe, images);
    card.append(frame);
  } else card.append(linkify(el("pre", { tabindex: 0 }, m.text)));
  body.append(card);
  out.push(body);
  r.replaceChildren(...out);
}

const refreshFolders = async () => { state.folders = await api("/api/folders"); renderNav(); };
async function refreshAll() {
  const had = state.accounts.length;
  state.accounts = await api("/api/accounts");
  await refreshFolders();
  await loadList();
  if (!state.current && Boolean(had) !== Boolean(state.accounts.length) || !state.accounts.length) renderReader();
}

let syncing = false, lastSync = null;
function showSyncError(msg) {
  const box = $("#sync-error"), span = box.querySelector("span");
  if (span.textContent !== msg) span.textContent = msg;   // sin cambios no se vuelve a anunciar
  box.hidden = !msg;
}
async function sync() {
  if (syncing) return;
  if (!state.accounts.length) { await refreshAll().catch(() => {}); if (!state.accounts.length) return; }
  syncing = true;
  $("#sync").disabled = true; $("#sync").classList.add("busy");
  try {
    const res = await post("/api/sync");
    if (!res.busy) {
      if (!res.errors.length) lastSync = new Date();
      showSyncError(res.errors.map((e) => t("{account} could not sync: {message}", e)).join(" · "));
    }
  } catch { showSyncError(t("Mail could not sync.")); }
  syncing = false;
  $("#sync").disabled = false; $("#sync").classList.remove("busy");
  await refreshAll().catch(() => {});
}
$("#sync-error button").onclick = sync;

// Tirar de la lista hacia abajo estando arriba del todo: sincroniza.
{
  const list = $("#messages");
  let y0 = null;
  list.addEventListener("touchstart", (e) => { y0 = list.scrollTop === 0 ? e.touches[0].clientY : null; }, { passive: true });
  list.addEventListener("touchend", (e) => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 80) sync(); y0 = null; }, { passive: true });
}

// ---- redactar ------------------------------------------------------------------------
// "Nombre <a@x>, b@y" -> ["Nombre <a@x>", "b@y"] (la coma dentro de comillas no separa).
const splitAddrs = (s) => (s || "").match(/(?:[^,"]|"[^"]*")+/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
const emailOf = (a) => (a.match(/<([^>]+)>/)?.[1] ?? a).trim().toLowerCase();
const recipientsOf = (m) => [...splitAddrs(m.to), ...splitAddrs(m.cc)];
const ownEmails = () => new Set(state.accounts.map((a) => a.email.toLowerCase()));
const plainText = (m) => m.text || (m.html ? new DOMParser().parseFromString(m.html, "text/html").body.textContent : "");

function setComposeAccount(id) {
  const acc = state.accounts.find((a) => a.id === Number(id));
  if (!acc) return;
  $("#compose-from").value = String(acc.id);
  $("#compose-dialog").style.setProperty("--c", acc.color);
  const orig = $("#compose-form").dataset.origAccount;
  $("#compose-note").textContent = orig && Number(orig) !== acc.id
    ? t("You are replying from {email}, which is not the account that received the message.", { email: acc.email }) : "";
}

let autosaveFailed = false;  // un segundo fallo seguido deja cerrar: no se atrapa al usuario
let composeDone = false;     // enviado o descartado a propósito: al cerrar no se autoguarda
let composeSnapshot = "";    // contenido en el último guardado: distingue "cambiado" de "tal cual"
const fields = () => {
  const f = $("#compose-form"), lines = (v) => splitAddrs(v).join("\n");
  return { account: f.account.value, to: lines(f.to.value), cc: lines(f.cc.value), bcc: lines(f.bcc.value), subject: f.subject.value,
    body: rich ? editorText() : f.body.value, html: rich ? cleanHtml($("#compose-rich").innerHTML) : "", inline: rich ? inlineIds.join("\n") : "", in_reply_to: f.dataset.inReplyTo || "", references: f.dataset.references || "", attachments: attachments.map((a) => a.id).join("\n") };
};
const snapshot = () => JSON.stringify(fields());
const hasContent = () => { const v = fields(); return Boolean(v.to || v.cc || v.bcc || v.subject.trim() || v.body.trim() || v.attachments); };

// ---- texto enriquecido -------------------------------------------------------------------
// Etiquetas permitidas al enviar; cualquier otra se "desenvuelve" (se conserva su contenido), y de los atributos solo
// sobrevive href en los enlaces http(s) y mailto. Así nada pegado o arrastrado (scripts, estilos, imágenes) sale en el correo.
let rich = false;
const ALLOWED = new Set(["A", "B", "STRONG", "I", "EM", "U", "S", "BR", "P", "DIV", "SPAN", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "CODE", "H1", "H2", "H3"]);
const DROPPED = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "FORM", "INPUT", "BUTTON", "SVG", "VIDEO", "AUDIO"]);
let inlineIds = [];   // imágenes subidas que quedan en el mensaje (se envían como cid:<id>)
const safeUrl = (u) => /^(https?:\/\/|mailto:)/i.test(u.trim());
let forEditor = false;   // true: para mostrar en el editor (las imágenes conservan su ruta local); false: para enviar (cid:)
function cleanNode(node, out) {
  node.childNodes.forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) { out.append(document.createTextNode(n.textContent)); return; }
    if (n.nodeType !== Node.ELEMENT_NODE || DROPPED.has(n.tagName.toUpperCase())) return;
    if (n.tagName === "IMG") {   // solo imágenes que subió esta app (data-upload = id de 16 hex); nada remoto ni data:
      const id = n.getAttribute("data-upload") || "";
      if (/^[0-9a-f]{16}$/.test(id)) {
        const img = document.createElement("img");
        const local = n.getAttribute("src") || "";
        if (forEditor && local.startsWith(`/outbox/${id}/`)) { img.setAttribute("src", local); img.setAttribute("data-upload", id); }
        else img.setAttribute("src", "cid:" + id);
        img.setAttribute("alt", (n.getAttribute("alt") || "").slice(0, 100));
        if (!forEditor) img.setAttribute("style", "max-width:100%");
        out.append(img);
        if (!inlineIds.includes(id)) inlineIds.push(id);
      }
      return;
    }
    if (!ALLOWED.has(n.tagName)) { cleanNode(n, out); return; }
    const copy = document.createElement(n.tagName.toLowerCase());
    if (n.tagName === "A" && n.getAttribute("href") && safeUrl(n.getAttribute("href"))) {
      copy.setAttribute("href", n.getAttribute("href").trim());
      copy.setAttribute("rel", "noopener noreferrer");
    }
    cleanNode(n, copy);
    out.append(copy);
  });
}
function cleanHtml(html, editor = false) {
  inlineIds = [];
  forEditor = editor;
  const doc = new DOMParser().parseFromString(html, "text/html"), out = document.createElement("div");
  cleanNode(doc.body, out);
  return out.innerHTML.trim();
}
const escapeAttr = (t) => t.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const escapeHtml = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
const editorText = () => $("#compose-rich").innerText.replace(/\u00a0/g, " ").replace(/\n{3,}/g, "\n\n").trim();

// on = enriquecido (con `content` HTML ya limpio, o el texto actual convertido); off = texto plano.
function setMode(on, content = null) {
  const f = $("#compose-form"), ed = $("#compose-rich");
  if (on && !rich) ed.innerHTML = content ?? escapeHtml(f.body.value);
  else if (on) ed.innerHTML = content ?? ed.innerHTML;
  else if (rich) f.body.value = editorText();
  rich = on;
  f.body.hidden = on;
  ed.hidden = !on;
  $("#rich-toolbar").hidden = !on;
  $("#link-row").hidden = true;
  $("#compose-mode").textContent = "Aa " + (on ? t("Plain text") : t("Rich text"));
}

let toastTimer, toastAction = null;
const hideToast = () => { clearTimeout(toastTimer); toastAction = null; $("#toast").classList.remove("show"); };
function toast(msg, ms = 6000, action = null) {
  const b = $("#toast-action");
  toastAction = action?.fn || null;
  $("#toast-text").textContent = msg;
  b.hidden = !action;
  if (action) { b.textContent = action.label; b.onclick = () => { hideToast(); action.fn(); }; }
  $("#toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}
const showHint = (msg = t("Ctrl+1…9 account · Ctrl+S saves · Ctrl+Enter sends")) => { $("#compose-hint").textContent = msg; };
function flashHint(msg) {
  showHint(msg);
  setTimeout(() => showHint(), 3000);
}

// Guarda (o reemplaza) el borrador en el servidor; el Message-ID de la última versión se recuerda
// para retirarla en el siguiente guardado, al enviar o al descartar.
async function saveDraft() {
  const f = $("#compose-form"), gen = composeGen, sent = fields();
  const res = await post("/api/draft", { ...sent, replaces: f.dataset.draftId || "" });
  if (gen !== composeGen) return res;   // ya es otro mensaje
  f.dataset.draftId = res.message_id;
  composeSnapshot = JSON.stringify(sent);
  return res;
}

// Solo hay un mensaje en redacción: antes de empezar otro se guarda como borrador el que haya. Devuelve false si no se pudo
// (o si se está enviando): el actual se queda en pantalla y no se pierde.
let composeGen = 0;          // cambia con cada mensaje: lo que llegue tarde (subidas, guardados) no cae en el siguiente
let composeClosing = null;   // guardado en curso al cerrar
async function parkCompose() {
  await composeClosing;
  const dlg = $("#compose-dialog");
  if (!dlg.open) return true;
  minimize(false);
  if ($("#compose-send").disabled) { toast(t("Wait until the current message is sent.")); return false; }
  if (!hasContent() || snapshot() === composeSnapshot) return true;
  try { await saveDraft(); toast(t("Draft saved")); return true; }
  catch { $("#compose-error").textContent = t("The draft could not be saved; it is still here. Discard it or try again."); return false; }
}
function minimize(on) {
  $("#compose-dialog").classList.toggle("min", on);
  $("#compose-min").setAttribute("aria-expanded", !on);
}

async function openCompose({ account, to = [], cc = [], bcc = [], subject = "", body = "", html = "", inReplyTo = "", references = "", origAccount = "", draftId = "", note = "", title = t("New message") }) {
  if (!state.accounts.length) { $("#account-dialog").showModal(); return false; }
  if (!(await parkCompose())) return false;
  composeGen++;
  minimize(false);
  $("#compose-title").textContent = title;
  const f = $("#compose-form");
  f.reset();
  f.dataset.origAccount = origAccount;
  f.dataset.inReplyTo = inReplyTo;
  f.dataset.references = references;
  f.dataset.draftId = draftId;
  $("#compose-from").replaceChildren(...state.accounts.map((a) => el("option", { value: a.id }, `${a.name} <${a.email}>`)));
  f.to.value = to.join(", ");
  f.cc.value = cc.join(", ");
  f.bcc.value = bcc.join(", ");
  f.subject.value = subject;
  f.body.value = body;
  rich = false;
  setMode(Boolean(html), html ? cleanHtml(html, true) : null);
  $("#compose-error").textContent = "";
  attachments = [];
  renderFiles();
  setComposeAccount(account || state.account || state.accounts[0].id);
  if (note) $("#compose-note").textContent = note;
  composeDone = false;
  autosaveFailed = false;
  composeSnapshot = snapshot();
  showHint();
  if (!$("#compose-dialog").open) $("#compose-dialog").show();
  if (!to.length) f.to.focus();
  else if (rich) $("#compose-rich").focus();
  else { f.body.focus(); f.body.setSelectionRange(0, 0); }
  return true;
}

// Trae al formulario de redacción los adjuntos de un mensaje guardado (borrador, reenvío).
async function restoreAttachments(m) {
  if (!m.attachments.length) return;
  const gen = composeGen;
  try {
    const got = await post(`/api/message/${m.id}/attachments`);
    if (gen !== composeGen) return;
    attachments = got;
    renderFiles();
    composeSnapshot = snapshot();   // no cuenta como un cambio del usuario
  } catch { if (gen === composeGen) $("#compose-error").textContent = t("The attachments of the original message could not be recovered."); }
}

async function editDraft(m) {
  // Las imágenes del borrador viajan como partes con cid:; se recuperan como subidas nuevas y el HTML se reapunta a ellas.
  let restored = [];
  if (m.attachments.length) {
    try { restored = await post(`/api/message/${m.id}/attachments`); }
    catch { toast(t("The attachments of the draft could not be recovered.")); }
  }
  const byCid = Object.fromEntries(restored.filter((r) => r.cid).map((r) => [r.cid, r]));
  const html = (m.html_cid || m.html || "").replace(/<img\b[^>]*?\bsrc=["']cid:([^"']+)["'][^>]*>/gi, (_all, cid) => {
    const r = byCid[cid];
    return r ? `<img data-upload="${r.id}" src="/outbox/${r.id}/${encodeURIComponent(r.name)}" alt="${escapeAttr(r.name)}">` : "";
  });
  const ok = await openCompose({
    title: t("Draft"), account: m.account_id, to: splitAddrs(m.to), cc: splitAddrs(m.cc), bcc: splitAddrs(m.bcc), subject: m.subject, body: plainText(m), html,
    inReplyTo: m.in_reply_to, references: m.references, draftId: m.message_id,
  });
  if (!ok) return;
  // Lo que no es una imagen del cuerpo vuelve como adjunto normal.
  attachments = restored.filter((r) => !(r.cid && html.includes(`data-upload="${r.id}"`)));
  renderFiles();
  composeSnapshot = snapshot();
}

async function composeFrom(m, mode) {
  const own = ownEmails();
  const others = (list) => splitAddrs(list).filter((a) => !own.has(emailOf(a)));
  // La cuenta que recibió el mensaje: la que aparece en Para/Cc; si no, la carpeta donde estaba.
  const recipients = [...splitAddrs(m.to), ...splitAddrs(m.cc)].map(emailOf);
  const receiver = state.accounts.find((a) => recipients.includes(a.email.toLowerCase()))?.id ?? m.account_id;
  const when = new Date(m.date * 1000).toLocaleString(lang);
  const quoted = plainText(m).replace(/\r?\n/g, "\n").trimEnd().split("\n").map((l) => "> " + l).join("\n");
  const re = (p) => (new RegExp(`^${p}:`, "i").test(m.subject) ? m.subject : `${p}: ${m.subject}`);
  if (mode === "forward") {
    const ok = await openCompose({ title: t("Forward"), account: receiver, subject: re("Fwd"), body: `\n\n---------- ${t("Forwarded message")} ----------\n${t("From")}: ${m.from}\n${t("Date")}: ${when}\n${t("Subject")}: ${m.subject}\n${t("To")}: ${m.to}\n\n${plainText(m)}` });
    return ok && restoreAttachments(m);
  }
  return openCompose({
    title: mode === "all" ? t("Reply all") : t("Reply"), account: receiver, origAccount: receiver,
    to: mode === "all" ? [m.from, ...others(m.to)] : [m.from],
    cc: mode === "all" ? others(m.cc) : [],
    subject: re("Re"),
    body: `\n\n${t("On {when}, {from} wrote:", { when, from: m.from })}\n${quoted}\n`,
    inReplyTo: m.message_id,
    references: `${m.references} ${m.message_id}`.trim(),
  });
}

// adjuntos
let attachments = [];
const MAX_ATTACH = 15 * 1024 * 1024;   // por fichero; el servidor corta a 16 MB de cuerpo
function renderFiles() {
  const box = $("#compose-filelist");
  box.replaceChildren();
  attachments.forEach((file, i) => {
    const chip = el("span", { class: "chip" }, `${file.name} (${Math.ceil(file.size / 1024)} KB)`);
    const x = iconBtn("x", t("Remove {name}", { name: file.name }));
    x.onclick = () => { attachments.splice(i, 1); renderFiles(); };
    chip.append(x);
    box.append(chip);
  });
}
$("#compose-attach").onclick = () => $("#compose-files").click();
$("#compose-files").onchange = async (e) => {
  const picked = [...e.target.files], gen = composeGen;
  e.target.value = "";
  $("#compose-error").textContent = "";
  for (const file of picked) {
    if (file.size > MAX_ATTACH) { $("#compose-error").textContent = t("{name} is larger than 15 MB.", { name: file.name }); continue; }
    try {
      const fd = new FormData();
      fd.append("file", file, file.name);
      const up = await api("/api/upload", { method: "POST", body: fd });
      if (gen !== composeGen) return;
      attachments.push({ id: up.id, name: up.name, size: up.size });
    } catch { $("#compose-error").textContent = t("{name} could not be uploaded.", { name: file.name }); }
    renderFiles();
  }
};

// autocompletado de destinatarios: completa el último tramo tras la coma
const ac = el("ul", { class: "ac", id: "ac", role: "listbox", hidden: "" });
let acItems = [], acIdx = 0, acInput = null;
const acClose = () => { ac.hidden = true; acItems = []; acInput?.setAttribute("aria-expanded", "false"); acInput?.removeAttribute("aria-activedescendant"); };
function acPick(c) {
  const parts = acInput.value.split(",");
  parts[parts.length - 1] = " " + (c.name ? `${c.name} <${c.email}>` : c.email);
  acInput.value = parts.join(",").replace(/^ /, "") + ", ";
  acClose();
  acInput.focus();
}
function acRender() {
  ac.replaceChildren(...acItems.map((c, i) => {
    const li = el("li", { class: i === acIdx ? "on" : "", role: "option", id: "ac" + i, "aria-selected": i === acIdx }, c.name || c.email);
    if (c.name) li.append(el("small", {}, c.email));
    li.onmousedown = (e) => { e.preventDefault(); acPick(c); };
    return li;
  }));
  ac.hidden = !acItems.length;
  acInput.setAttribute("aria-expanded", !ac.hidden);
  if (ac.hidden) acInput.removeAttribute("aria-activedescendant"); else acInput.setAttribute("aria-activedescendant", "ac" + acIdx);
}
["to", "cc", "bcc"].forEach((name) => {
  const input = $("#compose-form")[name];
  for (const [k, v] of Object.entries({ role: "combobox", "aria-autocomplete": "list", "aria-controls": "ac", "aria-expanded": "false" })) input.setAttribute(k, v);
  input.addEventListener("input", async () => {
    acInput = input;
    const q = input.value.split(",").pop().trim();
    if (!q) return acClose();
    acItems = (await api(`/api/contacts?q=${encodeURIComponent(q)}`)).filter((c) => !input.value.toLowerCase().includes(c.email));
    acIdx = 0;
    input.parentElement.append(ac);
    acRender();
  });
  input.addEventListener("keydown", (e) => {
    if (ac.hidden || !acItems.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); acIdx = (acIdx + (e.key === "ArrowDown" ? 1 : acItems.length - 1)) % acItems.length; acRender(); }
    else if ((e.key === "Enter" && !e.ctrlKey) || e.key === "Tab") { e.preventDefault(); acPick(acItems[acIdx]); }
    else if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); acClose(); }
  });
  input.addEventListener("blur", acClose);
});

$("#new-mail").onclick = $("#new-mail-narrow").onclick = () => { drawer(false); openCompose({}); };
$("#compose-min").onclick = () => minimize(!$("#compose-dialog").classList.contains("min"));
$("#compose-close").onclick = () => $("#compose-dialog").close();
$("#compose-from").onchange = (e) => setComposeAccount(e.target.value);
$("#compose-cancel").onclick = async () => {   // Descartar: borra también la versión guardada
  const f = $("#compose-form");
  composeDone = true;
  $("#compose-dialog").close();
  if (f.dataset.draftId) {
    try { await post("/api/draft/discard", { account: f.account.value, message_id: f.dataset.draftId }); } catch { toast(t("The draft could not be deleted from the server.")); }
    sync();
  }
};
$("#compose-save").onclick = async () => {
  try { await saveDraft(); flashHint(t("Draft saved") + " " + new Date().toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })); sync(); }
  catch { $("#compose-error").textContent = t("The draft could not be saved. Does the account have a Drafts folder?"); }
};
// Cerrar con Esc (o de cualquier otra forma que no sea enviar/descartar) guarda el borrador si hay algo que perder.
$("#compose-dialog").addEventListener("close", () => {
  if (composeDone || !hasContent() || snapshot() === composeSnapshot) return;
  composeClosing = (async () => {
    try { await saveDraft(); toast(t("Draft saved")); sync(); }
    catch {
      if (autosaveFailed) { autosaveFailed = false; toast(t("The draft could not be saved; it was closed without saving."), 10000); return; }
      autosaveFailed = true;   // la primera vez no se pierde nada: se reabre con el contenido intacto
      $("#compose-error").textContent = t("The draft could not be saved; it is still here. Discard it or try again.");
      $("#compose-dialog").show();
    }
  })();
});
$("#compose-dialog").addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); $("#compose-dialog").close(); focusRow(); return; }   // sin ser modal, Esc no lo cierra solo
  if (!e.ctrlKey) return;
  if (e.key === "s") { e.preventDefault(); $("#compose-save").click(); }
  else if (/^[1-9]$/.test(e.key) && state.accounts[Number(e.key) - 1]) {
    e.preventDefault();
    setComposeAccount(state.accounts[Number(e.key) - 1].id);
  } else if (e.key === "Enter") {
    e.preventDefault();
    $("#compose-form").requestSubmit();
  }
});
$("#compose-form").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target, send = $("#compose-send");
  if (!splitAddrs(f.to.value + "," + f.cc.value + "," + f.bcc.value).length) { $("#compose-error").textContent = t("Add at least one recipient."); return; }
  send.disabled = true;
  $("#compose-error").textContent = "";
  try {
    const res = await post("/api/send", { ...fields(), draft: f.dataset.draftId || "" });
    composeDone = true;
    $("#compose-dialog").close();
    toast(res.warning || t("Message sent"), res.warning ? 12000 : 4000);
    sync();
  } catch (err) {
    $("#compose-error").textContent = t("The message could not be sent. Check the account and your connection.");
  }
  send.disabled = false;
};

$("#sync").onclick = sync;
let searchTimer;
$("#search").oninput = (e) => {   // sin consulta por cada tecla
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.q = e.target.value; state.limit = PAGE; loadList(); }, 200);
};
document.querySelectorAll("#search-scope button").forEach((b) => { b.onclick = () => { state.scope = b.dataset.scope; state.limit = PAGE; loadList(); }; });
$("#add-account").onclick = () => { drawer(false); $("#account-test").replaceChildren(); $("#account-error").textContent = ""; $("#account-dialog").showModal(); };
// Servidores habituales: al escribir el correo se sugieren los campos que estén vacíos (siempre editables).
const PROVIDERS = {
  "outlook.com": ["outlook.office365.com", "smtp-mail.outlook.com"], "hotmail.com": ["outlook.office365.com", "smtp-mail.outlook.com"],
  "live.com": ["outlook.office365.com", "smtp-mail.outlook.com"], "yahoo.com": ["imap.mail.yahoo.com", "smtp.mail.yahoo.com"],
  "yahoo.es": ["imap.mail.yahoo.com", "smtp.mail.yahoo.com"], "icloud.com": ["imap.mail.me.com", "smtp.mail.me.com"],
  "me.com": ["imap.mail.me.com", "smtp.mail.me.com"], "gmx.com": ["imap.gmx.com", "mail.gmx.com"], "gmx.es": ["imap.gmx.com", "mail.gmx.com"],
  "zoho.com": ["imap.zoho.com", "smtp.zoho.com"], "fastmail.com": ["imap.fastmail.com", "smtp.fastmail.com"],
  "gmail.com": ["imap.gmail.com", "smtp.gmail.com"],   // con contraseña de aplicación (verificación en dos pasos)
};
$("#account-form").email.addEventListener("blur", (e) => {
  const f = e.target.form, domain = e.target.value.split("@")[1]?.trim().toLowerCase();
  if (!domain) return;
  const [imap, smtp] = PROVIDERS[domain] || [`imap.${domain}`, `smtp.${domain}`];   // lo más habitual en hosting propio
  if (!f.imap_host.value) f.imap_host.value = imap;
  if (!f.smtp_host.value) f.smtp_host.value = smtp;
});
$("#account-try").onclick = async () => {
  const f = $("#account-form"), out = $("#account-test");
  $("#account-error").textContent = "";
  out.replaceChildren();
  if (!f.email.value || !f.password.value || !f.imap_host.value || !f.smtp_host.value) { $("#account-error").textContent = t("Fill in email, password and servers to test."); return; }
  const b = $("#account-try");
  b.disabled = true; b.textContent = t("Testing…");
  try {
    const r = await post("/api/accounts/test", Object.fromEntries(new FormData(f)));
    [[t("Receive (IMAP)"), r.imap], [t("Send (SMTP)"), r.smtp]].forEach(([label, x]) => out.append(el("li", { class: x.ok ? "ok" : "bad" }, `${label}: ${x.message}`)));
  } catch { $("#account-error").textContent = t("The test could not be run."); }
  b.disabled = false; b.textContent = t("Test connection");
};
$("#account-cancel").onclick = () => $("#account-dialog").close();
$("#account-form").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await post("/api/accounts", Object.fromEntries(new FormData(e.target)));
    $("#account-dialog").close();
    e.target.reset();
    await refreshAll();
    sync();
  } catch (err) {
    $("#account-error").textContent = t("The account could not be saved (is secret-tool installed?)");
  }
};

// ---- barra del editor enriquecido ----------------------------------------------------------
$("#compose-mode").onclick = () => setMode(!rich);
$("#rich-toolbar").addEventListener("mousedown", (e) => e.preventDefault());   // no pierde la selección del editor
document.querySelectorAll("#rich-toolbar [data-cmd]").forEach((b) => { b.onclick = () => { $("#compose-rich").focus(); document.execCommand(b.dataset.cmd); }; });
let savedRange = null;
$("#rich-link").onclick = () => {
  const sel = getSelection();
  savedRange = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
  $("#link-row").hidden = false;
  $("#link-url").value = "https://";
  $("#link-url").focus();
};
function applyLink() {
  const url = $("#link-url").value.trim();
  $("#link-row").hidden = true;
  const ed = $("#compose-rich");
  ed.focus();
  if (savedRange) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(savedRange); }
  if (safeUrl(url) && url.length > 8) document.execCommand("createLink", false, url);
  else $("#compose-error").textContent = t("The link must start with http://, https:// or mailto:");
}
$("#link-ok").onclick = applyLink;
$("#link-url").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); applyLink(); } });
$("#rich-image").onclick = () => $("#rich-image-file").click();
$("#rich-image-file").onchange = async (e) => {
  const file = e.target.files[0], gen = composeGen;
  e.target.value = "";
  if (!file) return;
  if (file.size > MAX_ATTACH) { $("#compose-error").textContent = t("{name} is larger than 15 MB.", { name: file.name }); return; }
  try {
    const fd = new FormData();
    fd.append("file", file, file.name);
    const up = await api("/api/upload", { method: "POST", body: fd });
    if (gen !== composeGen) return;
    const ed = $("#compose-rich");
    ed.focus();
    document.execCommand("insertHTML", false, `<img data-upload="${up.id}" src="/outbox/${up.id}/${encodeURIComponent(up.name)}" alt="${escapeAttr(up.name)}">`);
  } catch { $("#compose-error").textContent = t("{name} could not be uploaded.", { name: file.name }); }
};
// Se pega siempre como texto plano: lo que venga de una web o de un documento no mete estilos ni etiquetas ajenas.
$("#compose-rich").addEventListener("paste", (e) => {
  e.preventDefault();
  document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
});

// ---- carpetas propias -------------------------------------------------------------------------
let folderTarget = null, folderTimer;
function openFolderDialog(account, folder) {
  folderTarget = { account, folder };
  const f = $("#folder-form");
  f.reset();
  f.name.value = folder ? folder.path : "";
  $("#folder-title").textContent = folder ? t("Rename folder") : t("New folder");
  $("#folder-error").textContent = "";
  const del = $("#folder-delete");
  del.hidden = !folder;
  del.dataset.sure = ""; del.textContent = t("Delete folder");
  $("#folder-dialog").showModal();
  f.name.select();
}
const FOLDER_ERRORS = { 400: "Invalid name: it cannot be empty or contain / or \\.", 409: "A folder with that name already exists." };
$("#folder-cancel").onclick = () => $("#folder-dialog").close();
$("#folder-form").onsubmit = async (e) => {
  e.preventDefault();
  const { account, folder } = folderTarget, name = e.target.name.value.trim();
  try {
    if (folder) await post(`/api/folders/${folder.id}/rename`, { name });
    else await post("/api/folders", { account, name });
  } catch (err) { $("#folder-error").textContent = t(FOLDER_ERRORS[err.message] || "It could not be saved. Check your connection."); return; }
  $("#folder-dialog").close();
  await refreshAll();
  sync();
};
$("#folder-delete").onclick = async (e) => {
  const b = e.target;
  if (b.dataset.sure !== "1") {   // IMAP borra también los mensajes de la carpeta: pide confirmar
    b.dataset.sure = "1"; b.textContent = t("Sure? It deletes its messages");
    clearTimeout(folderTimer);
    folderTimer = setTimeout(() => { b.dataset.sure = ""; b.textContent = t("Delete folder"); }, 4000);
    return;
  }
  const { folder } = folderTarget;
  try { await post(`/api/folders/${folder.id}/delete`); }
  catch { $("#folder-error").textContent = t("It could not be deleted. Check your connection."); return; }
  $("#folder-dialog").close();
  if (state.folder === folder.id) { closeReader(); state.folder = 0; state.role = "inbox"; }
  await refreshAll();
};

// ---- ajustes de cuenta ---------------------------------------------------------------
let settingsAccount = null, removeTimer;
function openSettings(acc) {
  settingsAccount = acc;
  const f = $("#settings-form");
  f.reset();
  f.name.value = acc.name;
  f.color.value = acc.color;
  f.signature.value = acc.signature || "";
  $("#settings-title").textContent = acc.email;
  $("#settings-error").textContent = "";
  const del = $("#settings-delete");
  del.dataset.sure = ""; del.textContent = t("Remove account");
  $("#settings-dialog").showModal();
}
$("#settings-cancel").onclick = () => $("#settings-dialog").close();
$("#settings-delete").onclick = async (e) => {
  const b = e.target;
  if (b.dataset.sure !== "1") {   // quitar la cuenta borra su correo local: pide confirmar
    b.dataset.sure = "1"; b.textContent = t("Sure? It deletes its local mail");
    clearTimeout(removeTimer);
    removeTimer = setTimeout(() => { b.dataset.sure = ""; b.textContent = t("Remove account"); }, 4000);
    return;
  }
  try { await post(`/api/accounts/${settingsAccount.id}/delete`); }
  catch { $("#settings-error").textContent = t("The account could not be removed."); return; }
  $("#settings-dialog").close();
  if (state.account === settingsAccount.id) state.account = 0;
  flushMove();
  tabs.length = 0; state.open = 0; state.current = null; $("#app").classList.remove("reading");
  renderTabs(); renderReader();
  if (!state.role) { state.folder = 0; state.role = "inbox"; }
  refreshAll();
};
$("#settings-form").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await post(`/api/accounts/${settingsAccount.id}/update`, { name: f.name.value, color: f.color.value, signature: f.signature.value, password: f.password.value });
  } catch { $("#settings-error").textContent = t("It could not be saved (is secret-tool installed?)."); return; }
  $("#settings-dialog").close();
  refreshAll();
};

// ---- configuración general ---------------------------------------------------
// Se guarda en la base de datos (/api/pref). localStorage solo lleva una copia para que el script de index.html
// la aplique antes del primer pintado.
const GLASS_MIN = 75;   // por debajo, el texto deja de leerse sobre un fondo claro
const prefs = { lang: "en", theme: "dark", text_size: "14", sidebar: "auto", remote_images: "1",
  glass: "0", glass_blur: "0", glass_opacity: "80", glass_blur_strength: "10" };   // 10: el valor por defecto de KWin
try { for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem("mailPrefs") || "{}"))) if (k in prefs) prefs[k] = String(v); } catch {}
const setPref = (k, v) => { prefs[k] = v; return post("/api/pref", { key: k, value: v }).catch((err) => console.error("pref", err)); };
// El desenfoque del escritorio lo hace KWin: se pide a la ventana nativa (sin ventana, el endpoint no hace nada).
const syncBlur = () => post("/api/window/blur", { on: prefs.glass === "1" && prefs.glass_blur === "1" ? "1" : "" }).catch(() => {});
const MEDIUM = matchMedia("(max-width:1099px)");   // sin elección del usuario, la barra lateral se pliega a iconos
const isRail = () => prefs.sidebar === "rail" || (prefs.sidebar === "auto" && MEDIUM.matches);
MEDIUM.addEventListener("change", () => applyDesign());
function applyDesign() {
  const d = document.documentElement;
  d.classList.toggle("glass", prefs.glass === "1");
  d.classList.toggle("blur", prefs.glass_blur === "1");
  d.classList.toggle("rail", isRail());
  d.dataset.theme = isLight() ? "light" : "dark";
  d.style.fontSize = prefs.text_size + "px";
  d.style.setProperty("--glass-a", String(Math.max(GLASS_MIN, Number(prefs.glass_opacity)) / 100));
  const label = isRail() ? t("Expand sidebar") : t("Collapse sidebar");
  $("#rail-btn").title = label; $("#rail-btn").setAttribute("aria-label", label);
  try { localStorage.setItem("mailPrefs", JSON.stringify(prefs)); } catch {}
  syncBlur();
}
// Cambia el idioma de todo lo que hay en pantalla (también lo que se esté redactando, sin tocar su contenido).
function applyLang() {
  setLang(prefs.lang);
  renderNav(); renderTabs(); renderList(); renderReader(); showHint();
  $("#compose-mode").textContent = "Aa " + (rich ? t("Plain text") : t("Rich text"));
}
$("#app-settings").onclick = () => {
  drawer(false);
  $("#pref-lang").value = prefs.lang;
  $("#pref-theme").value = prefs.theme;
  $("#pref-text").value = prefs.text_size;
  $("#pref-images").checked = prefs.remote_images === "1";
  $("#glass-toggle").checked = prefs.glass === "1";
  $("#glass-blur").checked = prefs.glass_blur === "1";
  $("#glass-opacity").value = prefs.glass_opacity;
  $("#glass-blur-strength").value = prefs.glass_blur_strength;
  $("#app-settings-dialog").showModal();
};
$("#pref-lang").onchange = async (e) => { const saved = setPref("lang", e.target.value); applyLang(); applyDesign(); await saved; post("/api/setup-window").catch(() => {}); };   // el menú nativo también cambia
$("#pref-theme").onchange = (e) => { setPref("theme", e.target.value); applyDesign(); renderReader(); };
$("#pref-text").onchange = (e) => { setPref("text_size", e.target.value); applyDesign(); renderReader(); };
$("#pref-images").onchange = (e) => { setPref("remote_images", e.target.checked ? "1" : "0"); renderReader(); };
$("#rail-btn").onclick = () => { setPref("sidebar", isRail() ? "full" : "rail"); applyDesign(); };
matchMedia("(prefers-color-scheme:light)").addEventListener("change", () => { if (prefs.theme === "system") { applyDesign(); renderReader(); } });
$("#glass-toggle").onchange = (e) => { setPref("glass", e.target.checked ? "1" : "0"); applyDesign(); };
$("#glass-blur").onchange = (e) => { setPref("glass_blur", e.target.checked ? "1" : "0"); applyDesign(); };
// Se aplica al soltar el deslizador: cada cambio reescribe kwinrc y recarga el efecto en KWin.
$("#glass-blur-strength").onchange = (e) => {
  setPref("glass_blur_strength", e.target.value);
  post("/api/window/blur-strength", { value: e.target.value }).catch((err) => console.error("blur-strength", err));
};
$("#glass-opacity").onchange = (e) => setPref("glass_opacity", e.target.value);
$("#glass-opacity").oninput = (e) => { prefs.glass_opacity = e.target.value; applyDesign(); };
api("/api/prefs").then((rows) => {
  for (const r of rows) if (r.key in prefs) prefs[r.key] = r.value;
  applyLang(); applyDesign();
}).catch(() => {});

// ---- divisor arrastrable entre la lista y el lector ---------------------------
{
  const panes = $("#panes"), list = $("#list"), split = $("#splitter");
  const WIDTH_KEY = "mailListWidth", MIN = 240, READER_MIN = 300, HANDLE = 12;
  const describe = () => { split.setAttribute("aria-valuemin", MIN); split.setAttribute("aria-valuemax", Math.max(MIN, panes.clientWidth - READER_MIN - HANDLE)); split.setAttribute("aria-valuenow", Math.round(list.getBoundingClientRect().width)); };
  const isDesktop = () => matchMedia("(min-width:821px)").matches;
  const setListWidth = (w, save = true) => {
    if (!isDesktop()) return;
    const max = Math.max(MIN, panes.clientWidth - READER_MIN - HANDLE);
    const width = Math.round(Math.max(MIN, Math.min(w, max)));
    panes.style.setProperty("--list-w", width + "px");
    describe();
    if (save) { try { localStorage.setItem(WIDTH_KEY, String(width)); } catch {} }
  };
  try { const saved = Number(localStorage.getItem(WIDTH_KEY)); if (saved) setListWidth(saved, false); } catch {}
  describe();
  split.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !isDesktop()) return;
    e.preventDefault();
    const startX = e.clientX, startW = list.getBoundingClientRect().width;
    $("#app").classList.add("resizing");
    try { split.setPointerCapture(e.pointerId); } catch {}
    const move = (ev) => setListWidth(startW + ev.clientX - startX, false);
    const up = () => {
      $("#app").classList.remove("resizing");
      split.removeEventListener("pointermove", move);
      split.removeEventListener("pointerup", up);
      split.removeEventListener("pointercancel", up);
      setListWidth(list.getBoundingClientRect().width);
    };
    split.addEventListener("pointermove", move);
    split.addEventListener("pointerup", up);
    split.addEventListener("pointercancel", up);
  });
  split.addEventListener("dblclick", () => setListWidth(380));
  split.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault(); e.stopPropagation();
    setListWidth(list.getBoundingClientRect().width + (e.key === "ArrowRight" ? 24 : -24));
  });
  window.addEventListener("resize", () => {
    if (isDesktop() && panes.style.getPropertyValue("--list-w")) setListWidth(list.getBoundingClientRect().width, false);
  });
}

// ---- menú nativo ---------------------------------------------------------------------
// Un clic en el menú de la ventana ejecuta fetch("/menu/<accion>") dentro de esta página
// (el mecanismo de Lux Desktop: HTTP por loopback); aquí se atiende sin llegar al servidor.
// Sobre qué actúan las teclas y el menú: el correo abierto o, si no hay ninguno, la fila resaltada.
const target = () => state.open ? state.current : visibleRows()[current()] || null;
const picked = () => state.selected.size ? [...state.selected.values()] : [target()].filter(Boolean);
async function replyTo(mode) {
  const row = target();
  if (!row || row.role === "drafts") return;
  try { await composeFrom(state.current || await api(`/api/message/${row.id}`), mode); } catch { toast(t("The message could not be opened.")); }
}
const menu = {
  new: () => openCompose({}),
  sync,
  reply: () => replyTo("reply"),
  "reply-all": () => replyTo("all"),
  forward: () => replyTo("forward"),
  "go-inbox": () => goTo(0, "inbox"),
  "go-sent": () => goTo(0, "sent"),
  search: () => { closeNarrowReader(); $("#search").focus(); },
  archive: () => { const rows = picked(); if (rows.length && rows.every(canArchive)) moveRows(rows, "archive"); },
  delete: () => { const rows = picked(); if (rows.length) deleteRows(rows); },
  unseen: () => { if (state.selected.size) bulkSeen(0); else if (target() && target().role !== "drafts") markUnread(target()); },
  spam: () => { const rows = picked(); if (rows.length && !rows.some((m) => ["junk", "drafts", "trash"].includes(m.role))) moveRows(rows, "junk"); },
  move: () => { const rows = picked(); if (rows.length && new Set(rows.map((m) => m.account_id)).size === 1) moveTo(rows); },
};
const closeNarrowReader = () => { if (NARROW.matches) closeReader(); };
// ---- teclado ----------------------------------------------------------------------------
// Teclas directas cuando no se está escribiendo (el menú usa Ctrl+… para no robar las de los campos de texto).
const HELP = [["j / k, ↓ / ↑", "Next / previous message"], ["Enter", "Open"], ["o", "Open in tab"], ["w, Esc", "Close"], ["[ / ]", "Switch tab"], ["x", "Select"], ["/", "Search"], ["c", "Compose"],
  ["r", "Reply"], ["a", "Reply all"], ["f", "Forward"], ["e", "Archive"], ["!", "Mark as spam"], ["m", "Move to…"], ["u", "Mark as unread"], ["Delete", "Delete"], ["z", "Undo"], ["F5", "Sync"]];
function showHelp() {
  $("#help-list").replaceChildren(...HELP.flatMap(([k, label]) => [el("dt", {}, k), el("dd", {}, t(label))]));
  $("#help-dialog").showModal();
}
$("#help-close").onclick = () => $("#help-dialog").close();
// Con un correo abierto abre el siguiente; si no, solo mueve el resaltado (abrirlo lo marcaría leído).
function stepList(delta) {
  const rows = visibleRows(), cur = current();
  if (!rows.length || (NARROW.matches && state.open)) return;
  const next = cur < 0 ? (delta > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, cur + delta));
  const inList = document.activeElement === document.body || $("#list").contains(document.activeElement);
  state.anchor = next;
  if (next !== cur && state.open && !state.selected.size) openMessage(rows[next].id);
  else { Object.assign(state, { sel: rows[next].id, selThread: rows[next].thread_id, selAccount: rows[next].account_id }); renderList(true); }
  if (inList) focusRow();
}
const openCurrent = (pin) => { const m = visibleRows()[current()]; if (m) openMessage(m.id, pin && !NARROW.matches); };
const KEYS = {
  j: () => stepList(1), ArrowDown: () => stepList(1), k: () => stepList(-1), ArrowUp: () => stepList(-1),
  x: () => { const i = current(); if (i >= 0) togglePick(visibleRows()[i], i); },
  Enter: () => openCurrent(false), o: () => openCurrent(true),
  w: () => state.open && closeTab(state.open), "[": () => stepTab(-1), "]": () => stepTab(1),
  "/": () => menu.search(), c: () => menu.new(), "?": showHelp, z: () => undoMove(),
  r: () => menu.reply(), a: () => menu["reply-all"](), f: () => menu.forward(),
  e: () => menu.archive(), "!": () => menu.spam(), m: () => menu.move(), u: () => menu.unseen(), Delete: () => menu.delete(),
};
const modalOpen = () => Boolean(document.querySelector("dialog[open]:not(#compose-dialog)"));   // la redacción no es modal
function handleKey(e, from) {
  if (e.key === "F5") { e.preventDefault(); sync(); return; }
  if (modalOpen()) return;
  if (e.key === "Escape") {
    if (from.id === "search") { if (state.q || from.value) { from.value = ""; state.q = ""; loadList(); } else focusRow(); }
    else if ($("#app").classList.contains("drawer")) drawer(false);
    else if (state.selected.size) clearSelection(); else if (state.open) closeTab(state.open);
    return;
  }
  if (e.ctrlKey || e.altKey || e.metaKey || $("#compose-dialog").contains(from)) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(from.tagName) || from.isContentEditable) return;
  if (e.key === "Enter" && from !== document.body) return;                                             // no robar Intro a un botón enfocado
  if (e.key.startsWith("Arrow") && from !== document.body && !$("#messages").contains(from)) return;   // ni las flechas a lo que se desplaza con ellas
  const act = KEYS[e.key];
  if (act) { e.preventDefault(); act(); }
}
document.addEventListener("keydown", (e) => handleKey(e, e.target));
const realFetch = window.fetch.bind(window);
window.fetch = (url, opts) => {
  if (typeof url === "string" && url.startsWith("/menu/") && url !== "/menu/quit") {
    // con un diálogo abierto o el foco en la redacción, los atajos del menú no actúan sobre el mensaje de fondo
    if (!modalOpen() && !$("#compose-dialog").contains(document.activeElement)) menu[url.slice(6)]?.();
    return Promise.resolve(new Response(null, { status: 204 }));
  }
  if (url === "/menu/quit") return flushMove().then(() => realFetch(url, opts));   // lo archivado o borrado hace un momento no se queda a medias
  return realFetch(url, opts);
};
post("/api/setup-window").catch(() => {});   // en un navegador (sin ventana nativa) no existe: se ignora

// ---- actualizaciones (como Drive de escritorio): al abrir se compara con GitHub ----------------
async function checkUpdate() {
  let r;
  try { r = await api("/api/update"); } catch { return; }
  if (!r.available) return;
  $("#update-commits").replaceChildren(...r.commits.map((c) => {
    const i = c.indexOf(" "), li = el("li");
    li.append(el("code", {}, c.slice(0, i)), " " + c.slice(i + 1));
    return li;
  }));
  $("#update-dialog").showModal();
}
$("#update-later").onclick = () => $("#update-dialog").close();
$("#update-go").onclick = async () => {
  const go = $("#update-go"), later = $("#update-later"), log = $("#update-log"), hint = $("#update-hint");
  if (go.dataset.done) { go.disabled = true; post("/api/restart").catch(() => {}); return; }   // un doble clic abría dos ventanas
  go.disabled = later.disabled = true; log.hidden = false; log.textContent = t("Starting…");
  try { await post("/api/update"); } catch { log.textContent = t("It could not be started."); go.disabled = later.disabled = false; return; }
  const poll = setInterval(async () => {
    let l;
    try { l = await api("/api/update/log"); } catch { return; }
    log.textContent = l.log; log.scrollTop = log.scrollHeight;
    if (l.state === "running") return;
    clearInterval(poll);
    go.disabled = later.disabled = false;
    if (l.state === "done") { go.dataset.done = "1"; go.textContent = t("Restart Mail"); hint.textContent = t("Updated. Restart the window to use the new version."); }
    else { go.textContent = t("Retry"); hint.textContent = t("It could not be updated. The reason is below."); }
  }, 1500);
};

// ---- cajón de carpetas y cuentas (pantallas estrechas); "atrás" en móvil: el Activity de Android llama a luxBack ---------------
function drawer(on) {
  const was = $("#app").classList.contains("drawer");
  if (was === on || (on && !NARROW.matches)) return;
  $("#app").classList.toggle("drawer", on);
  $("#menu-btn").setAttribute("aria-expanded", on);
  $("#panes").inert = on;
  if (on) ($("#nav [aria-current]") || $("#new-mail")).focus(); else if ($("#folders").contains(document.activeElement)) $("#menu-btn").focus();
}
NARROW.addEventListener("change", () => { drawer(false); renderTabs(); });
$("#menu-btn").onclick = () => drawer(true);
$("#app").addEventListener("click", (e) => { if (e.target === $("#app")) drawer(false); });
// Deslizar a la derecha abre el cajón; a la izquierda lo cierra. Se ignora sobre campos, pestañas (que se desplazan)
// y diálogos, y se exige un gesto claramente horizontal (el desplazamiento vertical de la lista no lo dispara).
let swipe = null;
document.addEventListener("touchstart", (e) => {
  const t = e.touches[0];
  swipe = e.touches.length === 1 && !e.target.closest("input, textarea, select, #tabs, dialog[open], [contenteditable]") ? { x: t.clientX, y: t.clientY } : null;
}, { passive: true });
document.addEventListener("touchend", (e) => {
  if (!swipe) return;
  const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y, open = $("#app").classList.contains("drawer");
  if (Math.abs(dx) > 70 && Math.abs(dy) < Math.abs(dx) * 0.5 && NARROW.matches) {
    if (dx > 0 && !open && swipe.x < innerWidth * 0.6) drawer(true);
    else if (dx < 0 && open) drawer(false);
  }
  swipe = null;
}, { passive: true });
window.luxBack = () => {
  if (!ctx.hidden) { hideCtx(); return true; }
  const dlg = document.querySelector("dialog[open]:not(#compose-dialog)") || document.querySelector("dialog[open]");
  if (dlg) { dlg.close(); return true; }
  if ($("#app").classList.contains("drawer")) { drawer(false); return true; }
  if (state.selected.size) { clearSelection(); return true; }
  if (state.open) { closeTab(state.open); return true; }
  return false;
};

applyLang(); applyDesign();
api("/api/safe-domains").then((r) => { state.safe = new Set(r.map((x) => x.domain)); }).catch(() => {});
refreshAll().then(sync, () => showSyncError(t("Mail could not sync.")));
checkUpdate();
// En la APK sincroniza un servicio en segundo plano (SyncService), también con la app cerrada: aquí solo se repinta.
if (/; wv\)/.test(navigator.userAgent)) {
  setInterval(refreshAll, 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshAll(); });
} else setInterval(sync, 30 * 1000);   // ponytail: sondeo cada 30 s; IMAP IDLE no está disponible con libcurl
