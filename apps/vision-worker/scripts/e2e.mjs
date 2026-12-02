#!/usr/bin/env node
// End-to-end check of the deployed Worker:
//   frame → Workers AI → Durable Object → signed webhook → inbox (signature verified) → WebSocket → TTS
// Usage: VISION_URL=https://… VISION_KEY=… node scripts/e2e.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.VISION_URL ?? "https://cooweb-vision.lc-45e.workers.dev";
const KEY = process.env.VISION_KEY;
if (!KEY) throw new Error("Set VISION_KEY");
const here = dirname(fileURLToPath(import.meta.url));
const results = [];
const check = (name, ok, info = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "✅" : "❌"} ${name}${info ? " — " + info : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function frame(file, mode, device = "e2e-bot") {
  const fd = new FormData();
  fd.append(
    "frame",
    new Blob([readFileSync(join(here, "fixtures", file))], { type: "image/jpeg" }),
    file
  );
  fd.append("mode", mode);
  fd.append("source", "test");
  fd.append("device", device);
  const r = await fetch(`${BASE}/api/frame`, {
    method: "POST",
    headers: { "x-api-key": KEY },
    body: fd,
  });
  return { status: r.status, body: await r.json() };
}

// 0) auth is enforced
{
  const r = await fetch(`${BASE}/api/frame`, { method: "POST", body: "x" });
  check("Rechaza frames sin clave (401)", r.status === 401);
}

// 1) WebSocket live channel
const wsEvents = [];
const ws = new WebSocket(BASE.replace(/^http/, "ws") + "/ws");
ws.onmessage = (m) => wsEvents.push(JSON.parse(m.data));
await new Promise((res, rej) => {
  ws.onopen = res;
  ws.onerror = rej;
});
await sleep(400);
check(
  "WebSocket del Durable Object envía snapshot",
  wsEvents.some((e) => e.type === "hello")
);

// 2) reset for a clean run
await fetch(`${BASE}/api/reset`, { method: "POST", headers: { "x-api-key": KEY } });

// 3) plate read
const p1 = await frame("plate1.jpg", "placas");
const plate1 = p1.body.plates?.[0]?.text;
check(
  "Workers AI lee la matrícula de plate1.jpg",
  plate1 === "4821KLM",
  `${plate1} · IA ${p1.body.aiLatencyMs} ms · ${p1.body.model}`
);
check(
  "Devuelve frase para TTS",
  typeof p1.body.speech === "string" && p1.body.speech.length > 5,
  p1.body.speech
);

// 4) dedupe: same plate again → repeat, no new event
const p1b = await frame("plate1.jpg", "placas");
check(
  "Durable Object deduplica la misma matrícula",
  p1b.body.repeats?.includes("4821KLM") && p1b.body.events.length === 0
);

// 5) watchlist hit
await fetch(`${BASE}/api/watchlist`, {
  method: "POST",
  headers: { "x-api-key": KEY, "content-type": "application/json" },
  body: JSON.stringify({ plate: "ABC123", reason: "vehículo reportado" }),
});
const p2 = await frame("plate2.jpg", "placas");
check("Alerta por lista de vigilancia", p2.body.alerts?.includes("ABC123"), p2.body.speech);

// 6) TTS audio
if (p2.body.audioUrl) {
  const a = await fetch(p2.body.audioUrl);
  const buf = new Uint8Array(await a.arrayBuffer());
  check(
    "TTS Workers AI (Aura 2 ES) devuelve mp3",
    a.ok && a.headers.get("content-type") === "audio/mpeg" && buf.length > 2000,
    `${buf.length} bytes`
  );
}

// 7) webhooks delivered + inbox signature verified
await sleep(3500);
const state = await (await fetch(`${BASE}/api/state`)).json();
const delivered = state.webhooks.filter((w) => w.status === "delivered");
check(
  "Webhooks entregados por alarma del DO",
  delivered.length >= 2,
  `${delivered.length} entregados · ${state.webhooks.map((w) => w.event_type + ":" + w.status).join(", ")}`
);
check(
  "Inbox recibió webhooks con firma HMAC válida",
  state.inbox.length >= 2 && state.inbox.every((i) => i.signature_ok === 1),
  `${state.inbox.length} recibidos`
);
check(
  "WebSocket recibió eventos en vivo",
  wsEvents.some((e) => e.type === "event") && wsEvents.some((e) => e.type === "webhook")
);

// 8) other modes
const t = await frame("plate2.jpg", "texto", "e2e-ocr");
check("Modo texto (OCR)", /ABC/.test(t.body.text ?? ""), JSON.stringify(t.body.text));
const s = await frame("plate1.jpg", "escena", "e2e-scene");
check("Modo escena (descripción)", (s.body.summary ?? "").length > 10, s.body.summary);

// cleanup watchlist
await fetch(`${BASE}/api/watchlist?plate=ABC123`, {
  method: "DELETE",
  headers: { "x-api-key": KEY },
});
ws.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} comprobaciones OK`);
process.exit(failed ? 1 : 0);
