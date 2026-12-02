import { Feather } from "@expo/vector-icons";
import * as Updates from "expo-updates";
import { useEffect, useState } from "react";
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { checkConnection } from "../api";
import { glassesAvailable } from "../glasses";
import type { Settings, VoiceEngine } from "../settings";
import { Btn, C } from "../theme";
import { speak } from "../voice";

const INTERVALS = [2000, 3000, 5000, 8000];
const VOICES: { id: VoiceEngine; label: string }[] = [
  { id: "device", label: "Voz del móvil" },
  { id: "ai", label: "Voz IA (Aura ES)" },
  { id: "off", label: "Silencio" },
];

export function SettingsModal({
  visible,
  onClose,
  settings,
  update,
}: {
  visible: boolean;
  onClose: () => void;
  settings: Settings;
  update: (p: Partial<Settings>) => void;
}) {
  const [draft, setDraft] = useState(settings);
  const [status, setStatus] = useState<string>("");
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (visible) {
      setDraft(settings);
      setStatus("");
    }
  }, [visible, settings]);

  const save = (p: Partial<Settings>) => {
    setDraft((d) => ({ ...d, ...p }));
    update(p);
  };

  const test = async () => {
    setChecking(true);
    const r = await checkConnection(draft);
    setStatus(r.message);
    setChecking(false);
  };

  const checkUpdate = async () => {
    try {
      const res = await Updates.checkForUpdateAsync();
      if (res.isAvailable) {
        setStatus("Descargando actualización…");
        await Updates.fetchUpdateAsync();
        await Updates.reloadAsync();
      } else setStatus("La app está al día ✓");
    } catch (err) {
      setStatus(`Actualizaciones: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="fullScreen"
    >
      <SafeAreaView style={styles.root} edges={["top", "bottom", "left", "right"]}>
        <View style={styles.head}>
          <Text style={styles.h1}>Ajustes</Text>
          <Pressable onPress={onClose} accessibilityLabel="Cerrar" hitSlop={12}>
            <Feather name="x" size={24} color={C.ink} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.label}>Servidor (Cloudflare Worker)</Text>
          <TextInput
            style={styles.input}
            value={draft.apiUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            onChangeText={(t) => setDraft((d) => ({ ...d, apiUrl: t }))}
            onEndEditing={() => save({ apiUrl: draft.apiUrl })}
          />
          <Text style={styles.label}>Clave de acceso</Text>
          <TextInput
            style={styles.input}
            value={draft.apiKey}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            onChangeText={(t) => setDraft((d) => ({ ...d, apiKey: t.trim() }))}
            onEndEditing={() => save({ apiKey: draft.apiKey })}
            placeholder="cv_…"
            placeholderTextColor={C.muted}
          />
          <Text style={styles.label}>Nombre del dispositivo</Text>
          <TextInput
            style={styles.input}
            value={draft.device}
            autoCapitalize="none"
            onChangeText={(t) => setDraft((d) => ({ ...d, device: t }))}
            onEndEditing={() => save({ device: draft.device.trim() || "fold" })}
          />
          <View style={styles.row}>
            <Btn
              label="Probar conexión"
              icon="wifi"
              onPress={test}
              busy={checking}
              style={{ flex: 1 }}
            />
            <Btn
              label="Panel web"
              icon="external-link"
              onPress={() => Linking.openURL(draft.apiUrl)}
              style={{ flex: 1 }}
            />
          </View>
          {status ? <Text style={styles.status}>{status}</Text> : null}

          <Text style={styles.label}>Frecuencia de análisis</Text>
          <View style={styles.seg}>
            {INTERVALS.map((ms) => (
              <Pressable
                key={ms}
                onPress={() => save({ intervalMs: ms })}
                style={[styles.segBtn, draft.intervalMs === ms && styles.segOn]}
              >
                <Text style={[styles.segText, draft.intervalMs === ms && styles.segTextOn]}>
                  {ms / 1000} s
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Respuesta por voz</Text>
          <View style={styles.seg}>
            {VOICES.map((v) => (
              <Pressable
                key={v.id}
                onPress={() => save({ voice: v.id })}
                style={[styles.segBtn, draft.voice === v.id && styles.segOn]}
              >
                <Text style={[styles.segText, draft.voice === v.id && styles.segTextOn]}>
                  {v.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <Btn
            label="Probar voz"
            icon="volume-2"
            onPress={() =>
              speak(
                "Hola, soy CooWeb Vision. Matrícula 4 8 2 1 K L M registrada.",
                draft.voice === "off" ? "device" : draft.voice,
                {
                  audioUrl: `${draft.apiUrl}/api/tts?k=${encodeURIComponent(draft.apiKey)}&text=${encodeURIComponent("Hola, soy CooWeb Vision. Matrícula 4 8 2 1 K L M registrada.")}`,
                  urgent: true,
                }
              )
            }
          />
          <Text style={styles.hint}>
            Con las gafas conectadas por Bluetooth, la voz sale por los altavoces de las gafas.
          </Text>

          <View style={[styles.row, { justifyContent: "space-between", marginTop: 10 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Adjuntar ubicación GPS</Text>
              <Text style={styles.hint}>Cada matrícula se reporta con coordenadas.</Text>
            </View>
            <Switch value={draft.gps} onValueChange={(v) => save({ gps: v })} />
          </View>

          <View style={styles.info}>
            <Text style={styles.hint}>
              Build:{" "}
              {glassesAvailable
                ? "con SDK de gafas Meta ✓"
                : "solo cámara del móvil (sin SDK de gafas)"}
              {"\n"}Versión {Updates.runtimeVersion ?? "dev"} · canal {Updates.channel ?? "—"} ·
              update {Updates.updateId?.slice(0, 8) ?? "embebido"}
            </Text>
            <Btn
              label="Buscar actualización OTA"
              icon="download-cloud"
              compact
              onPress={checkUpdate}
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  head: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: C.line,
  },
  h1: { color: C.ink, fontSize: 20, fontWeight: "800" },
  body: {
    padding: 18,
    gap: 8,
    paddingBottom: 40,
    maxWidth: 720,
    width: "100%",
    alignSelf: "center",
  },
  label: { color: C.ink, fontWeight: "700", marginTop: 10 },
  input: {
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.line,
    color: C.ink,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  row: { flexDirection: "row", gap: 10, alignItems: "center", marginTop: 8 },
  status: { color: C.brand, marginTop: 4 },
  seg: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  segBtn: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.panel2,
  },
  segOn: { backgroundColor: C.brand, borderColor: C.brand },
  segText: { color: C.ink, fontWeight: "600" },
  segTextOn: { color: "#fff" },
  hint: { color: C.muted, fontSize: 12.5 },
  info: {
    marginTop: 18,
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.line,
  },
});
