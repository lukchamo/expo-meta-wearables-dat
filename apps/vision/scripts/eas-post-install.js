/**
 * EAS hook (eas-build-post-install).
 * Phone-only builds keep `expo-meta-wearables-dat` out of autolinking (its Android SDK
 * lives on GitHub Packages and needs a token). When EMWDAT_ENABLED=1 we link it.
 */
const fs = require("fs");
const path = require("path");

if (process.env.EMWDAT_ENABLED !== "1") {
  console.log("[cooweb-vision] Phone-only build: Meta Wearables SDK excluded from autolinking.");
  process.exit(0);
}
if (!process.env.GITHUB_TOKEN) {
  console.error(
    "[cooweb-vision] EMWDAT_ENABLED=1 but GITHUB_TOKEN is missing (needs read:packages for GitHub Packages)."
  );
  process.exit(1);
}
const file = path.join(__dirname, "..", "package.json");
const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
const exclude = pkg.expo?.autolinking?.exclude ?? [];
pkg.expo.autolinking.exclude = exclude.filter((name) => name !== "expo-meta-wearables-dat");
fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n");
console.log("[cooweb-vision] Glasses build: Meta Wearables SDK linked.");
