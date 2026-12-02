/**
 * Optional access to the Meta Wearables DAT native module.
 * The phone-only APK excludes it from autolinking, so we must never import the
 * package statically: its module scope calls requireNativeModule("EMWDAT").
 */
import { requireOptionalNativeModule } from "expo";

export const glassesAvailable = requireOptionalNativeModule("EMWDAT") != null;

type Lib = typeof import("expo-meta-wearables-dat");
let lib: Lib | null = null;

export function loadGlasses(): Lib | null {
  if (!glassesAvailable) return null;
  if (!lib) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    lib = require("expo-meta-wearables-dat") as Lib;
  }
  return lib;
}
