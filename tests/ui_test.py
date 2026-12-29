#!/usr/bin/env python3
"""Prueba de la interfaz en WebKitGTK (el motor de la app), en una ventana que no se muestra, contra los servidores IMAP/SMTP falsos.
Uso: tests/ui_test.py [ruta-de-lux]   Necesita python3-gi, gir1.2-webkit2-4.1 y una sesión gráfica."""
import base64, os, re, shutil, socket, subprocess, sys, tempfile, time, urllib.parse, urllib.request
import gi
gi.require_version("Gtk", "3.0"); gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LUX = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ROOT + "/build/vendor/lux/lux")
IMAP, SMTP, WEB = 14270, 14271, 18210
T = tempfile.mkdtemp(); procs = []

def remote(cmd):
    with socket.create_connection(("127.0.0.1", IMAP)) as s: s.sendall(f"x X-TEST {cmd}\r\n".encode()); time.sleep(.05)
def add(uid, frm, subj, extra="", body="texto", html=False):
    ct = "Content-Type: text/html; charset=utf-8\r\n" if html else ""
    raw = f"From: {frm}\r\nMessage-ID: <m{uid}@x>\r\nSubject: {subj}\r\nDate: Mon, 05 Oct 2026 09:{uid % 60:02}:00 +0000\r\nTo: yo@x.com, otra@z.com\r\n{ct}{extra}\r\n{body}\r\n"
    remote(f"ADD {uid} {base64.b64encode(raw.encode()).decode()}")
def call(path, **data):
    r = urllib.request.Request(f"http://127.0.0.1:{WEB}{path}", urllib.parse.urlencode(data).encode(), {"X-Mail-Token": TOKEN})
    return urllib.request.urlopen(r, timeout=30).read().decode()

