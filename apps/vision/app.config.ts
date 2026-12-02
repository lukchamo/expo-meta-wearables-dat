import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * EMWDAT_ENABLED=1 → build includes the Meta Wearables DAT SDK (glasses).
 * Requires GITHUB_ACTOR + GITHUB_TOKEN (read:packages) as EAS environment variables,
 * because the Android SDK is served from GitHub Packages.
 * Without it the app still works with the phone camera.
 */
const GLASSES = process.env.EMWDAT_ENABLED === "1";
const EAS_PROJECT_ID = "c511dc3f-32d6-4ea8-b064-b6ef206ba7ed"; // @cooweb/cooweb-vision
const SCHEME = "coowebvision";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "CooWeb Vision",
  slug: "cooweb-vision",
  owner: "cooweb",
  version: "1.0.0",
  orientation: "default",
  icon: "./assets/icon.png",
  scheme: SCHEME,
  userInterfaceStyle: "dark",
  newArchEnabled: true,
  backgroundColor: "#0b1020",
  splash: {
    image: "./assets/splash-icon.png",
    resizeMode: "contain",
    backgroundColor: "#0b1020",
  },
  runtimeVersion: { policy: "appVersion" },
  updates: EAS_PROJECT_ID ? { url: `https://u.expo.dev/${EAS_PROJECT_ID}` } : undefined,
  android: {
    package: "co.cooweb.vision",
    versionCode: 2,
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#2563eb",
    },
    edgeToEdgeEnabled: true,
    predictiveBackGestureEnabled: false,
    permissions: [
      "android.permission.CAMERA",
      "android.permission.ACCESS_FINE_LOCATION",
      "android.permission.ACCESS_COARSE_LOCATION",
      "android.permission.VIBRATE",
      "android.permission.INTERNET",
    ],
  },
  ios: {
    bundleIdentifier: "co.cooweb.vision",
    supportsTablet: true,
  },
  web: { favicon: "./assets/favicon.png" },
  plugins: [
    [
      "expo-camera",
      {
        cameraPermission:
          "CooWeb Vision usa la cámara para leer matrículas, texto y describir la escena.",
        recordAudioAndroid: false,
      },
    ],
    [
      "expo-location",
      {
        locationWhenInUsePermission:
          "CooWeb Vision adjunta la ubicación a cada matrícula reportada.",
      },
    ],
    "expo-audio",
    ["expo-build-properties", { android: { minSdkVersion: 31 } }],
    ...(GLASSES
      ? ([
          // Meta moved the SDK repo to github.com/meta — rewrite the Maven URL of plugin 1.3.0.
          // Listed first on purpose: Expo runs mods in reverse order, so this one runs last.
          "./plugins/withMetaMavenRepo",
          [
            "expo-meta-wearables-dat",
            {
              urlScheme: SCHEME,
              bluetoothUsageDescription: "CooWeb Vision se conecta por Bluetooth a tus gafas Meta.",
            },
          ],
        ] as ExpoConfig["plugins"] & object)
      : []),
  ],
  extra: {
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
    apiUrl: process.env.VISION_API_URL ?? "https://cooweb-vision.lc-45e.workers.dev",
    apiKey: process.env.VISION_API_KEY ?? "",
    glassesBuild: GLASSES,
  },
});
