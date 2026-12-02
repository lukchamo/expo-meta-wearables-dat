/**
 * Meta moved the DAT Android SDK from github.com/facebook/… to github.com/meta/….
 * The published expo-meta-wearables-dat@1.3.0 plugin still points GitHub Packages at the old
 * owner, which now returns 404. Rewrite the repository URL in android/build.gradle.
 */
const { withProjectBuildGradle } = require("expo/config-plugins");

const OLD = "maven.pkg.github.com/facebook/meta-wearables-dat-android";
const NEW = "maven.pkg.github.com/meta/meta-wearables-dat-android";

module.exports = function withMetaMavenRepo(config) {
  return withProjectBuildGradle(config, (cfg) => {
    cfg.modResults.contents = cfg.modResults.contents.split(OLD).join(NEW);
    return cfg;
  });
};
