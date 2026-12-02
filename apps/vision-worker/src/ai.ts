import { Buffer } from "node:buffer";

/**
 * Workers AI: vision analysis (plates / text / scene / safety) and Spanish TTS.
 */

export const MODES = ["placas", "texto", "escena", "epp"] as const;
export type Mode = (typeof MODES)[number];

export function parseMode(value: string | null | undefined): Mode {
  const v = (value ?? "").toLowerCase().trim();
  return (MODES as readonly string[]).includes(v) ? (v as Mode) : "placas";
}

export interface PlateRead {
  text: string;
  confidence: number;
  country: string | null;
  vehicle?: { type?: string | null; color?: string | null; brand?: string | null } | null;
}

export interface VisionResult {
  mode: Mode;
  model: string;
  latencyMs: number;
  summary: string;
  plates: PlateRead[];
  text?: string | null;
  objects?: string[];
  hazards?: string[];
  people?: number | null;
  violations?: string[];
  compliant?: boolean | null;
  raw: unknown;
  error?: string;
}

const JSON_RULE = "Responde SOLO con un objeto JSON válido, sin markdown ni texto adicional.";

const PROMPTS: Record<Mode, string> = {
  placas: `Eres un lector de matrículas (LPR) para control de accesos y reporte de vehículos.
Analiza la imagen y ${JSON_RULE}
Formato:
{"plates":[{"text":"MATRICULA en mayúsculas sin espacios ni guiones","confidence":0.0,"country":"código ISO-2 o null","vehicle":{"type":"coche|moto|camión|furgoneta|autobús|otro","color":"color en español o null","brand":"marca o null"}}],"summary":"frase corta en español"}
Reglas: incluye solo matrículas realmente legibles; no inventes caracteres; confidence entre 0 y 1.
Si no hay matrículas: {"plates":[],"summary":"Sin matrículas visibles"}.`,
  texto: `Eres un lector OCR para una persona que lleva gafas con cámara.
Lee todo el texto visible en la imagen. ${JSON_RULE}
Formato: {"text":"texto leído, respeta saltos de línea con \\n","language":"código ISO-639-1","summary":"qué es (cartel, documento, etiqueta, pantalla...) en una frase en español"}
Si no hay texto legible: {"text":"","language":null,"summary":"Sin texto legible"}.`,
  escena: `Describe la escena para una persona ciega o con baja visión que lleva gafas con cámara.
${JSON_RULE}
Formato: {"summary":"1 o 2 frases en español, máximo 35 palabras, empezando por lo más importante para orientarse","objects":["objetos principales"],"people":0,"hazards":["obstáculos o peligros cercanos"],"text_seen":"texto relevante visible o null"}`,
  epp: `Eres un inspector de seguridad laboral. Revisa el equipo de protección individual (EPP) de las personas visibles.
${JSON_RULE}
Formato: {"people":0,"items":[{"person":1,"helmet":true,"vest":true,"gloves":null,"glasses":null}],"violations":["descripción corta en español"],"compliant":true,"summary":"frase corta en español"}
Usa null cuando no se pueda ver. Si no hay personas: {"people":0,"items":[],"violations":[],"compliant":null,"summary":"No hay personas visibles"}.`,
};

