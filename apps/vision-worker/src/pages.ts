/* eslint-disable */
// Server-rendered pages (no build step). All dynamic values are escaped client-side.

const BASE_CSS = `
:root{
  --bg:#f4f6fa;--panel:#ffffff;--panel2:#f8fafc;--ink:#0f172a;--muted:#64748b;--line:#e2e8f0;
  --brand:#2563eb;--brand-ink:#ffffff;--ok:#16a34a;--warn:#d97706;--bad:#dc2626;--chip:#eef2ff;
  --plate-bg:#ffffff;--plate-ink:#111827;--plate-band:#1e40af;--shadow:0 1px 2px rgba(15,23,42,.06),0 4px 16px rgba(15,23,42,.05);
}
@media (prefers-color-scheme: dark){
  :root{--bg:#0b1020;--panel:#121a2e;--panel2:#0f1628;--ink:#e5e9f2;--muted:#94a3b8;--line:#1f2a44;
  --brand:#60a5fa;--brand-ink:#0b1020;--chip:#1b2540;--shadow:0 1px 2px rgba(0,0,0,.4)}
}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,Inter,sans-serif}
a{color:var(--brand)}
button,input,select{font:inherit}
.btn{appearance:none;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:10px;padding:8px 12px;cursor:pointer;font-weight:600}
.btn:hover{border-color:var(--brand)}
.btn.primary{background:var(--brand);color:var(--brand-ink);border-color:transparent}
.btn.danger{color:var(--bad)}
.btn:disabled{opacity:.45;cursor:default}
input,select{border:1px solid var(--line);background:var(--panel2);color:var(--ink);border-radius:10px;padding:8px 10px;min-width:0}
.plate{display:inline-flex;align-items:stretch;border:2px solid var(--plate-ink);border-radius:6px;background:var(--plate-bg);color:var(--plate-ink);
  font:700 18px/1 ui-monospace,"SF Mono",Menlo,Consolas,monospace;letter-spacing:.08em;overflow:hidden}
.plate i{background:var(--plate-band);width:10px}
.plate span{padding:5px 9px}
.muted{color:var(--muted)}
.chip{display:inline-block;padding:2px 8px;border-radius:999px;background:var(--chip);font-size:12px;font-weight:600}
.dot{width:9px;height:9px;border-radius:50%;display:inline-block;background:var(--muted)}
.dot.on{background:var(--ok);box-shadow:0 0 0 4px color-mix(in srgb,var(--ok) 25%,transparent)}
`;

