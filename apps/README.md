# CooWeb Vision — demo de gafas Meta + Cloudflare

Prueba de concepto que conecta la cámara de unas gafas Meta (Ray-Ban / Oakley, vía Meta Wearables DAT SDK) o la del móvil con
**Cloudflare Workers AI**, un **Durable Object** como sistema de registro y **webhooks firmados**, con respuesta por **voz** en español.

```
Gafas Meta / móvil ──frame JPEG──▶ Worker /api/frame ──▶ Workers AI (visión)
                                         │                    │
                                         ▼                    ▼
                                  R2 (evidencia)      VisionHub (Durable Object, SQLite)
                                                        ├─ dedupe + lista de vigilancia
                                                        ├─ WebSocket ▶ panel web en vivo
                                                        └─ alarmas ▶ webhooks HMAC (+ reintentos)
App ◀── { matrícula, frase, audioUrl } ── Worker ──▶ Workers AI TTS (Deepgram Aura 2 ES)
```

| Carpeta          | Qué es                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------- |
| `vision/`        | App Expo SDK 54 (Android). Cámara del móvil siempre; gafas Meta cuando el APK incluye el SDK. |
| `vision-worker/` | Worker `cooweb-vision`: IA, Durable Object `VisionHub`, R2, panel `/`, escáner web `/scan`.   |

## Casos de uso incluidos

| Modo                | Para qué                                                                                                                      | Webhook                                 |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| **Matrículas**      | Leer y reportar matrículas (accesos, parkings, flotas, vigilancia). Deduplica 60 s, alerta si está en la lista de vigilancia. | `plate.detected`, `plate.watchlist_hit` |
| **Texto**           | OCR de carteles, etiquetas, albaranes, documentos.                                                                            | `vision.text`                           |
| **Escena**          | Descripción breve para personas ciegas o con baja visión (sector social).                                                     | `vision.scene`                          |
| **Seguridad (EPP)** | Casco / chaleco en obra o almacén; alerta si no cumple.                                                                       | `safety.check`                          |

Todas las respuestas llevan una frase (`speech`) que la app lee con la voz del móvil o con la voz IA. Con las gafas emparejadas por
Bluetooth, el audio sale por sus altavoces.

## Endpoints públicos

- Panel en vivo: `https://cooweb-vision.lc-45e.workers.dev/`
- Escáner web (cámara del navegador): `https://cooweb-vision.lc-45e.workers.dev/scan#k=<clave>`
- APK: `https://cooweb-vision.lc-45e.workers.dev/apk`

## Webhooks

Cada detección se entrega al inbox interno (`/hooks/inbox`, verifica la firma) y a las URLs que configures en el panel.

```http
POST <tu-url>
x-cooweb-event: plate.detected
x-cooweb-delivery: <uuid>
x-cooweb-signature: sha256=<hmac-sha256(body, WEBHOOK_SECRET)>

{ "type": "plate.detected", "id": "…", "created_at": "…",
  "data": { "value": "4821KLM", "confidence": 0.95, "speech": "Matrícula 4 8 2 1 K L M registrada.",
            "device": "fold-ab12", "source": "glasses", "location": { "lat": 39.98, "lng": -0.05 },
            "image_url": "https://…/media/frames/…jpg", "details": { "vehicle": { "type": "coche", "color": "rojo" } } } }
```

Reintentos: 4 intentos (0 s, 2 s, 10 s, 30 s) programados con alarmas del Durable Object.

## Desarrollo

```bash
# Backend
cd apps/vision-worker && npm i
npx wrangler deploy                          # CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID
npx wrangler secret put INGEST_KEY           # clave de la app / escáner
npx wrangler secret put WEBHOOK_SECRET       # firma HMAC de webhooks
VISION_KEY=<clave> npm run test:e2e          # 12 comprobaciones de punta a punta

# App
cd apps/vision && npm i
npx eas-cli build -p android --profile preview          # APK solo cámara del móvil
npx eas-cli build -p android --profile preview-glasses  # APK con gafas (ver abajo)
npx eas-cli update --channel preview --environment preview   # OTA de JS sin reinstalar
```

### Activar las gafas (perfil `preview-glasses`)

> Estado: APK con gafas publicado en `/apk` y `/apk/glasses` (build `d508aca1`). Dos arreglos fueron necesarios:
> el SDK se movió a `maven.pkg.github.com/meta/meta-wearables-dat-android` (la ruta `facebook/` da 404) y el
> código Kotlin del módulo 1.3.0 no compilaba contra el SDK 0.6.0 publicado (`DatResult`, `addStream` como
> extensión, `SessionError` en `core.types`, `services.camera`). La librería está corregida en `android/` y la
> app aplica el mismo arreglo al paquete npm con `patch-package` (`apps/vision/patches/`).

El SDK Android de Meta se descarga de GitHub Packages, que exige token aunque el paquete sea público. Crea en el proyecto EAS
(`expo.dev → cooweb/cooweb-vision → Environment variables → preview`):

- `GITHUB_ACTOR` = tu usuario de GitHub
- `GITHUB_TOKEN` = Personal Access Token (classic) con scope `read:packages` — visibilidad **Secret**

Después lanza `preview-glasses`. En el móvil: app **Meta AI** → Ajustes → Información de la app → toca **5 veces** el número de versión y activa **Modo desarrollador**; y en CooWeb
Vision → «Gafas Meta» → Registrar → Permiso → Conectar. El MockDeviceKit de Meta («Simular gafas») solo funciona en builds de depuración.
