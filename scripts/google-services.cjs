// Used by app.config.js (CommonJS so both Expo's config loader and the node tests load it).
const fs = require('fs');

/**
 * True when the google-services.json at `file` has an Android client for `pkg`. The
 * google-services Gradle plugin fails the build ("No matching client found") otherwise, so
 * a build for another package (e.g. the dev app) must not get the file. A missing or
 * unreadable file is false.
 */
function hasAndroidClient(file, pkg) {
  try {
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    return (
      Array.isArray(json?.client) &&
      json.client.some((c) => c?.client_info?.android_client_info?.package_name === pkg)
    );
  } catch {
    return false;
  }
}

module.exports = { hasAndroidClient };
