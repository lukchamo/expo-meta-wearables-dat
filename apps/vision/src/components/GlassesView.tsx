/**
 * Meta glasses source (only mounted when the EMWDAT native module is in the build).
 * Live preview via EMWDATStreamView; frames for AI are taken with capturePhoto().
 */
import type { PhotoData } from "expo-meta-wearables-dat";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";

import { loadGlasses } from "../glasses";
import { Btn, C, Pill } from "../theme";
import type { CaptureHandle } from "./PhoneCamera";

export const GlassesView = forwardRef<CaptureHandle, { onLog: (msg: string) => void }>(
  function GlassesView({ onLog }, ref) {
    const g = loadGlasses()!;
    const pending = useRef<((p: PhotoData | null) => void) | null>(null);
    const [sessionId, setSessionId] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [mockId, setMockId] = useState<string | null>(null);

    const wear = g.useMetaWearables({
      logLevel: "info",
      onPhotoCaptured: (photo) => {
        pending.current?.(photo);
        pending.current = null;
      },
      onRegistrationStateChange: (s) => onLog(`Gafas: registro → ${s}`),
      onStreamStateChange: (s) => onLog(`Gafas: stream → ${s}`),
      onLinkStateChange: (id, s) => onLog(`Gafas ${id.slice(0, 6)}… → ${s}`),
      onStreamError: (e) => onLog(`Gafas: error de stream ${"type" in e ? e.type : ""}`),
    });

    const streamRef = useRef(wear.streamState);
    streamRef.current = wear.streamState;

    useImperativeHandle(
      ref,
      () => ({
        capture: async () => {
          if (streamRef.current !== "streaming") return null;
          const photo = await new Promise<PhotoData | null>((resolve) => {
            pending.current = resolve;
            setTimeout(() => {
              if (pending.current === resolve) {
                pending.current = null;
                resolve(null);
              }
            }, 8000);
            wear.capturePhoto("jpeg").catch(() => {
              pending.current = null;
              resolve(null);
            });
          });
          if (!photo?.filePath) return null;
          return photo.filePath.startsWith("file://") ? photo.filePath : `file://${photo.filePath}`;
        },
      }),
      [wear]
    );

    const run = useCallback(
      async (label: string, fn: () => Promise<unknown>) => {
        setBusy(label);
        try {
          await fn();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          onLog(`Gafas: ${label} falló — ${msg}`);
          Alert.alert("Gafas Meta", msg);
        } finally {
          setBusy(null);
        }
      },
      [onLog]
    );

    const startStream = () =>
      run("Conectar", async () => {
        if (wear.permissionStatus !== "granted") {
          const st = await wear.requestPermission("camera");
          if (st !== "granted")
            throw new Error("Las gafas necesitan permiso de cámara (acéptalo en la app Meta AI).");
        }
        const id = await wear.createSession();
        setSessionId(id);
        await wear.startSession(id);
        await wear.addStreamToSession(id, { resolution: "medium", frameRate: 15 });
      });

    const stopStream = () =>
      run("Detener", async () => {
        if (sessionId) await wear.stopSession(sessionId);
        setSessionId(null);
      });

    // Simulated glasses: Meta MockDeviceKit using the phone's back camera as the glasses feed
    const simulate = () =>
      run("Simular", async () => {
        await wear.enableMockDeviceKit({
          initiallyRegistered: true,
          initialPermissionsGranted: true,
        });
        const id = await wear.pairMockDevice();
        await g.mockDevicePowerOn(id);
        await g.mockDeviceUnfold(id);
        await g.mockDeviceDon(id);
        await wear.mockDeviceSetCameraFeedFromCamera(id, "back");
        setMockId(id);
        onLog("Gafas simuladas listas (MockDeviceKit + cámara trasera)");
        await wear.refreshDevices();
      });

    useEffect(() => {
      return () => {
        if (sessionId) g.stopSession(sessionId).catch(() => {});
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const streaming = wear.streamState === "streaming";
    const device = wear.devices[0];

    return (
      <View style={StyleSheet.absoluteFill}>
        <g.EMWDATStreamView
          isActive={!!sessionId}
          resizeMode="cover"
          style={StyleSheet.absoluteFill}
        />
        {!streaming && (
          <ScrollView contentContainerStyle={styles.setup} style={StyleSheet.absoluteFill}>
            <Text style={styles.title}>Gafas Meta</Text>
            <Step
              n={1}
              done={wear.registrationState === "registered"}
              label={`Registrar app en Meta AI (${wear.registrationState})`}
              action={
                wear.registrationState !== "registered" ? (
                  <Btn
                    compact
                    label="Registrar"
                    icon="link"
                    busy={busy === "Registrar"}
                    disabled={!wear.isConfigured}
                    onPress={() => run("Registrar", wear.startRegistration)}
                  />
                ) : null
              }
            />
            <Step
              n={2}
              done={!!device && device.linkState === "connected"}
              label={
                device ? `${device.name} · ${device.linkState}` : "Gafas encendidas y emparejadas"
              }
              action={
                <Btn
                  compact
                  label="Buscar"
                  icon="refresh-cw"
                  onPress={() => run("Buscar", wear.refreshDevices)}
                />
              }
            />
            <Step
              n={3}
              done={wear.permissionStatus === "granted"}
              label={`Permiso de cámara de las gafas (${wear.permissionStatus})`}
              action={
                wear.permissionStatus !== "granted" ? (
                  <Btn
                    compact
                    label="Pedir"
                    icon="unlock"
                    onPress={() => run("Permiso", () => wear.requestPermission("camera"))}
                  />
                ) : null
              }
            />
            <View style={styles.row}>
              <Btn
                label="Conectar cámara de las gafas"
                icon="video"
                variant="primary"
                busy={busy === "Conectar"}
                onPress={startStream}
                disabled={!wear.isConfigured}
                style={{ flex: 1 }}
              />
            </View>
            <Text style={styles.hint}>
              En la app Meta AI: Ajustes → Información de la app → toca 5 veces la versión y activa
              «Modo desarrollador». Luego: Registrar → Pedir permiso → Conectar.
            </Text>
            {/* Meta's MockDeviceKit is only available in debug builds */}
            {__DEV__ ? (
              <Btn
                label={mockId ? "Gafas simuladas activas" : "Simular gafas con la cámara del móvil"}
                icon="cpu"
                busy={busy === "Simular"}
                onPress={simulate}
                disabled={!wear.isConfigured || !!mockId}
              />
            ) : null}
            {wear.configError ? (
              <Text style={[styles.hint, { color: C.bad }]}>{wear.configError.message}</Text>
            ) : null}
          </ScrollView>
        )}
        {streaming && (
          <View style={styles.topBar}>
            <Pill label={`Gafas · ${device?.name ?? "stream"}`} color={C.ok} icon="video" />
            <Btn
              compact
              label="Desconectar"
              icon="x"
              variant="danger"
              onPress={stopStream}
              busy={busy === "Detener"}
            />
          </View>
        )}
      </View>
    );
  }
);

function Step({
  n,
  done,
  label,
  action,
}: {
  n: number;
  done: boolean;
  label: string;
  action?: React.ReactNode;
}) {
  return (
    <View style={styles.step}>
      <View style={[styles.num, done && { backgroundColor: C.ok, borderColor: C.ok }]}>
        <Text style={styles.numText}>{done ? "✓" : n}</Text>
      </View>
      <Text style={styles.stepLabel} numberOfLines={2}>
        {label}
      </Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  setup: {
    padding: 16,
    gap: 10,
    backgroundColor: "rgba(11,16,32,0.92)",
    flexGrow: 1,
    justifyContent: "center",
  },
  title: { color: C.ink, fontSize: 18, fontWeight: "800", marginBottom: 4 },
  step: { flexDirection: "row", alignItems: "center", gap: 10 },
  num: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: C.muted,
    alignItems: "center",
    justifyContent: "center",
  },
  numText: { color: C.ink, fontWeight: "800", fontSize: 12 },
  stepLabel: { color: C.ink, flex: 1, fontSize: 14 },
  row: { flexDirection: "row", marginTop: 6 },
  hint: { color: C.muted, fontSize: 12.5 },
  topBar: {
    position: "absolute",
    top: 10,
    left: 10,
    right: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
});
