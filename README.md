# Snagly Browser (Android)

Basic Android browser (GeckoView / Firefox engine) with the **Snagly** extension built in.
The Snagly icon sits at the right end of the URL bar; tap it to open the extension popup.
Downloads are saved to `Downloads/Snagly/`.

## Build the APK on GitHub
1. Create a new GitHub repo and push this folder to `main`.
2. Open the **Actions** tab -> **Build APK** (runs automatically on push, or press *Run workflow*).
3. When it is green, open the run and download the **SnaglyBrowser-apk** artifact (zip containing `SnaglyBrowser.apk`).
4. Optional: `git tag v1.0.0 && git push --tags` also attaches the APK to a GitHub Release.

Requires Android 10+ (arm64).

## Updating the extension
Replace the files in `app/src/main/assets/snagly/`, bump `versionCode` in `app/build.gradle.kts`, push.
`compat.js` is the Chrome-to-GeckoView compatibility layer (sidePanel, offscreen, downloads, ...).

## Debugging
Remote debugging is enabled: connect the phone by USB and open `about:debugging` in desktop Firefox.
