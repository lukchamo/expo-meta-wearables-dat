import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { useCallback, useEffect, useState } from "react";

export type Mode = "placas" | "texto" | "escena" | "epp";
export type VoiceEngine = "device" | "ai" | "off";
export type Source = "phone" | "glasses";

export interface Settings {
  apiUrl: string;
  apiKey: string;
  device: string;
  intervalMs: number;
  voice: VoiceEngine;
  gps: boolean;
}

const extra = (Constants.expoConfig?.extra ?? {}) as {
  apiUrl?: string;
  apiKey?: string;
  glassesBuild?: boolean;
};

export const GLASSES_BUILD = !!extra.glassesBuild;

export const MODES: { id: Mode; label: string; icon: string; hint: string }[] = [
  {
    id: "placas",
    label: "Matrículas",
    icon: "truck",
    hint: "Lee y reporta matrículas de vehículos",
  },
  { id: "texto", label: "Texto", icon: "type", hint: "Lee carteles, etiquetas y documentos" },
  { id: "escena", label: "Escena", icon: "eye", hint: "Describe el entorno (accesibilidad)" },
  { id: "epp", label: "Seguridad", icon: "shield", hint: "Revisa casco y chaleco (EPP)" },
];

const DEFAULTS: Settings = {
  apiUrl: extra.apiUrl ?? "https://cooweb-vision.lc-45e.workers.dev",
  apiKey: extra.apiKey ?? "",
  device: `fold-${Math.random().toString(36).slice(2, 6)}`,
  intervalMs: 3000,
  voice: "device",
  gps: false,
};

const KEY = "cooweb-vision:settings:v1";

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) {
          const saved = JSON.parse(raw) as Partial<Settings>;
          // Build-time key wins if the saved one is empty
          setSettings({ ...DEFAULTS, ...saved, apiKey: saved.apiKey || DEFAULTS.apiKey });
        } else {
          AsyncStorage.setItem(KEY, JSON.stringify(DEFAULTS)).catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch, apiUrl: (patch.apiUrl ?? prev.apiUrl).replace(/\/+$/, "") };
      AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  return { settings, update, loaded };
}