try:
    os.mkdir(T + "/bin")
    with open(T + "/bin/secret-tool", "w") as f:
        f.write(f'#!/bin/bash\nf={T}/secret_${{@: -1}}\ncase "$1" in store) cat > $f;; lookup) cat $f 2>/dev/null || exit 1;; clear) rm -f $f;; esac\n')
    os.chmod(T + "/bin/secret-tool", 0o755)
    shutil.copytree(ROOT + "/app", T + "/app", ignore=shutil.ignore_patterns("data", "api-token"))
    shutil.copy(ROOT + "/tests/window_stub.lux", T + "/app/window.lux")
    src = open(T + "/app/app.lux").read()
    open(T + "/app/app.lux", "w").write(re.sub(r"(?m)^    window:\n(?:        .*\n)+", "", src.replace("import window\n", "")))
    null = subprocess.DEVNULL
    procs += [subprocess.Popen([sys.executable, ROOT + "/tests/imap_fake_server.py", str(IMAP), T + "/imap.log"], stderr=null),
              subprocess.Popen([sys.executable, ROOT + "/tests/smtp_fake_server.py", str(SMTP), T + "/smtp.log"], stderr=null),
              subprocess.Popen([LUX, ".", "--port", str(WEB)], cwd=T + "/app", stdout=open(T + "/srv.log", "w"), stderr=subprocess.STDOUT,
                               env={**os.environ, "PATH": T + "/bin:" + os.environ["PATH"], "MAIL_OPT": T + "/no"})]
    for _ in range(100):
        if os.path.exists(T + "/app/api-token") and os.path.getsize(T + "/app/api-token"): break
        time.sleep(.1)
    TOKEN = open(T + "/app/api-token").read().strip(); time.sleep(.5)

    win = Gtk.OffscreenWindow(); view = WebKit2.WebView.new_with_context(WebKit2.WebContext.new_ephemeral())
    view.get_settings().set_enable_write_console_messages_to_stdout(True)
    win.add(view); win.set_default_size(1280, 800); view.set_size_request(1280, 800); win.show_all()
    ctx = GLib.MainContext.default()
    def wait(cond, secs=15):
        end = time.time() + secs
        while not cond():
            if time.time() > end: raise TimeoutError
            ctx.iteration(False) or time.sleep(.005)
    def js(code, secs=15):
        box = []
        def done(v, res):
            try: box.append(("ok", v.call_async_javascript_function_finish(res).to_json(0)))
            except GLib.Error as e: box.append(("err", e.message))
        view.call_async_javascript_function(code, -1, None, None, None, None, done)
        wait(lambda: box, secs)
        return box[0]
    def load():
        view.load_uri(f"http://127.0.0.1:{WEB}/?n={time.time()}#t={TOKEN}"); wait(lambda: not view.is_loading() and view.get_estimated_load_progress() == 1)
    def resize(w, h):
        view.set_size_request(w, h); win.set_default_size(w, h); win.resize(w, h)
        for _ in range(60): ctx.iteration(False) or time.sleep(.01)
    SCALE = 1   # el escritorio puede escalar la página: los anchos de abajo son píxeles CSS
    def css(w, h):
        resize(round(w * SCALE), round(h * SCALE)); assert abs(int(js("return innerWidth")[1]) - w) < 3, js("return innerWidth")
    LIB = """const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], sleep = (n) => new Promise((r) => setTimeout(r, n));
      const until = async (f, what) => { for (let i = 0; i < 80; i++) { if (await f()) return; await sleep(50); } throw new Error("no llega: " + (what || f)); };
      const ok = (c, what) => { if (!c) throw new Error(what); };
      const key = (k, o = {}, at = document.activeElement) => at.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o }));
      const row = (s) => $$("#messages li[data-id]").find((l) => l.textContent.includes(s)), title = () => $("#reader header h2")?.textContent || "";
      const btn = (s, root = document) => [...root.querySelectorAll("button")].find((b) => b.textContent.trim() === s);
      const seen = (e) => e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
      """
    failed = 0
    def test(name, code):
        global failed
        st, out = js(LIB + code + "\nreturn 'ok';", 25)
        print(("ok   " if st == "ok" else "FAIL ") + name + ("" if st == "ok" else ": " + out)); failed |= st != "ok"

    load(); SCALE = 1280 / int(js("return innerWidth")[1]); css(1300, 800)
    test("sin cuentas: bienvenida con Añadir cuenta", """await until(() => $(".welcome"), "bienvenida"); ok(document.documentElement.lang === "en", "idioma por defecto");
      ok($("#messages").textContent.includes("No accounts yet"), "lista"); btn("Add account", $("#reader")).click(); ok($("#account-dialog").open, "diálogo"); $("#account-dialog").close();""")
    for n, m, c in (("Trabajo", "yo@x.com", "#1d4ed8"), ("Personal", "yo@y.com", "#16a34a")):
        call("/api/accounts", name=n, email=m, password="pw", color=c, imap_host="127.0.0.1", imap_port=IMAP, imap_tls="none", smtp_host="127.0.0.1", smtp_port=SMTP, smtp_tls="none")
    for i in range(20, 32): add(i, f"Ana {i} <ana{i}@z.com>", f"Correo {i}")
    add(40, "Html <h@z.com>", "Con imagen", body='<p>Hola</p><img src="http://127.0.0.1:1/a.png" width="50" height="50">', html=True)
    call("/api/sync"); load()
    # solo la cuenta 1, para que cada asunto salga una vez
    test("barra lateral fija y nombre de la carpeta", """await until(() => row("Correo 31"), "lista"); ok(seen($("#folders")) && $("#folders").offsetWidth === 220, "barra " + $("#folders").offsetWidth);
      ok($("#list-title").textContent === "Inbox", "título"); ok(row("Correo 31").querySelector(".acc"), "cuenta con texto"); ok($("#tabs").hidden, "tira de pestañas oculta");
      await until(() => /Updated/.test($("#list-sub").textContent), "hora de sincronización"); $$("#nav .item").find((b) => b.dataset.key === "1/inbox").click(); await until(() => $("#list-sub").textContent.startsWith("Trabajo") && row("Correo 31"));""")
    test("j/k mueven el resaltado y Supr actúa sobre la fila, con Deshacer", """await until(() => row("Correo 31")); const n = $$("#messages li[data-id]").length;
      document.activeElement.blur(); key("j", {}, document.body); const s = $("#messages li.on").textContent; key("j", {}, document.body); ok($("#messages li.on").textContent !== s, "no se movió"); ok(!title(), "no debe abrir");
      ok(document.activeElement.closest("#messages li.on"), "el foco sigue al resaltado");
      const subj = $("#messages li.on .subj").textContent; key("Delete"); ok($$("#messages li[data-id]").length === n - 1 && !row(subj), "no se ocultó"); ok($("#messages li.on"), "resaltado en el siguiente");
      ok(!$("#toast-action").hidden && $("#toast").classList.contains("show"), "aviso"); $("#toast-action").click(); ok(row(subj), "deshacer no lo devuelve"); await sleep(300);
      const r = await fetch("/api/messages?role=inbox&account=1").then((r) => r.json()); ok(r.some((m) => m.subject === subj), "se movió en el servidor");""")
    test("un clic reutiliza el lector; j con un correo abierto abre el siguiente", """row("Correo 31").click(); await until(() => title() === "Correo 31"); row("Correo 30").click(); await until(() => title() === "Correo 30"); ok($("#tabs").hidden && $$("#tabs .tab").length === 1, "una vista previa");
      key("j"); await until(() => title() === "Correo 29"); ok(/To: .*yo@x\\.com.*otra@z\\.com/.test($(".who-to").textContent), "destinatarios: " + $(".who-to").textContent); ok(btn("Reply all", $("#reader")), "responder a todos");""")
    test("doble clic fija la pestaña", """row("Correo 28").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); await until(() => title() === "Correo 28" && !$("#tabs").hidden); row("Correo 27").click(); await until(() => title() === "Correo 27");
      ok($$("#tabs .tab").length === 2, "pestañas " + $$("#tabs .tab").length); key("["); await until(() => title() === "Correo 28"); $("#tabs .tab.on .x").click(); await until(() => title() === "Correo 27");""")
    test("archivar no abre otro correo y vacía el lector; z deshace", """const unread = $$("#messages li.unseen").length; btn("Archive", $("#reader")).click(); ok(!title() && $("#reader .empty"), "el lector conserva el correo"); await sleep(400);
      ok($$("#messages li.unseen").length === unread && !title(), "abrió la vecina"); key("z", {}, document.body); ok(row("Correo 27"), "deshacer");""")
    test("archivar llega al servidor al salir", """row("Correo 26").click(); await until(() => title() === "Correo 26"); key("e", {}, document.body); ok(!row("Correo 26"), "oculto"); await fetch("/menu/quit", { method: "POST" });
      await until(async () => (await fetch("/api/messages?role=archive&account=1").then((r) => r.json())).some((m) => m.subject === "Correo 26"), "archivo");""")
    test("búsqueda en todas las carpetas o solo en esta", """const s = $("#search"); s.value = "Correo 26"; s.dispatchEvent(new Event("input")); await until(() => row("Correo 26")?.querySelector(".acc")?.textContent.includes("Archive"), "carpeta en el resultado");
      ok(!$("#search-scope").hidden, "selector"); btn("This folder").click(); await until(() => $("#messages .none")?.textContent === "No results"); s.focus(); key("Escape"); await until(() => row("Correo 31")); ok(s.value === "", "Esc limpia");""")
    test("Ir a > Entrada desde una carpeta propia", """$$("#nav .item").find((b) => b.textContent === "Clientes").click(); await until(() => $("#list-title").textContent === "Clientes"); await fetch("/menu/go-inbox", { method: "POST" });
      await until(() => $("#list-title").textContent === "Inbox" && row("Correo 31")); $$("#nav .item").find((b) => b.dataset.key === "1/inbox").click(); await until(() => $("#list-sub").textContent.startsWith("Trabajo"));""")
    test("menú Más: foco, flechas y Escape", """row("Correo 25").click(); await until(() => title() === "Correo 25"); const more = btn("More", $("#reader")); more.focus(); more.click(); ok(!$("#ctx").hidden && document.activeElement.getAttribute("role") === "menuitem", "foco");
      const a = document.activeElement; key("ArrowDown"); ok(document.activeElement !== a, "flecha"); key("Escape"); ok($("#ctx").hidden && document.activeElement === more, "vuelve al botón"); ok(title() === "Correo 25", "Esc cerró el correo");""")
    test("imágenes remotas: bloqueadas si se desactiva", """row("Con imagen").click(); await until(() => $("#reader iframe")); ok(!$(".images-bar"), "por defecto cargan"); $("#pref-images").checked = false; $("#pref-images").dispatchEvent(new Event("change")); ok($(".images-bar"), "barra");
      ok(!/https?:/.test($("#reader iframe").srcdoc.match(/content="(default-src[^"]*)"/)[1]), "CSP"); btn("Show images").click(); ok(!$(".images-bar") && /img-src data: https:/.test($("#reader iframe").srcdoc), "mostrar");""")
    test("Escape y atajos con el foco dentro del correo", """await until(() => $("#reader iframe").contentDocument?.body?.textContent.includes("Hola")); const d = $("#reader iframe").contentDocument; await sleep(100); key("Escape", {}, d.body); ok(!title(), "no cerró");""")
    test("redactar no es modal y no pisa lo escrito", """$("#new-mail").click(); await until(() => $("#compose-dialog").open); ok(!$("#compose-dialog").matches(":modal"), "modal"); const f = $("#compose-form"); f.to.value = "ana@z.com"; f.subject.value = "Primero"; f.body.value = "uno";
      row("Correo 24").click(); await until(() => title() === "Correo 24"); ok(f.body.value === "uno", "contenido"); btn("Reply", $("#reader")).click(); await until(() => f.subject.value === "Re: Correo 24"); ok($("#compose-title").textContent === "Reply", "título");
      await fetch("/api/sync", { method: "POST" }); await until(async () => (await fetch("/api/messages?role=drafts&account=1").then((r) => r.json())).some((m) => m.subject === "Primero"), "borrador del primero");
      f.subject.focus(); key("e"); ok(title() === "Correo 24", "atajo mientras se escribe"); $("#compose-min").click(); ok(!seen(f.subject), "minimizar"); $("#compose-min").click(); $("#compose-send").click(); await until(() => $("#toast-text").textContent === "Message sent"); ok(!$("#compose-dialog").open, "cerrado");""")
    remote("FAIL MOVE"); remote("FAIL COPY")
    test("si el servidor rechaza, el mensaje vuelve y se avisa", """row("Correo 23").click(); await until(() => title() === "Correo 23"); key("Delete", {}, document.body); ok(!row("Correo 23")); document.dispatchEvent(new Event("x")); key("j", {}, document.body);
      await fetch("/menu/quit", { method: "POST" }); await until(() => row("Correo 23"), "vuelve"); ok(/could not/.test($("#toast-text").textContent), "aviso: " + $("#toast-text").textContent);""")
    remote("OK MOVE"); remote("OK COPY")
    os.rename(T + "/secret_2", T + "/s2")
    test("el fallo de una cuenta se ve en la lista", """$("#sync").click(); await until(() => !$("#sync-error").hidden, "error"); ok(/^Personal could not sync: password/.test($("#sync-error span").textContent), $("#sync-error span").textContent);""")
    os.rename(T + "/s2", T + "/secret_2")
    test("Reintentar lo quita", """btn("Retry", $("#sync-error")).click(); await until(() => $("#sync-error").hidden);""")
    test("todo lo pulsable recibe foco y tiene nombre", """const bad = $$("button, a[href], input, select, textarea").filter((e) => seen(e) && !(e.getAttribute("aria-label") || e.textContent.trim() || e.title || e.labels?.length)); ok(!bad.length, bad.map((e) => e.outerHTML.slice(0, 90)).join());
      ok(!$$("#nav a, #messages a").length, "enlaces sin href"); $$("dialog").forEach((d) => ok($("#" + d.getAttribute("aria-labelledby")), d.id));""")
    test("idiomas, tema claro y tamaño de texto", """for (const [c, w] of [["es", "Entrada"], ["it", "Posta in arrivo"], ["fr", "Boîte de réception"], ["de", "Posteingang"]]) { $("#pref-lang").value = c; $("#pref-lang").dispatchEvent(new Event("change")); ok($("#list-title").textContent === w && document.documentElement.lang === c, c);
        ok($("#folders").scrollWidth <= 221 && $(".list-head").scrollWidth <= $(".list-head").clientWidth + 1, "desborda en " + c); $("#app-settings").click(); const f = $("#app-settings-form"); ok(f.scrollWidth <= f.clientWidth + 1, "ajustes desbordan en " + c); $("#app-settings-dialog").close(); }
      $("#pref-theme").value = "light"; $("#pref-theme").dispatchEvent(new Event("change")); ok(getComputedStyle($("#list")).backgroundColor === "rgb(251, 249, 244)", "claro");
      $("#pref-text").value = "18"; $("#pref-text").dispatchEvent(new Event("change")); ok(getComputedStyle(document.body).fontSize === "18px", "tamaño"); ok($(".list-head").scrollWidth <= $(".list-head").clientWidth + 1, "desborda a 18px");
      row("Con imagen").click(); await until(() => $("#reader iframe")); ok(!/invert/.test($("#reader iframe").srcdoc), "correo invertido en claro"); await sleep(300);""")
    CONTRAST = """const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; }, root = getComputedStyle(document.documentElement);
      const P = (n) => { const s = document.createElement("i"); s.style.color = `var(${n})`; document.body.append(s); const c = getComputedStyle(s).color.match(/[\\d.]+/g).map(Number); s.remove(); return c; };
      const over = (f, b) => [0, 1, 2].map((i) => f[i] * (f[3] ?? 1) + b[i] * (1 - (f[3] ?? 1))), cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
      const need = (n, f, b, min) => { const r = cr(over(P(f), b), b); ok(r >= min, `${n}: ${f} ${r.toFixed(2)} < ${min}`); };
      for (const bg of ["--list-bg", "--reader-bg", "--side", "--surface"]) { const b = P(bg); for (const f of ["--fg", "--muted", "--accent-text", "--danger", "--ok", "--warn"]) need(bg, f, b, 4.5); need(bg, "--ctl-line", b, 3); const s = over(P("--sel"), b); need(bg + "+sel", "--fg", s, 4.5); need(bg + "+sel", "--muted", s, 4.5); }
      need("botón", "--accent-fg", P("--accent"), 4.5); need("botón:hover", "--accent-fg", P("--accent-hover"), 4.5);"""
    GLASS = """document.documentElement.classList.add("glass"); const g = root.getPropertyValue("--glass-rgb").split(",").map(Number); for (const back of [[255, 255, 255], [0, 0, 0]]) { const b = over([...g, .75], back); need("cristal sobre " + back[0], "--fg", b, 4.5); need("cristal sobre " + back[0], "--muted", b, 4.5); } document.documentElement.classList.remove("glass");"""
    test("contraste del tema claro", CONTRAST); test("contraste del cristal claro", CONTRAST + GLASS)
    load()
    test("las preferencias se conservan", """await until(() => document.documentElement.lang === "de" && document.documentElement.dataset.theme === "light" && row("Correo 31")); for (const [i, v] of [["#pref-theme", "dark"], ["#pref-text", "14"], ["#pref-lang", "es"]]) { $(i).value = v; $(i).dispatchEvent(new Event("change")); }""")
    test("contraste del tema oscuro", CONTRAST); test("contraste del cristal oscuro", CONTRAST + GLASS)
    test("barra plegada a iconos", """$("#rail-btn").click(); ok($("#folders").offsetWidth === 60, "ancho " + $("#folders").offsetWidth); ok($("#nav .item .icon").getClientRects().length && !seen($("#nav .name")), "iconos"); ok($("#folders").scrollWidth <= 61, "desborda"); $("#rail-btn").click(); ok($("#folders").offsetWidth === 220, "vuelve");""")
    for w in (853, 1000):   # 1280 con escala 1,5
        css(w, 600)
        test(f"a {w} px nada desborda, con y sin plegar", """const fits = () => { for (const s of ["#app", "#panes", ".list-head", "#reader-pane", "#reader header"]) { const e = $(s); ok(e.scrollWidth <= e.clientWidth + 1, s + " desborda " + e.scrollWidth + ">" + e.clientWidth); } };
          await until(() => row("Correo 31")); row("Correo 31").click(); await until(() => title() === "Correo 31"); fits(); $("#rail-btn").click(); fits(); $("#rail-btn").click(); await sleep(200);""")
    call("/api/pref", key="sidebar", value="auto"); load()
    test("la barra se pliega sola en ventanas medianas", """await until(() => row("Correo 31") && document.documentElement.classList.contains("rail"));""")
    css(360, 720)
    test("ventana estrecha: cajón cerrado sin foco, abre, y Esc lo cierra", """await until(() => innerWidth <= 820, "ancho " + innerWidth); await sleep(300); ok(!seen($("#new-mail")), "cajón enfocable"); ok(seen($("#menu-btn")) && seen($("#new-mail-narrow")), "botones"); ok(document.documentElement.scrollWidth <= innerWidth, "desborda");
      $("#menu-btn").click(); await until(() => seen($("#new-mail"))); ok($("#folders").contains(document.activeElement) && $("#panes").inert, "foco"); key("Escape"); await sleep(300); ok(!seen($("#new-mail")) && document.activeElement === $("#menu-btn"), "cierre");
      await until(() => row("Correo 31")); row("Correo 31").click(); await until(() => title() === "Correo 31"); ok(!seen($("#list")) && $("#reader header").scrollWidth <= innerWidth, "lector"); $(".reader-back").click(); ok(seen($("#list")) && !title(), "volver"); ok(window.luxBack() === false, "atrás");""")
    sys.exit(failed)
finally:
    for p in procs: p.kill()
    shutil.rmtree(T, ignore_errors=True)
