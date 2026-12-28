# Releasing the Android app

The production APK is installed outside the Play Store and updates itself. Design:
`docs/superpowers/specs/2026-11-07-in-app-updates-design.md`.

## One-time setup

1. Create an access token at expo.dev → Account settings → Access tokens, and add it to
   this repo as the Actions secret `EXPO_TOKEN`.
2. Back up the signing key: `npx eas-cli credentials` → Android → production →
   download the keystore, and keep the file and its passwords somewhere safe. An APK
   signed with another key cannot update the installed app.
3. Install the first APK that contains the updater by hand. Every later release then
   updates in the app.
4. Server push (FCM): in the Firebase console add the Android app `com.elabins.pika` and
   download `google-services.json`. It is not committed (public repo). Upload it as an EAS
   **file** environment variable named `GOOGLE_SERVICES_JSON` for the production
   environment:
   `npx eas-cli env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --environment production --visibility secret`.
   For local builds, put the file at `./google-services.json` (gitignored). A build without
   it still works, just without server pushes. The file is left out of the runtime
   fingerprint (`.fingerprintignore`), so OTA updates published without it still match.

   `app.config.js` only uses the file when it has a client for the build's package. Dev
   builds (`APP_ENV=development`, package `com.elabins.pika.dev`) therefore build without
   it and get no server pushes. To test pushes in a dev build, add the Android app
   `com.elabins.pika.dev` to the same Firebase project, download the file again (it then
   has both apps) and replace the local file and the EAS variable with it.

## Native change → new APK

Actions → **Release APK** → Run workflow, with release notes and, if older installs must
not keep running, **Mandatory**.

Optionally type a **version** (e.g. `1.2.0`); left empty, the patch number goes up
(1.1.0 → 1.1.1). The workflow commits that to `app.config.js` on `main` ("chore: release
1.1.1"), builds the `production-apk` profile on EAS (the version code goes up by one each
time), creates the GitHub release `v<version>-<code>` with the APK, and updates
`latest.json` on the `app-manifest` release. Apps check a few seconds after starting and
whenever they come back to the foreground (at most every 30 minutes); Settings → Check for
updates finds it at once. Pull `main` afterwards: the workflow pushed the version commit.

## JS-only change → OTA update

Actions → **Publish OTA update** → Run workflow, with a message and optionally
**Mandatory**.

It runs `eas update --channel production`. Apps download it in the background and offer
**Restart**; it applies on the next start anyway. A mandatory one is loaded before the
app can be used. OTA updates only reach APKs with the same native code (runtime
fingerprint); after a native change, release an APK.

## Do not

- Delete the `app-manifest` release or its `latest.json`.
- Build `production-apk` by hand and share it: it takes a version code the GitHub
  release does not know about. Use the workflow.
