import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import * as Location from "expo-location";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  Vibration,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { ApiError, sendFrame, type FrameResult } from "./src/api";
import { GlassesView } from "./src/components/GlassesView";
import { PhoneCamera, type CaptureHandle } from "./src/components/PhoneCamera";
import { SettingsModal } from "./src/components/SettingsModal";
import { glassesAvailable } from "./src/glasses";
import { MODES, useSettings, type Mode, type Source } from "./src/settings";
import { Btn, C, Card, Pill, Plate } from "./src/theme";
import { speak, stopSpeaking } from "./src/voice";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function shrink(uri: string): Promise<string> {
  try {
    const ctx = ImageManipulator.manipulate(uri);
    ctx.resize({ width: 1024 });
    const img = await ctx.renderAsync();
    const out = await img.saveAsync({ compress: 0.72, format: SaveFormat.JPEG });
    return out.uri;
  } catch {
    return uri;
  }
}

interface LogLine {
  id: number;
  at: number;
  text: string;
  color?: string;
}
let seq = 0;

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}

function Main() {
  const { settings, update, loaded } = useSettings();
  const { width, height } = useWindowDimensions();
  const wide = width >= 700 && width > height * 0.9; // Fold unfolded / landscape

  const [source, setSource] = useState<Source>("phone");
  const [mode, setMode] = useState<Mode>("placas");
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<FrameResult | null>(null);
  const [feed, setFeed] = useState<FrameResult[]>([]);
  const [log, setLog] = useState<LogLine[]>([]);
  const [stats, setStats] = useState({ frames: 0, latency: 0, errors: 0 });
  const [error, setError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const captureRef = useRef<CaptureHandle>(null);
  const location = useRef<{ lat: number; lng: number } | null>(null);

  const addLog = useCallback((text: string, color?: string) => {
    setLog((prev) => [{ id: ++seq, at: Date.now(), text, color }, ...prev].slice(0, 40));
  }, []);

  // Ask for the key on first launch if the build has none
  useEffect(() => {
    if (loaded && !settings.apiKey) setShowSettings(true);
  }, [loaded, settings.apiKey]);

  // GPS
  useEffect(() => {
    if (!settings.gps) return;
    let sub: Location.LocationSubscription | null = null;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        addLog("Ubicación denegada", C.warn);
        return;
      }
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 10_000, distanceInterval: 10 },
        (pos) => {
          location.current = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        }
      );
    })();
    return () => sub?.remove();
  }, [settings.gps, addLog]);

  // Keep the screen on while scanning
  useEffect(() => {
    if (scanning) activateKeepAwakeAsync("scan").catch(() => {});
    else deactivateKeepAwake("scan");
  }, [scanning]);

  const handleResult = useCallback(
    (res: FrameResult) => {
      setLast(res);
      setError(null);
      setStats((s) => ({
        frames: s.frames + 1,
        latency: Math.round((s.latency * s.frames + (res.roundTripMs ?? 0)) / (s.frames + 1)),
        errors: s.errors,
      }));
      if (res.events.length) {
        setFeed((prev) => [res, ...prev].slice(0, 30));
        Haptics.notificationAsync(
          res.alerts.length
            ? Haptics.NotificationFeedbackType.Warning
            : Haptics.NotificationFeedbackType.Success
        ).catch(() => {});
      }
      if (res.alerts.length) Vibration.vibrate([0, 250, 120, 250]);
      if (res.speech)
        speak(res.speech, settings.voice, {
          audioUrl: res.audioUrl,
          urgent: res.alerts.length > 0,
        });
      addLog(
        `${res.mode}: ${res.events.length ? res.events.map((e) => e.value ?? e.summary).join(", ") : res.repeats.length ? "repetida" : res.summary} · ${res.roundTripMs} ms`,
        res.alerts.length ? C.bad : res.events.length ? C.ok : undefined
      );
    },
    [settings.voice, addLog]
  );

  const analyzeOnce = useCallback(async (): Promise<boolean> => {
    const uri = await captureRef.current?.capture();
    if (!uri) return false;
    const small = await shrink(uri);
    const loc = settings.gps ? location.current : null;
    const res = await sendFrame(settings, small, { mode, source, lat: loc?.lat, lng: loc?.lng });
    handleResult(res);
    return true;
  }, [settings, mode, source, handleResult]);

  // Scanning loop
  useEffect(() => {
    if (!scanning) return;
    let cancelled = false;
    (async () => {
      while (!cancelled) {
        const t0 = Date.now();
        try {
          const ok = await analyzeOnce();
          if (!ok) await sleep(600);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setError(msg);
          setStats((s) => ({ ...s, errors: s.errors + 1 }));
          addLog(`Error: ${msg}`, C.bad);
          if (err instanceof ApiError && err.status === 401) {
            setScanning(false);
            setShowSettings(true);
            break;
          }
        }
        await sleep(Math.max(250, settings.intervalMs - (Date.now() - t0)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [scanning, analyzeOnce, settings.intervalMs, addLog]);

  const toggleScan = () => {
    if (scanning) {
      setScanning(false);
      stopSpeaking();
      speak("Escaneo detenido", settings.voice, { urgent: true });
    } else {
      setScanning(true);
      speak(`Escaneando ${MODES.find((m) => m.id === mode)?.label ?? ""}`, settings.voice, {
        urgent: true,
      });
    }
  };

  const single = async () => {
    setBusy(true);
    try {
      const ok = await analyzeOnce();
      if (!ok)
        addLog(
          source === "glasses"
            ? "Conecta primero la cámara de las gafas"
            : "La cámara no está lista",
          C.warn
        );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      addLog(`Error: ${msg}`, C.bad);
    } finally {
      setBusy(false);
    }
  };

  const preview = (
    <View
      style={[
        styles.preview,
        wide ? { flex: 1 } : { height: Math.min(height * 0.42, width * 1.1) },
      ]}
    >
      {source === "phone" || !glassesAvailable ? (
        source === "glasses" ? (
          <View style={[StyleSheet.absoluteFill, styles.noGlasses]}>
            <Feather name="alert-circle" size={28} color={C.warn} />
            <Text style={styles.noGlassesTitle}>
              Esta build no incluye el SDK de las gafas Meta
            </Text>
            <Text style={styles.noGlassesText}>
              Usa la cámara del móvil para probar todo el flujo (IA, Durable Object, webhooks y
              voz). La versión con gafas se publica en el panel web cuando esté lista.
            </Text>
            <Btn
              label="Usar cámara del móvil"
              icon="smartphone"
              onPress={() => setSource("phone")}
            />
          </View>
        ) : (
          <PhoneCamera ref={captureRef} active={!showSettings} />
        )
      ) : (
        <GlassesView ref={captureRef} onLog={addLog} />
      )}
      {(source === "phone" || scanning) && (
        <View style={styles.hud} pointerEvents="none">
          <Pill label={scanning ? "● Escaneando" : "En pausa"} color={scanning ? C.ok : C.muted} />
          {last ? <Pill label={`${last.roundTripMs} ms`} color={C.brand} icon="zap" /> : null}
        </View>
      )}
      {mode === "placas" && scanning && <View style={styles.reticle} pointerEvents="none" />}
    </View>
  );

  const controls = (
    <View style={{ gap: 12 }}>
      <View style={styles.segment}>
        {(["phone", "glasses"] as Source[]).map((s) => (
          <Pressable
            key={s}
            onPress={() => {
              setScanning(false);
              setSource(s);
            }}
            style={[styles.segBtn, source === s && styles.segOn]}
            accessibilityRole="button"
          >
            <Feather
              name={s === "phone" ? "smartphone" : "eye"}
              size={16}
              color={source === s ? "#fff" : C.ink}
            />
            <Text style={[styles.segText, source === s && { color: "#fff" }]}>
              {s === "phone" ? "Cámara móvil" : "Gafas Meta"}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.modes}>
        {MODES.map((m) => (
          <Pressable
            key={m.id}
            onPress={() => setMode(m.id)}
            style={[styles.mode, mode === m.id && styles.modeOn]}
            accessibilityRole="button"
            accessibilityLabel={m.label}
          >
            <Feather name={m.icon as never} size={18} color={mode === m.id ? "#fff" : C.ink} />
            <Text style={[styles.modeText, mode === m.id && { color: "#fff" }]}>{m.label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.hint}>{MODES.find((m) => m.id === mode)?.hint}</Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Btn
          label={scanning ? "Detener" : "Escanear en vivo"}
          icon={scanning ? "pause" : "play"}
          variant={scanning ? "danger" : "primary"}
          onPress={toggleScan}
          style={{ flex: 1.4 }}
        />
        <Btn
          label="Una foto"
          icon="aperture"
          onPress={single}
          busy={busy}
          disabled={scanning}
          style={{ flex: 1 }}
        />
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );

  const result = (
    <Card
      title="Último resultado"
      right={last ? <Text style={styles.meta}>IA {last.aiLatencyMs} ms</Text> : null}
    >
      {!last ? (
        <Text style={styles.hint}>
          Apunta a una matrícula y pulsa «Escanear en vivo». Cada {settings.intervalMs / 1000} s se
          envía un frame a Workers AI.
        </Text>
      ) : (
        <View style={{ gap: 8 }}>
          {last.plates.length > 0 && (
            <View style={styles.plates}>
              {last.plates.map((p) => (
                <View key={p.text} style={{ gap: 2 }}>
                  <Plate text={p.text} big />
                  <Text style={styles.meta}>
                    {Math.round(p.confidence * 100)}%{p.vehicle?.type ? ` · ${p.vehicle.type}` : ""}
                    {p.vehicle?.color ? ` ${p.vehicle.color}` : ""}
                    {last.repeats.includes(p.text) ? " · ya registrada" : ""}
                    {last.alerts.includes(p.text) ? " · ⚠️ VIGILANCIA" : ""}
                  </Text>
                </View>
              ))}
            </View>
          )}
          <Text style={[styles.summary, last.alerts.length > 0 && { color: C.bad }]}>
            {last.text && last.mode === "texto" ? last.text : last.summary}
          </Text>
          {last.speech ? (
            <Pressable
              onPress={() =>
                speak(last.speech, settings.voice === "off" ? "device" : settings.voice, {
                  audioUrl: last.audioUrl,
                  urgent: true,
                })
              }
              style={styles.speech}
            >
              <Feather name="volume-2" size={14} color={C.brand} />
              <Text style={styles.speechText}>{last.speech}</Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </Card>
  );

  const feedCard = (
    <Card
      title={`Reportadas (${feed.length})`}
      right={
        <Text style={styles.meta}>
          {stats.frames} frames · {stats.latency} ms
        </Text>
      }
    >
      {feed.length === 0 ? (
        <Text style={styles.hint}>
          Las detecciones nuevas aparecen aquí y en el panel web al instante.
        </Text>
      ) : (
        feed.map((r) => (
          <View
            key={r.id}
            style={[
              styles.feedRow,
              r.alerts.length > 0 && { backgroundColor: "rgba(239,68,68,0.12)" },
            ]}
          >
            <Image source={{ uri: r.imageUrl }} style={styles.thumb} />
            <View style={{ flex: 1, gap: 3 }}>
              {r.plates.length ? (
                <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                  {r.events
                    .filter((e) => e.kind === "plate")
                    .map((e) => (
                      <Plate key={e.id} text={e.value ?? ""} />
                    ))}
                </View>
              ) : null}
              <Text style={styles.feedText} numberOfLines={2}>
                {r.events.map((e) => e.summary).join(" · ")}
              </Text>
              <Text style={styles.meta}>
                {new Date(r.at ?? Date.now()).toLocaleTimeString("es-ES")} ·{" "}
                {r.source === "glasses" ? "Gafas" : "Móvil"}
              </Text>
            </View>
          </View>
        ))
      )}
    </Card>
  );

  const logCard = (
    <Card title="Registro">
      {log.slice(0, 12).map((l) => (
        <Text
          key={l.id}
          style={[styles.logLine, l.color ? { color: l.color } : null]}
          numberOfLines={2}
        >
          {new Date(l.at).toLocaleTimeString("es-ES")} {l.text}
        </Text>
      ))}
      {log.length === 0 && <Text style={styles.hint}>Sin actividad todavía.</Text>}
    </Card>
  );

  return (
    <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={styles.logo}>
            <Feather name="eye" size={18} color="#fff" />
          </View>
          <View>
            <Text style={styles.title}>CooWeb Vision</Text>
            <Text style={styles.subtitle}>Workers AI · Durable Objects</Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: 6 }}>
          <Pressable
            onPress={() => Linking.openURL(settings.apiUrl)}
            style={styles.iconBtn}
            accessibilityLabel="Abrir panel web"
          >
            <Feather name="monitor" size={20} color={C.ink} />
          </Pressable>
          <Pressable
            onPress={() => setShowSettings(true)}
            style={styles.iconBtn}
            accessibilityLabel="Ajustes"
          >
            <Feather name="settings" size={20} color={C.ink} />
          </Pressable>
        </View>
      </View>

      {wide ? (
        <View style={styles.wide}>
          <View style={{ flex: 1.25, gap: 12 }}>
            {preview}
            {controls}
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
            {result}
            {feedCard}
            {logCard}
          </ScrollView>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.narrow}>
          {preview}
          {controls}
          {result}
          {feedCard}
          {logCard}
        </ScrollView>
      )}

      <SettingsModal
        visible={showSettings}
        onClose={() => setShowSettings(false)}
        settings={settings}
        update={update}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  logo: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: C.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: C.ink, fontSize: 18, fontWeight: "800" },
  subtitle: { color: C.muted, fontSize: 11.5 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.line,
  },
  wide: { flex: 1, flexDirection: "row", gap: 16, paddingHorizontal: 16, paddingBottom: 16 },
  narrow: { paddingHorizontal: 14, paddingBottom: 40, gap: 12 },
  preview: {
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "#000",
    borderWidth: 1,
    borderColor: C.line,
  },
  hud: { position: "absolute", left: 10, bottom: 10, flexDirection: "row", gap: 6 },
  reticle: {
    position: "absolute",
    left: "18%",
    right: "18%",
    top: "38%",
    height: "24%",
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.55)",
    borderRadius: 10,
    borderStyle: "dashed",
  },
  noGlasses: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 22,
    backgroundColor: C.panel2,
  },
  noGlassesTitle: { color: C.ink, fontWeight: "800", fontSize: 16, textAlign: "center" },
  noGlassesText: { color: C.muted, textAlign: "center", fontSize: 13.5 },
  segment: {
    flexDirection: "row",
    backgroundColor: C.panel,
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    borderColor: C.line,
  },
  segBtn: {
    flex: 1,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    borderRadius: 10,
  },
  segOn: { backgroundColor: C.brand },
  segText: { color: C.ink, fontWeight: "700" },
  modes: { flexDirection: "row", gap: 8 },
  mode: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.line,
  },
  modeOn: { backgroundColor: "#1d4ed8", borderColor: "#1d4ed8" },
  modeText: { color: C.ink, fontSize: 12.5, fontWeight: "700" },
  hint: { color: C.muted, fontSize: 13 },
  error: { color: C.bad, fontSize: 13 },
  meta: { color: C.muted, fontSize: 12 },
  plates: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  summary: { color: C.ink, fontSize: 16, lineHeight: 22 },
  speech: {
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-start",
    padding: 10,
    borderRadius: 10,
    backgroundColor: C.panel2,
  },
  speechText: { color: C.brand, flex: 1, fontSize: 13.5 },
  feedRow: {
    flexDirection: "row",
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderColor: C.line,
    borderRadius: 8,
  },
  thumb: { width: 84, height: 58, borderRadius: 8, backgroundColor: "#000" },
  feedText: { color: C.ink, fontSize: 13.5 },
  logLine: { color: C.muted, fontSize: 12, fontFamily: "monospace", marginBottom: 2 },
});