/** Extract a JSON object from a model response (string with fences, or already an object). */
export function extractJson(out: unknown): Record<string, unknown> | null {
  if (out && typeof out === "object") return out as Record<string, unknown>;
  if (typeof out !== "string") return null;
  let s = out
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  s = s.slice(start, end + 1);
  try {
    return JSON.parse(s);
  } catch {
    try {
      // Lenient: single quotes / trailing commas
      return JSON.parse(s.replace(/'/g, '"').replace(/,\s*([}\]])/g, "$1"));
    } catch {
      return null;
    }
  }
}

export function normalizePlate(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const t = text.toUpperCase().replace(/[^A-Z0-9ÑÇ]/g, "");
  if (t.length < 4 || t.length > 10) return null;
  if (!/[0-9]/.test(t) && t.length < 5) return null;
  return t;
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

async function runVision(
  env: Env,
  model: string,
  prompt: string,
  dataUrl: string
): Promise<unknown> {
  const res = (await env.AI.run(
    model as keyof AiModels,
    {
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
      max_tokens: 500,
      temperature: 0.1,
    } as never
  )) as unknown as Record<string, unknown>;
  const choices = res?.choices as { message?: { content?: unknown } }[] | undefined;
  return res?.response ?? choices?.[0]?.message?.content ?? res;
}

export async function analyzeFrame(
  env: Env,
  mode: Mode,
  bytes: Uint8Array,
  mime = "image/jpeg"
): Promise<VisionResult> {
  const started = Date.now();
  const dataUrl = `data:${mime};base64,${toBase64(bytes)}`;
  const prompt = PROMPTS[mode];
  const models = [env.VISION_MODEL, env.VISION_FALLBACK_MODEL].filter(Boolean);
  let lastError = "";
  for (const model of models) {
    try {
      const raw = await runVision(env, model, prompt, dataUrl);
      const json = extractJson(raw);
      if (!json) {
        lastError = `Respuesta no JSON de ${model}`;
        continue;
      }
      return shape(mode, model, Date.now() - started, json, raw);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  return {
    mode,
    model: models.join(","),
    latencyMs: Date.now() - started,
    summary: "No se pudo analizar la imagen",
    plates: [],
    raw: null,
    error: lastError,
  };
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
function strArr(v: unknown): string[] {
  return Array.isArray(v)
    ? v
        .map((x) => String(x))
        .filter((x) => x.trim())
        .slice(0, 12)
    : [];
}

function shape(
  mode: Mode,
  model: string,
  latencyMs: number,
  j: Record<string, unknown>,
  raw: unknown
): VisionResult {
  const base: VisionResult = {
    mode,
    model,
    latencyMs,
    summary: str(j.summary) ?? "",
    plates: [],
    raw,
  };
  if (mode === "placas") {
    const seen = new Set<string>();
    const plates = Array.isArray(j.plates) ? j.plates : [];
    for (const p of plates as Record<string, unknown>[]) {
      const text = normalizePlate(p?.text);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      const conf = Number(p?.confidence);
      const vehicle = (p?.vehicle ?? null) as PlateRead["vehicle"];
      base.plates.push({
        text,
        confidence: Number.isFinite(conf) ? Math.max(0, Math.min(1, conf)) : 0.5,
        country: str(p?.country),
        vehicle: vehicle && typeof vehicle === "object" ? vehicle : null,
      });
    }
    if (!base.summary)
      base.summary = base.plates.length
        ? `${base.plates.length} matrícula(s)`
        : "Sin matrículas visibles";
  } else if (mode === "texto") {
    base.text = str(j.text);
  } else if (mode === "escena") {
    base.objects = strArr(j.objects);
    base.hazards = strArr(j.hazards);
    base.people = Number.isFinite(Number(j.people)) ? Number(j.people) : null;
    base.text = str(j.text_seen);
  } else if (mode === "epp") {
    base.people = Number.isFinite(Number(j.people)) ? Number(j.people) : null;
    base.violations = strArr(j.violations);
    base.compliant = typeof j.compliant === "boolean" ? j.compliant : null;
  }
  return base;
}

/** Spell a plate so TTS reads it character by character ("4821KLM" → "4 8 2 1 K L M"). */
export function spellPlate(plate: string): string {
  return plate.split("").join(" ");
}

/** Generate Spanish speech (mp3) with Workers AI. */
export async function synthesize(env: Env, text: string): Promise<ArrayBuffer> {
  const res = (await env.AI.run(
    env.TTS_MODEL as keyof AiModels,
    {
      text,
      speaker: env.TTS_SPEAKER || "carina",
      encoding: "mp3",
    } as never
  )) as unknown;
  if (res instanceof ReadableStream) return await new Response(res).arrayBuffer();
  if (res instanceof ArrayBuffer) return res;
  if (res instanceof Uint8Array) return res.buffer as ArrayBuffer;
  if (res && typeof res === "object" && "audio" in res) {
    return Buffer.from(String((res as { audio: string }).audio), "base64").buffer as ArrayBuffer;
  }
  if (res instanceof Response) return await res.arrayBuffer();
  throw new Error("Respuesta TTS inesperada");
}