export function dashboardHtml(origin: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CooWeb Vision · En vivo</title>
<meta name="description" content="Lectura de matrículas y visión IA en tiempo real con Cloudflare Workers AI y Durable Objects">
<style>${BASE_CSS}
header{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.wrap{max-width:1360px;margin:0 auto;padding:0 16px}
.top{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:12px 0;flex-wrap:wrap}
.brand{display:flex;gap:10px;align-items:center}
.logo{width:34px;height:34px;border-radius:10px;background:linear-gradient(135deg,#2563eb,#7c3aed);display:grid;place-items:center;color:#fff;font-weight:800}
h1{font-size:18px;margin:0}
.sub{font-size:12.5px;color:var(--muted)}
.status{display:flex;gap:8px;align-items:center;font-size:13px;color:var(--muted)}
.kpis{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin:16px 0}
.kpi{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:12px 14px;box-shadow:var(--shadow)}
.kpi b{display:block;font-size:24px;font-variant-numeric:tabular-nums}
.kpi small{color:var(--muted);font-size:12px}
.grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:16px;align-items:start;padding-bottom:40px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);overflow:hidden;margin-bottom:16px}
.card h2{font-size:14px;margin:0;padding:12px 14px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;gap:8px}
.card .body{padding:12px 14px}
.live{position:relative;background:#000;aspect-ratio:16/9;display:grid;place-items:center}
.live img{width:100%;height:100%;object-fit:contain}
.live .ov{position:absolute;left:10px;bottom:10px;right:10px;display:flex;gap:6px;flex-wrap:wrap}
.live .ov .chip{background:rgba(0,0,0,.6);color:#fff}
.empty{color:var(--muted);padding:18px;text-align:center;font-size:14px}
.ev{display:grid;grid-template-columns:96px minmax(0,1fr) auto;gap:12px;padding:10px 14px;border-top:1px solid var(--line);align-items:center}
.ev:first-child{border-top:0}
.ev img{width:96px;height:64px;object-fit:cover;border-radius:8px;background:#000}
.ev.alert{background:color-mix(in srgb,var(--bad) 9%,transparent)}
.ev .t{font-size:12px;color:var(--muted)}
.ev .s{font-size:13.5px;overflow-wrap:anywhere}
.new{animation:flash 1.4s ease}
@keyframes flash{from{background:color-mix(in srgb,var(--brand) 22%,transparent)}to{background:transparent}}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{padding:7px 8px;border-top:1px solid var(--line);text-align:left;vertical-align:middle}
th{color:var(--muted);font-weight:600;font-size:12px;border-top:0}
td.num{font-variant-numeric:tabular-nums;text-align:right}
.st-delivered{color:var(--ok);font-weight:700}.st-failed{color:var(--bad);font-weight:700}.st-retrying,.st-pending{color:var(--warn);font-weight:700}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.row > input{flex:1 1 140px}
.scroll{max-height:340px;overflow:auto}
.apk{display:flex;gap:14px;align-items:center;flex-wrap:wrap}
#qr{background:#fff;padding:8px;border-radius:10px;line-height:0}
.foot{font-size:12px;color:var(--muted);padding:6px 0 30px}
code{font-size:12px;background:var(--panel2);border:1px solid var(--line);padding:1px 5px;border-radius:6px}
@media (max-width:1000px){.kpis{grid-template-columns:repeat(3,minmax(0,1fr))}.grid{grid-template-columns:minmax(0,1fr)}}
@media (max-width:520px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.ev{grid-template-columns:72px minmax(0,1fr)}.ev img{width:72px;height:52px}.ev .act{grid-column:2}}
</style></head><body>
<header><div class="wrap top">
  <div class="brand"><div class="logo">C</div><div><h1>CooWeb Vision</h1>
  <div class="sub">Matrículas y visión IA en vivo · Gafas Meta / móvil → Workers AI → Durable Object → Webhooks</div></div></div>
  <div class="status"><span id="dot" class="dot"></span><span id="conn">Conectando…</span> · <span id="viewers">0</span> viendo
  <label class="chip" style="cursor:pointer"><input type="checkbox" id="autovoice" style="margin:0 4px 0 0;vertical-align:-2px">Voz automática</label></div>
</div></header>
<main class="wrap">
  <section class="kpis" id="kpis"></section>
  <div class="grid">
    <div>
      <div class="card"><h2>Cámara en vivo <span class="muted" id="liveMeta" style="font-weight:500"></span></h2>
        <div class="live" id="live"><div class="empty">Esperando el primer frame de las gafas o del móvil…</div></div></div>
      <div class="card"><h2>Detecciones <span class="muted" style="font-weight:500">más recientes primero</span></h2>
        <div id="events"><div class="empty">Aún no hay detecciones.</div></div></div>
    </div>
    <div>
      <div class="card"><h2>Matrículas registradas <span class="chip" id="platesCount">0</span></h2>
        <div class="scroll"><table><thead><tr><th>Matrícula</th><th>Vehículo</th><th class="num">Veces</th><th>Última</th></tr></thead><tbody id="plates"></tbody></table></div></div>
      <div class="card"><h2>Lista de vigilancia</h2><div class="body">
        <div class="row"><input id="wPlate" placeholder="Matrícula (p. ej. 4821KLM)"><input id="wReason" placeholder="Motivo (opcional)"><button class="btn" id="wAdd">Añadir</button></div>
        <div id="watch" style="margin-top:10px"></div></div></div>
      <div class="card"><h2>Webhooks enviados <span class="muted" style="font-weight:500">firmados HMAC-SHA256 · reintentos con alarmas del DO</span></h2>
        <div class="scroll"><table><thead><tr><th>Evento</th><th>Destino</th><th>Estado</th><th class="num">Int.</th><th class="num">ms</th></tr></thead><tbody id="hooks"></tbody></table></div></div>
      <div class="card"><h2>Webhooks recibidos <span class="muted" style="font-weight:500">/hooks/inbox</span></h2>
        <div class="scroll"><table><thead><tr><th>Hora</th><th>Evento</th><th>Firma</th></tr></thead><tbody id="inbox"></tbody></table></div></div>
      <div class="card"><h2>Probar sin gafas</h2><div class="body">
        <p class="muted" style="margin-top:0">Sube una foto o abre el escáner web con la cámara del móvil. Necesitas la clave de acceso.</p>
        <div class="row"><input id="key" type="password" placeholder="Clave de acceso" autocomplete="off"><button class="btn" id="saveKey">Guardar</button></div>
        <div class="row" style="margin-top:8px"><select id="mode"><option value="placas">Matrículas</option><option value="texto">Texto (OCR)</option><option value="escena">Escena (accesibilidad)</option><option value="epp">Seguridad (EPP)</option></select>
          <input id="file" type="file" accept="image/*" capture="environment"><button class="btn primary" id="send">Analizar</button></div>
        <div id="testOut" class="muted" style="margin-top:8px;font-size:13px"></div>
        <div class="row" style="margin-top:10px"><a class="btn" id="scanLink" href="/scan">Abrir escáner web ↗</a></div>
      </div></div>
      <div class="card"><h2>Webhook externo</h2><div class="body">
        <p class="muted" style="margin-top:0">Además del inbox interno, envía cada detección a tu URL (n8n, Make, webhook.site…).</p>
        <div class="row"><input id="hookUrl" placeholder="https://…"><button class="btn" id="saveHook">Guardar</button></div>
        <div id="hookList" class="muted" style="margin-top:6px;font-size:13px"></div>
      </div></div>
      <div class="card"><h2>App Android</h2><div class="body apk">
        <div id="qr"></div><div><div id="apkInfo" class="muted">Buscando el último APK…</div>
        <div class="row" style="margin-top:8px"><a class="btn primary" id="apkBtn" href="/apk">Descargar APK</a></div></div>
      </div></div>
      <div class="card"><h2>Durable Object</h2><div class="body" id="doInfo" style="font-size:13px"></div></div>
    </div>
  </div>
  <div class="foot">CooWeb · Cloudflare Workers AI (visión: Mistral Small 3.1, voz: Deepgram Aura 2 ES) · Durable Objects SQLite · R2</div>
</main>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>
<script>
const ORIGIN = location.origin;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const ago = (ts) => { const s = Math.max(0, Math.round((Date.now() - ts) / 1000)); if (s < 60) return s + " s"; if (s < 3600) return Math.round(s/60) + " min"; return new Date(ts).toLocaleString("es-ES",{hour:"2-digit",minute:"2-digit",day:"2-digit",month:"short"}); };
const hhmm = (ts) => new Date(ts).toLocaleTimeString("es-ES");
const MODE = {placas:"Matrículas",texto:"Texto",escena:"Escena",epp:"Seguridad"};
const SRC = {glasses:"Gafas Meta",phone:"Móvil",web:"Navegador",test:"Prueba"};
const state = {stats:{},events:[],plates:[],watchlist:[],webhooks:[],inbox:[],live:[],webhookUrls:[]};
let key = ""; try { key = localStorage.getItem("cv_key") || ""; } catch {}
const hashKey = new URLSearchParams(location.hash.slice(1)).get("k"); if (hashKey) { key = hashKey; try { localStorage.setItem("cv_key", key); } catch {} history.replaceState(null, "", location.pathname); }
$("key").value = key;
function plate(p){ return '<span class="plate"><i></i><span>' + esc(p) + '</span></span>'; }
function renderKpis(){ const s = state.stats || {};
  const k = [["Frames analizados", s.frames ?? 0],["Matrículas únicas", s.uniquePlates ?? 0],["Alertas", s.alerts ?? 0],["Latencia IA media", (s.avgAiLatencyMs ?? 0) + " ms"],["Webhooks OK / fallo", (s.webhooksOk ?? 0) + " / " + (s.webhooksFailed ?? 0)],["Webhooks recibidos", s.inbox ?? 0]];
  $("kpis").innerHTML = k.map(([l,v]) => '<div class="kpi"><small>' + l + '</small><b>' + esc(v) + '</b></div>').join("");
  $("viewers").textContent = s.viewers ?? 0; }
function renderLive(){ const l = state.live[0]; if (!l) return;
  $("live").innerHTML = '<img alt="Último frame" src="' + ORIGIN + '/media/' + esc(l.image_key) + '"><div class="ov"><span class="chip">' + esc(SRC[l.source] || l.source) + '</span><span class="chip">' + esc(l.device) + '</span><span class="chip">' + esc(MODE[l.mode] || l.mode) + '</span><span class="chip">IA ' + esc(l.latency_ms) + ' ms</span></div>';
  $("liveMeta").textContent = "hace " + ago(l.ts); }
function evRow(e, isNew){ const val = e.kind === "plate" ? plate(e.value) : '<span class="chip">' + esc(MODE[e.mode] || e.mode) + '</span>';
  const conf = e.confidence != null ? ' · ' + Math.round(e.confidence * 100) + '%' : '';
  return '<div class="ev' + (e.alert ? ' alert' : '') + (isNew ? ' new' : '') + '">' + (e.image_key ? '<img loading="lazy" alt="" src="' + ORIGIN + '/media/' + esc(e.image_key) + '">' : '<div></div>') +
    '<div><div>' + val + (e.alert ? ' <span class="chip" style="background:var(--bad);color:#fff">ALERTA</span>' : '') + '</div><div class="s">' + esc(e.kind === "plate" ? e.summary : e.kind === "texto" && e.value ? "«" + e.value.slice(0, 220) + "»" : (e.summary || e.value)) + '</div>' +
    '<div class="t">' + hhmm(e.ts) + ' · ' + esc(SRC[e.source] || e.source) + ' · ' + esc(e.device) + conf + ' · ' + esc(e.latency_ms) + ' ms</div></div>' +
    '<div class="act">' + (e.speech ? '<button class="btn" data-say="' + esc(e.id) + '" title="' + esc(e.speech) + '">▶ Voz</button>' : '') + '</div></div>'; }
function renderEvents(newId){ $("events").innerHTML = state.events.length ? state.events.slice(0, 40).map((e) => evRow(e, e.id === newId)).join("") : '<div class="empty">Aún no hay detecciones.</div>'; }
function renderPlates(){ const w = new Set(state.watchlist.map((x) => x.plate)); $("platesCount").textContent = state.plates.length;
  $("plates").innerHTML = state.plates.map((p) => '<tr><td>' + plate(p.plate) + (w.has(p.plate) ? ' ⚠️' : '') + '</td><td class="muted">' + esc(p.vehicle || "—") + '</td><td class="num">' + p.count + '</td><td class="muted">' + ago(p.last_ts) + '</td></tr>').join("") || '<tr><td colspan="4" class="muted">Sin matrículas todavía.</td></tr>'; }
function renderWatch(){ $("watch").innerHTML = state.watchlist.length ? state.watchlist.map((w) => '<div class="row" style="justify-content:space-between;padding:4px 0">' + plate(w.plate) + '<span class="muted" style="flex:1">' + esc(w.reason || "") + '</span><button class="btn danger" data-unwatch="' + esc(w.plate) + '">Quitar</button></div>').join("") : '<div class="muted">Vacía. Añade una matrícula para recibir alertas de voz y el webhook <code>plate.watchlist_hit</code>.</div>'; }
function host(u){ if (u.startsWith("internal://")) return "inbox interno"; try { return new URL(u).host; } catch { return u; } }
function renderHooks(){ $("hooks").innerHTML = state.webhooks.map((w) => '<tr><td><code>' + esc(w.event_type) + '</code></td><td class="muted">' + esc(host(w.url)) + '</td><td class="st-' + esc(w.status) + '">' + esc(w.status) + (w.http_status ? ' ' + w.http_status : '') + '</td><td class="num">' + w.attempts + '</td><td class="num">' + (w.duration_ms ?? "") + '</td></tr>').join("") || '<tr><td colspan="5" class="muted">Sin envíos todavía.</td></tr>'; }
function renderInbox(){ $("inbox").innerHTML = state.inbox.map((i) => '<tr><td class="muted">' + hhmm(i.ts) + '</td><td><code>' + esc(i.event_type) + '</code></td><td>' + (i.signature_ok ? '<span class="st-delivered">✓ válida</span>' : '<span class="st-failed">✗ inválida</span>') + '</td></tr>').join("") || '<tr><td colspan="3" class="muted">Nada recibido todavía.</td></tr>'; }
function renderConfig(){ $("hookList").innerHTML = state.webhookUrls.length ? "Activos: " + state.webhookUrls.map((u) => '<code>' + esc(u) + '</code>').join(" ") : "Solo inbox interno."; }
function renderDo(){ const d = state.durableObject || {}; $("doInfo").innerHTML = 'Clase <code>VisionHub</code> · nombre <code>' + esc(d.name || "main") + '</code> · almacenamiento <code>' + esc(d.storage || "SQLite") + '</code><br><span class="muted">id ' + esc(d.id || "") + '</span><br>Conexiones WebSocket (hibernación): <b>' + (state.stats.viewers ?? 0) + '</b> · Webhooks pendientes: <b>' + (state.stats.webhooksPending ?? 0) + '</b>'; }
function renderAll(){ renderKpis(); renderLive(); renderEvents(); renderPlates(); renderWatch(); renderHooks(); renderInbox(); renderConfig(); renderDo(); }
const audio = new Audio();
function say(id){ audio.src = ORIGIN + "/api/tts/event/" + encodeURIComponent(id); audio.play().catch(() => {}); }
document.addEventListener("click", async (e) => { const t = e.target.closest("[data-say],[data-unwatch]"); if (!t) return;
  if (t.dataset.say) say(t.dataset.say);
  if (t.dataset.unwatch) { await api("DELETE", "/api/watchlist?plate=" + encodeURIComponent(t.dataset.unwatch)); } });
async function api(method, path, body, isForm){ const r = await fetch(ORIGIN + path, { method, headers: Object.assign({"x-api-key": key}, isForm || !body ? {} : {"content-type":"application/json"}), body: isForm ? body : body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) { alert(j.error || ("Error " + r.status)); throw new Error(j.error); } return j; }
$("saveKey").onclick = async () => { key = $("key").value.trim(); try { localStorage.setItem("cv_key", key); } catch {} try { await api("POST", "/api/auth/check", {}); $("testOut").textContent = "Clave correcta ✓"; } catch {} updateScanLink(); };
function updateScanLink(){ $("scanLink").href = "/scan" + (key ? "#k=" + encodeURIComponent(key) : ""); }
updateScanLink();
$("wAdd").onclick = async () => { const p = $("wPlate").value.trim(); if (!p) return; await api("POST", "/api/watchlist", {plate: p, reason: $("wReason").value.trim()}); $("wPlate").value = ""; $("wReason").value = ""; };
$("saveHook").onclick = async () => { const u = $("hookUrl").value.trim(); const j = await api("POST", "/api/config", {webhookUrls: u ? [u] : []}); state.webhookUrls = j.webhookUrls; renderConfig(); };
$("send").onclick = async () => { const f = $("file").files[0]; if (!f) { alert("Elige una imagen"); return; }
  const fd = new FormData(); fd.append("frame", f); fd.append("mode", $("mode").value); fd.append("source", "test"); fd.append("device", "panel-web");
  $("testOut").textContent = "Analizando con Workers AI…"; const j = await api("POST", "/api/frame", fd, true);
  $("testOut").innerHTML = esc(j.summary) + " · " + j.aiLatencyMs + " ms" + (j.plates && j.plates.length ? " · " + j.plates.map((p) => plate(p.text)).join(" ") : "") + (j.speech ? '<br>🔊 ' + esc(j.speech) : ""); if (j.audioUrl) { audio.src = j.audioUrl; audio.play().catch(() => {}); } };
let ws, retry = 0;
function connect(){ ws = new WebSocket(ORIGIN.replace(/^http/, "ws") + "/ws");
  ws.onopen = () => { retry = 0; $("dot").classList.add("on"); $("conn").textContent = "En vivo"; };
  ws.onclose = () => { $("dot").classList.remove("on"); $("conn").textContent = "Reconectando…"; setTimeout(connect, Math.min(10000, 800 * 2 ** retry++)); };
  ws.onmessage = (m) => { const msg = JSON.parse(m.data);
    if (msg.type === "hello") { Object.assign(state, msg); renderAll(); }
    else if (msg.type === "frame") { state.stats = msg.stats; const i = state.live.findIndex((l) => l.device === msg.device); const l = {device: msg.device, source: msg.source, mode: msg.mode, ts: msg.ts, image_key: msg.imageKey, latency_ms: msg.latencyMs};
      if (i >= 0) state.live.splice(i, 1); state.live.unshift(l); renderLive(); renderKpis(); renderDo(); }
    else if (msg.type === "event") { state.events.unshift(msg.event); renderEvents(msg.event.id); ws.send("snapshot"); if ($("autovoice").checked && msg.event.speech) say(msg.event.id); }
    else if (msg.type === "plate_seen") { const p = state.plates.find((x) => x.plate === msg.plate); if (p) { p.count++; p.last_ts = msg.ts; renderPlates(); } }
    else if (msg.type === "webhook") { state.stats = msg.stats; const i = state.webhooks.findIndex((w) => w.id === msg.webhook.id); if (i >= 0) state.webhooks[i] = msg.webhook; else state.webhooks.unshift(msg.webhook); renderHooks(); renderKpis(); renderDo(); }
    else if (msg.type === "inbox") { state.inbox.unshift(msg.item); state.inbox = state.inbox.slice(0, 15); state.stats.inbox = (state.stats.inbox || 0) + 1; renderInbox(); renderKpis(); }
    else if (msg.type === "watchlist") { state.watchlist = msg.watchlist; renderWatch(); renderPlates(); }
    else if (msg.type === "config") { state.webhookUrls = msg.webhookUrls; renderConfig(); }
    else if (msg.type === "viewers") { state.stats.viewers = msg.viewers; renderKpis(); renderDo(); }
    else if (msg.type === "reset") { ws.send("snapshot"); } }; }
connect();
setInterval(() => { renderLive(); renderPlates(); }, 15000);
fetch(ORIGIN + "/api/apk").then((r) => r.json()).then((j) => { const a = j.latest; const url = a ? a.url : ORIGIN + "/apk";
  try { new QRCode($("qr"), {text: url, width: 116, height: 116}); } catch {}
  $("apkInfo").innerHTML = a ? "Versión " + esc(a.version || "") + " · " + (a.size / 1048576).toFixed(1) + " MB · " + new Date(a.uploaded).toLocaleString("es-ES") + (j.glasses ? '<br><a href="' + esc(j.glasses.url) + '">Versión con gafas Meta</a>' : "") : "El APK se publicará aquí al terminar la build de EAS."; }).catch(() => {});
</script></body></html>`;
}

export function scanHtml(origin: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>CooWeb Vision · Escáner</title>
<style>${BASE_CSS}
body{min-height:100svh;display:flex;flex-direction:column}
.cam{position:relative;background:#000;flex:1 1 auto;min-height:48svh;display:grid;place-items:center;overflow:hidden}
video{width:100%;height:100%;object-fit:cover;position:absolute;inset:0}
.hud{position:absolute;top:12px;left:12px;right:12px;display:flex;justify-content:space-between;gap:8px}
.hud .chip{background:rgba(0,0,0,.55);color:#fff}
.res{position:absolute;left:12px;right:12px;bottom:12px;background:rgba(0,0,0,.62);color:#fff;border-radius:14px;padding:10px 12px;font-size:15px;min-height:46px}
.panel{padding:12px 16px calc(14px + env(safe-area-inset-bottom));display:grid;gap:10px;background:var(--panel);border-top:1px solid var(--line)}
.modes{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.modes button.active{background:var(--brand);color:var(--brand-ink);border-color:transparent}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.row>*{flex:1 1 auto}
#go{font-size:17px;padding:12px}
</style></head><body>
<div class="cam"><video id="v" playsinline muted autoplay></video>
  <div class="hud"><span class="chip" id="st">Cámara apagada</span><span class="chip" id="lat"></span></div>
  <div class="res" id="res">Pulsa «Empezar» para enviar frames a Workers AI.</div></div>
<div class="panel">
  <div class="modes" id="modes"><button class="btn active" data-m="placas">Matrículas</button><button class="btn" data-m="texto">Texto</button><button class="btn" data-m="escena">Escena</button><button class="btn" data-m="epp">EPP</button></div>
  <div class="row"><select id="every"><option value="2000">Cada 2 s</option><option value="3000" selected>Cada 3 s</option><option value="5000">Cada 5 s</option></select>
    <select id="voice"><option value="device">Voz del navegador</option><option value="ai">Voz IA (Aura ES)</option><option value="off">Sin voz</option></select></div>
  <div class="row"><input id="key" type="password" placeholder="Clave de acceso" autocomplete="off"></div>
  <button class="btn primary" id="go">Empezar</button>
  <a href="/" class="muted" style="text-align:center;font-size:13px">Ver panel en vivo →</a>
</div>
<canvas id="c" hidden></canvas>
<script>
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let key = ""; try { key = localStorage.getItem("cv_key") || ""; } catch {}
const hk = new URLSearchParams(location.hash.slice(1)).get("k"); if (hk) { key = hk; try { localStorage.setItem("cv_key", key); } catch {} history.replaceState(null, "", location.pathname); }
$("key").value = key; $("key").onchange = () => { key = $("key").value.trim(); try { localStorage.setItem("cv_key", key); } catch {} };
let device = ""; try { device = localStorage.getItem("cv_dev") || ""; } catch {} if (!device) { device = "web-" + Math.random().toString(36).slice(2, 6); try { localStorage.setItem("cv_dev", device); } catch {} }
let mode = "placas", running = false, timer = null, busy = false, stream = null;
$("modes").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; mode = b.dataset.m; [...$("modes").children].forEach((x) => x.classList.toggle("active", x === b)); };
const audio = new Audio();
function speak(text, url){ const v = $("voice").value; if (v === "off" || !text) return;
  if (v === "ai" && url) { audio.src = url; audio.play().catch(() => {}); return; }
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = "es-ES"; u.rate = 1.05; speechSynthesis.speak(u); } catch {} }
async function start(){ if (!key) { alert("Introduce la clave de acceso"); return; }
  stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: "environment"}, width: {ideal: 1280}, height: {ideal: 720}}, audio: false});
  $("v").srcObject = stream; running = true; $("go").textContent = "Detener"; $("st").textContent = "● Escaneando · " + device; speak("Escáner iniciado"); tick(); }
function stop(){ running = false; clearTimeout(timer); if (stream) stream.getTracks().forEach((t) => t.stop()); $("go").textContent = "Empezar"; $("st").textContent = "Cámara apagada"; }
$("go").onclick = () => running ? stop() : start().catch((e) => alert("No se pudo abrir la cámara: " + e.message));
async function tick(){ if (!running) return; timer = setTimeout(tick, Number($("every").value)); if (busy) return; busy = true;
  try { const v = $("v"), c = $("c"); if (!v.videoWidth || v.readyState < 2) return; const w = Math.min(1024, v.videoWidth || 1024); const h = Math.round(w * (v.videoHeight || 576) / (v.videoWidth || 1024));
    c.width = w; c.height = h; c.getContext("2d").drawImage(v, 0, 0, w, h); const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.72));
    const fd = new FormData(); fd.append("frame", blob, "frame.jpg"); fd.append("mode", mode); fd.append("source", "web"); fd.append("device", device);
    const t0 = performance.now(); const r = await fetch("/api/frame", {method: "POST", headers: {"x-api-key": key}, body: fd}); const j = await r.json();
    $("lat").textContent = Math.round(performance.now() - t0) + " ms";
    if (!r.ok) { $("res").textContent = j.error || "Error"; if (r.status === 401) stop(); return; }
    const plates = (j.plates || []).map((p) => '<span class="plate"><i></i><span>' + esc(p.text) + '</span></span>').join(" ");
    $("res").innerHTML = (plates ? plates + "<br>" : "") + esc(j.summary || "") + (j.repeats && j.repeats.length && mode === "placas" ? ' <span class="muted">(ya registrada)</span>' : "");
    if (j.speech) speak(j.speech, j.audioUrl); if (navigator.vibrate && j.alerts && j.alerts.length) navigator.vibrate([200, 100, 200]);
  } catch (e) { $("res").textContent = "Error de red: " + e.message; } finally { busy = false; } }
</script></body></html>`;
}
