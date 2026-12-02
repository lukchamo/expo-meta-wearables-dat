/**
 * VisionHub — Durable Object (SQLite) that is the "system of record" for the demo:
 *  - stores detections (events), unique plates, watchlist
 *  - de-duplicates plate sightings inside a time window
 *  - fans out live updates to dashboards over hibernatable WebSockets
 *  - delivers signed webhooks with retries driven by DO alarms
 *  - stores webhooks received by the built-in inbox (/hooks/inbox) to prove the round-trip
 */
import { DurableObject } from "cloudflare:workers";

import { spellPlate, type Mode, type VisionResult } from "./ai";

export interface IngestInput {
  id: string;
  mode: Mode;
  source: string;
  device: string;
  lat: number | null;
  lng: number | null;
  imageKey: string | null;
  receivedAt: number;
  ai: VisionResult;
  origin: string;
}

export interface EventRow {
  id: string;
  ts: number;
  mode: string;
  source: string;
  device: string;
  kind: string;
  value: string | null;
  confidence: number | null;
  summary: string;
  speech: string | null;
  image_key: string | null;
  lat: number | null;
  lng: number | null;
  alert: number;
  model: string;
  latency_ms: number;
  details: string | null;
}

export interface IngestOutput {
  events: EventRow[];
  repeats: string[];
  alerts: string[];
  speech: string | null;
  speechEventId: string | null;
}

const WEBHOOK_BACKOFF_MS = [0, 2_000, 10_000, 30_000];
const MAX_ATTEMPTS = WEBHOOK_BACKOFF_MS.length;
const INTERNAL_INBOX = "internal://hooks/inbox";

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sign(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return "sha256=" + hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
}

