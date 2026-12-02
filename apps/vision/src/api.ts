import type { Mode, Settings, Source } from "./settings";

export interface PlateRead {
  text: string;
  confidence: number;
  country: string | null;
  vehicle?: { type?: string | null; color?: string | null; brand?: string | null } | null;
}

export interface FrameResult {
  ok: boolean;
  id: string;
  mode: Mode;
  model: string;
  aiLatencyMs: number;
  totalLatencyMs: number;
  summary: string;
  plates: PlateRead[];
  text: string | null;
  hazards: string[];
  violations: string[];
  compliant: boolean | null;
  events: { id: string; kind: string; value: string | null; summary: string; alert: boolean }[];
  repeats: string[];
  alerts: string[];
  speech: string | null;
  audioUrl: string | null;
  imageUrl: string;
  error: string | null;
  // client side
  roundTripMs?: number;
  source?: Source;
  at?: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

export async function sendFrame(
  settings: Settings,
  uri: string,
  opts: { mode: Mode; source: Source; lat?: number | null; lng?: number | null }
): Promise<FrameResult> {
  const form = new FormData();
  // React Native FormData file part
  form.append("frame", { uri, name: "frame.jpg", type: "image/jpeg" } as unknown as Blob);
  form.append("mode", opts.mode);
  form.append("source", opts.source);
  form.append("device", settings.device);
  if (opts.lat != null && opts.lng != null) {
    form.append("lat", String(opts.lat));
    form.append("lng", String(opts.lng));
  }
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(`${settings.apiUrl}/api/frame`, {
      method: "POST",
      headers: { "x-api-key": settings.apiKey, accept: "application/json" },
      body: form,
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as FrameResult & { error?: string };
    if (!res.ok) throw new ApiError(body.error ?? `HTTP ${res.status}`, res.status);
    return { ...body, roundTripMs: Date.now() - started, source: opts.source, at: Date.now() };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkConnection(
  settings: Settings
): Promise<{ ok: boolean; message: string }> {
  try {
    const health = await fetch(`${settings.apiUrl}/api/health`);
    if (!health.ok) return { ok: false, message: `Servidor responde ${health.status}` };
    const auth = await fetch(`${settings.apiUrl}/api/auth/check`, {
      method: "POST",
      headers: { "x-api-key": settings.apiKey, "content-type": "application/json" },
      body: "{}",
    });
    if (auth.status === 401) return { ok: false, message: "Conectado, pero la clave no es válida" };
    return { ok: auth.ok, message: auth.ok ? "Conectado a Cloudflare ✓" : `Error ${auth.status}` };
  } catch (err) {
    return {
      ok: false,
      message: `Sin conexión: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
