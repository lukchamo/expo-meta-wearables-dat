/**
 * CooWeb Vision — Cloudflare Worker
 *
 *   POST /api/frame          JPEG frame from glasses/phone → Workers AI → VisionHub (DO) → webhooks
 *   GET  /                   Public live dashboard (WebSocket to the Durable Object)
 *   GET  /scan               Browser scanner (phone camera in Chrome) — needs key in #k=
 *   GET  /ws                 Live WebSocket
 *   GET  /api/state          Snapshot of the Durable Object
 *   GET  /api/events         Recent events
 *   GET  /api/tts            Spanish TTS (Workers AI, Deepgram Aura 2) — ?text= (key) or /api/tts/event/:id
 *   POST /hooks/inbox        Built-in webhook receiver (verifies HMAC signature)
 *   POST /api/config         { webhookUrls: [] }                   (key)
 *   POST /api/watchlist      { plate, reason } / DELETE ?plate=    (key)
 *   POST /api/reset                                                (key)
 *   GET  /media/*            Stored frames (R2)
 *   GET  /apk                Latest Android build (R2)
 */
import { Buffer } from "node:buffer";

import { analyzeFrame, normalizePlate, parseMode, synthesize } from "./ai";
import { dashboardHtml, scanHtml } from "./pages";
import { sign, VisionHub } from "./hub";

export { VisionHub };

const MAX_FRAME_BYTES = 6 * 1024 * 1024;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
  "access-control-allow-headers":
    "content-type,x-api-key,x-mode,x-source,x-device,x-lat,x-lng,authorization",
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS, ...extra },
  });
}

function hub(env: Env) {
  return env.HUB.get(env.HUB.idFromName("main"));
}

function authorized(req: Request, env: Env, url: URL): boolean {
  const key =
    req.headers.get("x-api-key") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    url.searchParams.get("k");
  if (!env.INGEST_KEY || !key) return false;
  const a = new TextEncoder().encode(key);
  const b = new TextEncoder().encode(env.INGEST_KEY);
  if (a.byteLength !== b.byteLength) return false;
  return crypto.subtle.timingSafeEqual(a, b);
}

function num(v: string | null): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function readFrame(
  req: Request
): Promise<{ bytes: Uint8Array; mime: string; fields: Record<string, string> }> {
  const ct = req.headers.get("content-type") ?? "";
  const fields: Record<string, string> = {};
  if (ct.startsWith("multipart/form-data")) {
    const form = await req.formData();
    let file: File | null = null;
    for (const [k, v] of form.entries()) {
      if (typeof v === "string") fields[k] = v;
      else if (!file) file = v as unknown as File;
    }
    if (!file) throw new Error("Falta el archivo de imagen (campo 'frame')");
    return {
      bytes: new Uint8Array(await file.arrayBuffer()),
      mime: file.type || "image/jpeg",
      fields,
    };
  }
  if (ct.startsWith("application/json")) {
    const body = (await req.json()) as Record<string, string>;
    Object.assign(fields, body);
    if (body.imageBase64) {
      const b64 = body.imageBase64.replace(/^data:[^;]+;base64,/, "");
      return { bytes: new Uint8Array(Buffer.from(b64, "base64")), mime: "image/jpeg", fields };
    }
    if (body.imageUrl) {
      const r = await fetch(body.imageUrl);
      if (!r.ok) throw new Error(`No se pudo descargar imageUrl (${r.status})`);
      return {
        bytes: new Uint8Array(await r.arrayBuffer()),
        mime: r.headers.get("content-type") || "image/jpeg",
        fields,
      };
    }
    throw new Error("JSON sin imageBase64 ni imageUrl");
  }
  return { bytes: new Uint8Array(await req.arrayBuffer()), mime: ct || "image/jpeg", fields };
}