export class VisionHub extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => this.migrate());
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private migrate() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY, ts INTEGER NOT NULL, mode TEXT NOT NULL, source TEXT, device TEXT,
        kind TEXT NOT NULL, value TEXT, confidence REAL, summary TEXT, speech TEXT, image_key TEXT,
        lat REAL, lng REAL, alert INTEGER DEFAULT 0, model TEXT, latency_ms INTEGER, details TEXT
      );
      CREATE INDEX IF NOT EXISTS events_ts ON events(ts DESC);
      CREATE TABLE IF NOT EXISTS plates (
        plate TEXT PRIMARY KEY, first_ts INTEGER, last_ts INTEGER, count INTEGER DEFAULT 1,
        last_device TEXT, last_event TEXT, vehicle TEXT
      );
      CREATE TABLE IF NOT EXISTS watchlist (plate TEXT PRIMARY KEY, reason TEXT, added_ts INTEGER);
      CREATE TABLE IF NOT EXISTS webhooks (
        id TEXT PRIMARY KEY, event_id TEXT, event_type TEXT, url TEXT, payload TEXT,
        status TEXT DEFAULT 'pending', http_status INTEGER, attempts INTEGER DEFAULT 0,
        last_error TEXT, created_ts INTEGER, next_ts INTEGER, delivered_ts INTEGER, duration_ms INTEGER
      );
      CREATE INDEX IF NOT EXISTS webhooks_pending ON webhooks(status, next_ts);
      CREATE TABLE IF NOT EXISTS inbox (
        id TEXT PRIMARY KEY, ts INTEGER, delivery_id TEXT, event_type TEXT, signature_ok INTEGER, body TEXT
      );
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS live (
        device TEXT PRIMARY KEY, ts INTEGER, mode TEXT, source TEXT, image_key TEXT, latency_ms INTEGER, found INTEGER
      );
    `);
  }

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------

  private kvGet(k: string): string | null {
    const row = this.sql.exec<{ v: string }>("SELECT v FROM kv WHERE k = ?", k).toArray()[0];
    return row ? row.v : null;
  }
  private kvSet(k: string, v: string) {
    this.sql.exec(
      "INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
      k,
      v
    );
  }
  private incr(k: string, by = 1): number {
    const next = Number(this.kvGet(k) ?? "0") + by;
    this.kvSet(k, String(next));
    return next;
  }

  private broadcast(msg: unknown) {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(data);
      } catch {
        // socket already closed
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Ingest a frame analysis
  // ---------------------------------------------------------------------------

  async ingest(input: IngestInput): Promise<IngestOutput> {
    const { ai } = input;
    const now = Date.now();
    const dedupeMs = Number(this.env.PLATE_DEDUPE_SECONDS || "60") * 1000;
    const out: IngestOutput = {
      events: [],
      repeats: [],
      alerts: [],
      speech: null,
      speechEventId: null,
    };
    const speechParts: string[] = [];

    this.incr("frames");
    this.incr("ai_latency_total", ai.latencyMs);
    if (ai.error) this.incr("ai_errors");

    // Live frame for the dashboard (last frame per device)
    this.sql.exec(
      `INSERT INTO live (device, ts, mode, source, image_key, latency_ms, found) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(device) DO UPDATE SET ts=excluded.ts, mode=excluded.mode, source=excluded.source,
       image_key=excluded.image_key, latency_ms=excluded.latency_ms, found=excluded.found`,
      input.device,
      now,
      input.mode,
      input.source,
      input.imageKey,
      ai.latencyMs,
      ai.plates.length
    );

    const baseEvent = {
      mode: input.mode,
      source: input.source,
      device: input.device,
      image_key: input.imageKey,
      lat: input.lat,
      lng: input.lng,
      model: ai.model,
      latency_ms: ai.latencyMs,
    };

    if (input.mode === "placas") {
      for (const p of ai.plates) {
        const prev = this.sql
          .exec<{
            last_ts: number;
            count: number;
          }>("SELECT last_ts, count FROM plates WHERE plate = ?", p.text)
          .toArray()[0];
        const watch = this.sql
          .exec<{ reason: string }>("SELECT reason FROM watchlist WHERE plate = ?", p.text)
          .toArray()[0];
        const isRepeat = !!prev && now - prev.last_ts < dedupeMs;

        if (isRepeat && !watch) {
          this.sql.exec(
            "UPDATE plates SET last_ts = ?, count = count + 1, last_device = ? WHERE plate = ?",
            now,
            input.device,
            p.text
          );
          out.repeats.push(p.text);
          this.broadcast({ type: "plate_seen", plate: p.text, ts: now, device: input.device });
          continue;
        }

        const vehicleDesc = [p.vehicle?.type, p.vehicle?.color, p.vehicle?.brand]
          .filter(Boolean)
          .join(" · ");
        const alert = watch ? 1 : 0;
        const speech = watch
          ? `Alerta. Matrícula ${spellPlate(p.text)} en lista de vigilancia${watch.reason ? `: ${watch.reason}` : ""}.`
          : `Matrícula ${spellPlate(p.text)} registrada.`;
        const ev: EventRow = {
          ...baseEvent,
          id: out.events.length === 0 ? input.id : crypto.randomUUID(),
          ts: now,
          kind: "plate",
          value: p.text,
          confidence: p.confidence,
          summary: vehicleDesc ? `${p.text} — ${vehicleDesc}` : p.text,
          speech,
          alert,
          details: JSON.stringify({
            country: p.country,
            vehicle: p.vehicle ?? null,
            prevCount: prev?.count ?? 0,
          }),
        };
        this.insertEvent(ev);
        this.sql.exec(
          `INSERT INTO plates (plate, first_ts, last_ts, count, last_device, last_event, vehicle)
           VALUES (?, ?, ?, 1, ?, ?, ?)
           ON CONFLICT(plate) DO UPDATE SET last_ts=excluded.last_ts, count=plates.count+1,
           last_device=excluded.last_device, last_event=excluded.last_event, vehicle=excluded.vehicle`,
          p.text,
          now,
          now,
          input.device,
          ev.id,
          vehicleDesc || null
        );
        out.events.push(ev);
        speechParts.push(speech);
        if (alert) {
          out.alerts.push(p.text);
          this.incr("alerts");
        }
        this.enqueueWebhooks(ev, alert ? "plate.watchlist_hit" : "plate.detected", input.origin);
      }
    } else {
      const value = ai.text ?? null;
      const summary = ai.summary || "";
      const hasContent =
        (input.mode === "texto" && !!value) ||
        (input.mode === "escena" && !!summary) ||
        (input.mode === "epp" && (ai.people ?? 0) > 0);
      if (hasContent) {
        const fingerprint = `${input.mode}:${(value ?? summary).toLowerCase().replace(/\s+/g, " ").slice(0, 160)}`;
        const last = this.kvGet(`last:${input.device}`);
        const lastTs = Number(this.kvGet(`last_ts:${input.device}`) ?? "0");
        if (last === fingerprint && now - lastTs < 30_000) {
          out.repeats.push(fingerprint);
        } else {
          this.kvSet(`last:${input.device}`, fingerprint);
          this.kvSet(`last_ts:${input.device}`, String(now));
          let speech: string;
          let alert = 0;
          if (input.mode === "texto") {
            const t = (value ?? "").replace(/\n+/g, ". ");
            speech = `Texto: ${t.length > 220 ? t.slice(0, 220) + "…" : t}`;
          } else if (input.mode === "escena") {
            speech =
              summary +
              (ai.hazards?.length ? ` Atención: ${ai.hazards.slice(0, 2).join(", ")}.` : "");
          } else {
            alert = ai.compliant === false ? 1 : 0;
            speech = alert
              ? `Alerta de seguridad. ${ai.violations?.slice(0, 2).join(". ") || summary}`
              : summary;
          }
          const ev: EventRow = {
            ...baseEvent,
            id: input.id,
            ts: now,
            kind: input.mode,
            value,
            confidence: null,
            summary: summary || (value ?? "").slice(0, 120),
            speech,
            alert,
            details: JSON.stringify({
              objects: ai.objects ?? [],
              hazards: ai.hazards ?? [],
              people: ai.people ?? null,
              violations: ai.violations ?? [],
              compliant: ai.compliant ?? null,
            }),
          };
          this.insertEvent(ev);
          out.events.push(ev);
          speechParts.push(speech);
          if (alert) {
            out.alerts.push(ev.summary);
            this.incr("alerts");
          }
          const type =
            input.mode === "texto"
              ? "vision.text"
              : input.mode === "escena"
                ? "vision.scene"
                : "safety.check";
          this.enqueueWebhooks(ev, type, input.origin);
        }
      }
    }

    if (speechParts.length) {
      out.speech = speechParts.join(" ");
      out.speechEventId = out.events[0]?.id ?? null;
    }

    this.broadcast({
      type: "frame",
      device: input.device,
      source: input.source,
      mode: input.mode,
      ts: now,
      imageKey: input.imageKey,
      latencyMs: ai.latencyMs,
      model: ai.model,
      found: out.events.length,
      repeats: out.repeats.length,
      error: ai.error ?? null,
      stats: this.stats(),
    });
    for (const ev of out.events) this.broadcast({ type: "event", event: ev });

    if (out.events.length) await this.ensureAlarm();
    return out;
  }

  private insertEvent(ev: EventRow) {
    this.sql.exec(
      `INSERT INTO events (id, ts, mode, source, device, kind, value, confidence, summary, speech, image_key,
        lat, lng, alert, model, latency_ms, details) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ev.id,
      ev.ts,
      ev.mode,
      ev.source,
      ev.device,
      ev.kind,
      ev.value,
      ev.confidence,
      ev.summary,
      ev.speech,
      ev.image_key,
      ev.lat,
      ev.lng,
      ev.alert,
      ev.model,
      ev.latency_ms,
      ev.details
    );
    this.incr("events");
  }

  // ---------------------------------------------------------------------------
  // Webhooks (signed, retried with DO alarms)
  // ---------------------------------------------------------------------------

  private webhookTargets(): string[] {
    const external = JSON.parse(this.kvGet("webhook_urls") ?? "[]") as string[];
    return [INTERNAL_INBOX, ...external];
  }

  private enqueueWebhooks(ev: EventRow, type: string, origin: string) {
    const payload = {
      type,
      id: ev.id,
      created_at: new Date(ev.ts).toISOString(),
      data: {
        mode: ev.mode,
        kind: ev.kind,
        value: ev.value,
        confidence: ev.confidence,
        summary: ev.summary,
        speech: ev.speech,
        alert: !!ev.alert,
        source: ev.source,
        device: ev.device,
        location: ev.lat != null && ev.lng != null ? { lat: ev.lat, lng: ev.lng } : null,
        image_url: ev.image_key ? `${origin}/media/${ev.image_key}` : null,
        details: ev.details ? JSON.parse(ev.details) : null,
        model: ev.model,
      },
    };
    for (const url of this.webhookTargets()) {
      const id = crypto.randomUUID();
      this.sql.exec(
        `INSERT INTO webhooks (id, event_id, event_type, url, payload, status, attempts, created_ts, next_ts)
         VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
        id,
        ev.id,
        type,
        url,
        JSON.stringify(payload),
        Date.now(),
        Date.now()
      );
    }
  }

  private async ensureAlarm(at = Date.now() + 25) {
    const current = await this.ctx.storage.getAlarm();
    if (current == null || current > at) await this.ctx.storage.setAlarm(at);
  }

  async alarm() {
    const now = Date.now();
    const due = this.sql
      .exec<{
        id: string;
        event_id: string;
        event_type: string;
        url: string;
        payload: string;
        attempts: number;
      }>(
        "SELECT id, event_id, event_type, url, payload, attempts FROM webhooks WHERE status IN ('pending','retrying') AND next_ts <= ? ORDER BY next_ts LIMIT 25",
        now
      )
      .toArray();

    await Promise.all(due.map((w) => this.deliver(w)));

    const next = this.sql
      .exec<{
        n: number | null;
      }>("SELECT MIN(next_ts) AS n FROM webhooks WHERE status IN ('pending','retrying')")
      .toArray()[0]?.n;
    if (next != null) await this.ctx.storage.setAlarm(Math.max(next, Date.now() + 25));
  }

  private async deliver(w: {
    id: string;
    event_type: string;
    url: string;
    payload: string;
    attempts: number;
  }) {
    const attempt = w.attempts + 1;
    const started = Date.now();
    const signature = await sign(this.env.WEBHOOK_SECRET, w.payload);
    const headers = {
      "content-type": "application/json",
      "user-agent": "CooWeb-Vision-Webhooks/1.0",
      "x-cooweb-event": w.event_type,
      "x-cooweb-delivery": w.id,
      "x-cooweb-attempt": String(attempt),
      "x-cooweb-signature": signature,
    };
    let httpStatus: number | null = null;
    let error: string | null = null;
    try {
      const init: RequestInit = {
        method: "POST",
        headers,
        body: w.payload,
        signal: AbortSignal.timeout(8_000),
      };
      const res =
        w.url === INTERNAL_INBOX
          ? await this.env.SELF.fetch("https://internal/hooks/inbox", init)
          : await fetch(w.url, init);
      httpStatus = res.status;
      if (!res.ok) error = `HTTP ${res.status}`;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    const duration = Date.now() - started;
    let status: string;
    if (!error) {
      status = "delivered";
      this.incr("webhooks_ok");
      this.sql.exec(
        "UPDATE webhooks SET status='delivered', http_status=?, attempts=?, delivered_ts=?, duration_ms=?, last_error=NULL WHERE id=?",
        httpStatus,
        attempt,
        Date.now(),
        duration,
        w.id
      );
    } else if (attempt >= MAX_ATTEMPTS) {
      status = "failed";
      this.incr("webhooks_failed");
      this.sql.exec(
        "UPDATE webhooks SET status='failed', http_status=?, attempts=?, last_error=?, duration_ms=? WHERE id=?",
        httpStatus,
        attempt,
        error,
        duration,
        w.id
      );
    } else {
      status = "retrying";
      this.sql.exec(
        "UPDATE webhooks SET status='retrying', http_status=?, attempts=?, last_error=?, next_ts=?, duration_ms=? WHERE id=?",
        httpStatus,
        attempt,
        error,
        Date.now() + WEBHOOK_BACKOFF_MS[attempt],
        duration,
        w.id
      );
    }
    this.broadcast({
      type: "webhook",
      webhook: this.sql
        .exec(
          "SELECT id, event_id, event_type, url, status, http_status, attempts, last_error, created_ts, delivered_ts, duration_ms FROM webhooks WHERE id = ?",
          w.id
        )
        .toArray()[0],
      status,
      stats: this.stats(),
    });
  }

  /** Called by the Worker when /hooks/inbox receives a webhook. */
  async receiveInbox(input: {
    deliveryId: string | null;
    eventType: string | null;
    signatureOk: boolean;
    body: string;
  }) {
    const row = {
      id: crypto.randomUUID(),
      ts: Date.now(),
      delivery_id: input.deliveryId,
      event_type: input.eventType,
      signature_ok: input.signatureOk ? 1 : 0,
      body: input.body.slice(0, 8_000),
    };
    this.sql.exec(
      "INSERT INTO inbox (id, ts, delivery_id, event_type, signature_ok, body) VALUES (?, ?, ?, ?, ?, ?)",
      row.id,
      row.ts,
      row.delivery_id,
      row.event_type,
      row.signature_ok,
      row.body
    );
    this.incr("inbox");
    this.broadcast({ type: "inbox", item: row });
    return row;
  }

  // ---------------------------------------------------------------------------
  // Config / watchlist / queries
  // ---------------------------------------------------------------------------

  async setWebhookUrls(urls: string[]) {
    const clean = urls.filter((u) => /^https:\/\/[^\s]+$/i.test(u)).slice(0, 5);
    this.kvSet("webhook_urls", JSON.stringify(clean));
    this.broadcast({ type: "config", webhookUrls: clean });
    return clean;
  }

  async addWatch(plate: string, reason: string) {
    this.sql.exec(
      "INSERT INTO watchlist (plate, reason, added_ts) VALUES (?, ?, ?) ON CONFLICT(plate) DO UPDATE SET reason=excluded.reason",
      plate,
      reason,
      Date.now()
    );
    const list = this.watchlist();
    this.broadcast({ type: "watchlist", watchlist: list });
    return list;
  }

  async removeWatch(plate: string) {
    this.sql.exec("DELETE FROM watchlist WHERE plate = ?", plate);
    const list = this.watchlist();
    this.broadcast({ type: "watchlist", watchlist: list });
    return list;
  }

  async getEvent(id: string): Promise<EventRow | null> {
    return (
      (this.sql
        .exec("SELECT * FROM events WHERE id = ?", id)
        .toArray()[0] as unknown as EventRow) ?? null
    );
  }

  async listEvents(limit = 50): Promise<EventRow[]> {
    return this.sql
      .exec("SELECT * FROM events ORDER BY ts DESC LIMIT ?", Math.min(Math.max(limit, 1), 500))
      .toArray() as unknown as EventRow[];
  }

  private watchlist() {
    return this.sql
      .exec("SELECT plate, reason, added_ts FROM watchlist ORDER BY added_ts DESC")
      .toArray();
  }

  stats() {
    const n = (k: string) => Number(this.kvGet(k) ?? "0");
    const frames = n("frames");
    const uniquePlates =
      this.sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM plates").toArray()[0]?.c ?? 0;
    const pending =
      this.sql
        .exec<{
          c: number;
        }>("SELECT COUNT(*) AS c FROM webhooks WHERE status IN ('pending','retrying')")
        .toArray()[0]?.c ?? 0;
    return {
      frames,
      events: n("events"),
      uniquePlates,
      alerts: n("alerts"),
      aiErrors: n("ai_errors"),
      avgAiLatencyMs: frames ? Math.round(n("ai_latency_total") / frames) : 0,
      webhooksOk: n("webhooks_ok"),
      webhooksFailed: n("webhooks_failed"),
      webhooksPending: pending,
      inbox: n("inbox"),
      viewers: this.ctx.getWebSockets().length,
      startedAt: Number(this.kvGet("started_at") ?? "0") || null,
    };
  }

  async snapshot() {
    if (!this.kvGet("started_at")) this.kvSet("started_at", String(Date.now()));
    return {
      stats: this.stats(),
      events: await this.listEvents(40),
      plates: this.sql.exec("SELECT * FROM plates ORDER BY last_ts DESC LIMIT 50").toArray(),
      watchlist: this.watchlist(),
      webhooks: this.sql
        .exec(
          "SELECT id, event_id, event_type, url, status, http_status, attempts, last_error, created_ts, delivered_ts, duration_ms FROM webhooks ORDER BY created_ts DESC LIMIT 30"
        )
        .toArray(),
      inbox: this.sql.exec("SELECT * FROM inbox ORDER BY ts DESC LIMIT 15").toArray(),
      live: this.sql.exec("SELECT * FROM live ORDER BY ts DESC LIMIT 6").toArray(),
      webhookUrls: JSON.parse(this.kvGet("webhook_urls") ?? "[]"),
      durableObject: { id: this.ctx.id.toString(), name: "main", storage: "SQLite" },
    };
  }

  async reset() {
    this.sql.exec(
      "DELETE FROM events; DELETE FROM plates; DELETE FROM webhooks; DELETE FROM inbox; DELETE FROM live; DELETE FROM kv WHERE k <> 'webhook_urls';"
    );
    this.broadcast({ type: "reset" });
    return this.snapshot();
  }

  // ---------------------------------------------------------------------------
  // WebSockets (hibernation API)
  // ---------------------------------------------------------------------------

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected websocket", { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: "hello", ...(await this.snapshot()) }));
    this.broadcast({ type: "viewers", viewers: this.ctx.getWebSockets().length });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (message === "snapshot")
      ws.send(JSON.stringify({ type: "hello", ...(await this.snapshot()) }));
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code, "bye");
    } catch {
      // ignore
    }
    this.broadcast({ type: "viewers", viewers: Math.max(0, this.ctx.getWebSockets().length - 1) });
  }
}
