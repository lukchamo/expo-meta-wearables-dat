import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import * as Speech from "expo-speech";

import type { VoiceEngine } from "./settings";

let player: AudioPlayer | null = null;
let audioModeSet = false;

async function ensureAudioMode() {
  if (audioModeSet) return;
  audioModeSet = true;
  try {
    // Media audio follows the active output: phone speaker or the glasses over Bluetooth.
    await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "duckOthers" });
  } catch {
    // ignore
  }
}

/**
 * Speak feedback. Alerts interrupt whatever is playing; normal messages are skipped
 * if something is already being said (avoids a backlog while streaming).
 */
export async function speak(
  text: string | null | undefined,
  engine: VoiceEngine,
  opts: { audioUrl?: string | null; urgent?: boolean } = {}
) {
  if (!text || engine === "off") return;
  await ensureAudioMode();

  if (engine === "ai" && opts.audioUrl) {
    try {
      if (player) {
        if (player.playing && !opts.urgent) return;
        player.remove();
      }
      player = createAudioPlayer({ uri: opts.audioUrl });
      player.play();
      return;
    } catch {
      // fall back to device voice
    }
  }

  const busy = await Speech.isSpeakingAsync().catch(() => false);
  if (busy) {
    if (!opts.urgent) return;
    Speech.stop();
  }
  Speech.speak(text, { language: "es-ES", rate: 1.0, pitch: 1.0 });
}

export function stopSpeaking() {
  Speech.stop();
  try {
    player?.pause();
  } catch {
    // ignore
  }
}