async function handleFrame(req: Request, env: Env, url: URL): Promise<Response> {
  const started = Date.now();
  let frame;
  try {
    frame = await readFrame(req);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
  if (!frame.bytes.byteLength) return json({ error: "Imagen vacía" }, 400);
  if (frame.bytes.byteLength > MAX_FRAME_BYTES)
    return json({ error: "Imagen demasiado grande (máx 6 MB)" }, 413);

  const f = frame.fields;
  const pick = (h: string, k: string) => req.headers.get(h) ?? f[k] ?? url.searchParams.get(k);
  const mode = parseMode(pick("x-mode", "mode"));
  const source = (pick("x-source", "source") ?? "unknown").slice(0, 24);
  const device = (pick("x-device", "device") ?? "anon").slice(0, 48);
  const lat = num(pick("x-lat", "lat"));
  const lng = num(pick("x-lng", "lng"));

  const id = crypto.randomUUID();
  const ai = await analyzeFrame(env, mode, frame.bytes, frame.mime);

  // Keep the frame in R2 (live view + evidence for detections)
  const day = new Date().toISOString().slice(0, 10);
  const imageKey = `frames/${day}/${id}.jpg`;
  await env.MEDIA.put(imageKey, frame.bytes, {
    httpMetadata: { contentType: frame.mime },
    customMetadata: { mode, source, device },
  });

  const out = await hub(env).ingest({
    id,
    mode,
    source,
    device,
    lat,
    lng,
    imageKey,
    receivedAt: started,
    ai,
    origin: url.origin,
  });

  return json({
    ok: !ai.error,
    id,
    mode,
    model: ai.model,
    aiLatencyMs: ai.latencyMs,
    totalLatencyMs: Date.now() - started,
    summary: ai.summary,
    plates: ai.plates,
    text: ai.text ?? null,
    hazards: ai.hazards ?? [],
    violations: ai.violations ?? [],
    compliant: ai.compliant ?? null,
    events: out.events.map((e) => ({
      id: e.id,
      kind: e.kind,
      value: e.value,
      summary: e.summary,
      alert: !!e.alert,
    })),
    repeats: out.repeats,
    alerts: out.alerts,
    speech: out.speech,
    audioUrl: out.speechEventId ? `${url.origin}/api/tts/event/${out.speechEventId}` : null,
    imageUrl: `${url.origin}/media/${imageKey}`,
    error: ai.error ?? null,
  });
}

async function ttsResponse(env: Env, ctx: ExecutionContext, text: string): Promise<Response> {
  const clean = text.replace(/\s+/g, " ").trim().slice(0, 600);
  if (!clean) return json({ error: "Texto vacío" }, 400);
  const digest = await crypto.subtle.digest(
    "SHA-1",
    new TextEncoder().encode(`${env.TTS_SPEAKER}|${clean}`)
  );
  const key = `tts/${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")}.mp3`;
  const cached = await env.MEDIA.get(key);
  const headers = {
    "content-type": "audio/mpeg",
    "cache-control": "public, max-age=86400",
    ...CORS,
  };
  if (cached) return new Response(cached.body, { headers: { ...headers, "x-tts-cache": "hit" } });
  const audio = await synthesize(env, clean);
  ctx.waitUntil(env.MEDIA.put(key, audio, { httpMetadata: { contentType: "audio/mpeg" } }));
  return new Response(audio, { headers: { ...headers, "x-tts-cache": "miss" } });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const { pathname } = url;
    const method = req.method.toUpperCase();

    if (method === "OPTIONS") return new Response(null, { headers: CORS });

    try {
      // ---------------- Pages ----------------
      if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        return new Response(dashboardHtml(url.origin), {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
      }
      if (method === "GET" && pathname === "/scan") {
        return new Response(scanHtml(url.origin), {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
      }
      if (pathname === "/ws") return hub(env).fetch(req);

      // ---------------- Public API ----------------
      if (method === "GET" && pathname === "/api/health") {
        return json({
          ok: true,
          service: "cooweb-vision",
          model: env.VISION_MODEL,
          tts: env.TTS_MODEL,
          ts: Date.now(),
        });
      }
      if (method === "GET" && pathname === "/api/state") return json(await hub(env).snapshot());
      if (method === "GET" && pathname === "/api/events") {
        return json(await hub(env).listEvents(Number(url.searchParams.get("limit") ?? "50")));
      }
      if (method === "GET" && pathname.startsWith("/api/tts/event/")) {
        const ev = await hub(env).getEvent(pathname.split("/").pop() ?? "");
        if (!ev?.speech) return json({ error: "Evento sin voz" }, 404);
        return ttsResponse(env, ctx, ev.speech);
      }
      if (method === "GET" && pathname.startsWith("/media/")) {
        const obj = await env.MEDIA.get(decodeURIComponent(pathname.slice("/media/".length)));
        if (!obj) return new Response("Not found", { status: 404, headers: CORS });
        return new Response(obj.body, {
          headers: {
            "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
            "cache-control": "public, max-age=3600",
            ...CORS,
          },
        });
      }
      if (
        (method === "GET" || method === "HEAD") &&
        (pathname === "/apk" || pathname === "/apk/glasses")
      ) {
        const key = pathname === "/apk" ? "apk/latest.apk" : "apk/glasses.apk";
        const obj = await env.MEDIA.get(key);
        if (!obj) return new Response("APK todavía no publicado", { status: 404 });
        return new Response(method === "HEAD" ? null : obj.body, {
          headers: {
            "content-type": "application/vnd.android.package-archive",
            "content-disposition": `attachment; filename="${pathname === "/apk" ? "cooweb-vision.apk" : "cooweb-vision-gafas.apk"}"`,
            "content-length": String(obj.size),
            "cache-control": "no-store",
          },
        });
      }
      if (method === "GET" && pathname === "/api/apk") {
        const [latest, glasses, metaObj] = await Promise.all([
          env.MEDIA.head("apk/latest.apk"),
          env.MEDIA.head("apk/glasses.apk"),
          env.MEDIA.get("apk/meta.json"),
        ]);
        // apk/meta.json: { latest: { version, build, buildUrl }, glasses: {...} } (written by the release step)
        const meta = metaObj
          ? ((await metaObj.json().catch(() => ({}))) as Record<string, Record<string, string>>)
          : {};
        const info = (o: R2Object | null, path: string, extra?: Record<string, string>) =>
          o
            ? {
                url: `${url.origin}${path}`,
                size: o.size,
                uploaded: o.uploaded,
                ...o.customMetadata,
                ...extra,
              }
            : null;
        return json({
          latest: info(latest, "/apk", meta.latest),
          glasses: info(glasses, "/apk/glasses", meta.glasses),
        });
      }

      // ---------------- Webhook inbox (verifies signature) ----------------
      if (method === "POST" && pathname === "/hooks/inbox") {
        const body = await req.text();
        const expected = await sign(env.WEBHOOK_SECRET, body);
        const got = req.headers.get("x-cooweb-signature") ?? "";
        const signatureOk =
          got.length === expected.length &&
          crypto.subtle.timingSafeEqual(
            new TextEncoder().encode(got),
            new TextEncoder().encode(expected)
          );
        const row = await hub(env).receiveInbox({
          deliveryId: req.headers.get("x-cooweb-delivery"),
          eventType: req.headers.get("x-cooweb-event"),
          signatureOk,
          body,
        });
        return json({ received: true, signatureOk, id: row.id }, signatureOk ? 200 : 401);
      }

      // ---------------- Authenticated API ----------------
      const needsKey =
        (method === "POST" && pathname.startsWith("/api/")) ||
        (method === "DELETE" && pathname.startsWith("/api/")) ||
        (method === "GET" && pathname === "/api/tts");
      if (needsKey && !authorized(req, env, url))
        return json({ error: "Clave inválida o ausente" }, 401);

      if (method === "POST" && pathname === "/api/frame") return handleFrame(req, env, url);
      if (method === "GET" && pathname === "/api/tts")
        return ttsResponse(env, ctx, url.searchParams.get("text") ?? "");
      if (method === "POST" && pathname === "/api/tts") {
        const { text } = (await req.json()) as { text?: string };
        return ttsResponse(env, ctx, text ?? "");
      }
      if (method === "POST" && pathname === "/api/config") {
        const body = (await req.json()) as { webhookUrls?: string[] };
        return json({ webhookUrls: await hub(env).setWebhookUrls(body.webhookUrls ?? []) });
      }
      if (method === "POST" && pathname === "/api/watchlist") {
        const body = (await req.json()) as { plate?: string; reason?: string };
        const plate = normalizePlate(body.plate);
        if (!plate) return json({ error: "Matrícula inválida" }, 400);
        return json({
          watchlist: await hub(env).addWatch(plate, (body.reason ?? "").slice(0, 80)),
        });
      }
      if (method === "DELETE" && pathname === "/api/watchlist") {
        const plate = normalizePlate(url.searchParams.get("plate"));
        if (!plate) return json({ error: "Matrícula inválida" }, 400);
        return json({ watchlist: await hub(env).removeWatch(plate) });
      }
      if (method === "POST" && pathname === "/api/reset") return json(await hub(env).reset());
      if (method === "POST" && pathname === "/api/auth/check") return json({ ok: true });

      return json({ error: "Not found" }, 404);
    } catch (err) {
      console.error("unhandled", err);
      return json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
