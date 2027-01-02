<p align="center">
  <img src="assets/brand/banner-readme.png" alt="kTone" width="600">
</p>

<p align="center"><b>Voice tuner and score practice for singers.</b></p>

<p align="center"><a href="https://ktone.severnbli.dev"><b>Try it at ktone.severnbli.dev</b></a></p>

kTone listens to your voice and shows in real time which note you are singing, how many cents you are off, and whether you hit the target. Unlike a plain tuner it understands music notation: notes are spelled according to the selected key (F♯ in D major, G♭ in D♭ major), shown as scale degrees, and drawn on a staff in the selected clef.

Open **Practice** to import a MusicXML, MXL, MIDI or MuseScore file. Choose a part, slow down the accompaniment and loop a passage. Review your intonation and timing after singing. Scores stay on your device. Switching to **Tuner** pauses the rehearsal and stops audio. Return to Practice to pick up where you left off.

![Tuner on desktop and score practice on a phone](assets/brand/promo.png)

For the development-only Party preview, start the Vite server and open [party.html](http://localhost:5173/party.html). Choose either tab, open Party and create a room or join with `KT4028`. Use the view selector to switch between the host and individual singers. The invitation QR opens the same demo with the code filled in. Each browser runs its own simulation with sample readings and a silent transport.

To try a live room locally, use Node 24 and install the server and web dependencies. Set `VITE_SITE_URL=http://localhost:5173` and `VITE_PARTY_LIVE=true` in the root `.env`. Run these commands in separate terminals from the repository root.

```sh
npm start --prefix server
npm run dev --prefix web -- --host 127.0.0.1 --strictPort
```

Open [party.html](http://localhost:5173/party.html) in two browser windows. Create a room, open the invitation link in the second window and join. The host can share a saved score or the bundled duet, assign parts and start a shared count-in. Enable Score audio on the host for audible playback. The guest can set readiness and follow the rehearsal. Use the exact localhost address for the origin check.

In a live room, select Start · Microphone to share pitch readings. The host assigns the first input. For additional microphones, grant access, stop capture, select an explicit device and use + Microphone. For an interface that exposes separate channels, select the channel count. Assign a part to each additional input and start capture again. The same controls are available offline under Multiple microphones in Practice. Use headphones to limit playback leakage.

With capture running, select Calibrate. Pause playback and keep the room quiet for the first two-second measurement. Then have each singer use their assigned microphone alone at normal volume for two seconds. Select Measure for each pass. If isolation is marginal or poor, move the microphones closer and repeat. Stopping capture clears calibration. Local calibration compares channels on one device. Across devices, matching pitches may show as uncertain, including genuine unison.

### Self-host live Party

Every build includes Party. Set `VITE_PARTY_LIVE=true` in the root `.env` to enable live rooms. Set `VITE_SITE_URL` to the public HTTPS address when deploying the site. The room server derives the allowed origin from that URL.

```sh
docker compose --profile prod --profile party up --build app rooms
```

Serve the web image at that URL and route `/party/ws` on that origin to the room service at `http://127.0.0.1:8787`. Forward the browser's Origin header and the HTTP/1.1 WebSocket upgrade. Set the proxy idle timeout to at least 30 seconds and rate-limit connections per client at the proxy.

Open `/party.html` on the public origin to create a room. Invitations use that same address, so every device must be able to reach it. The solo app remains available at `/` and works offline after the first visit.

## Features

- Real-time note, frequency and cents deviation with green / yellow / red hit zones
- Accuracy judged by the vibrato center, so a natural vibrato is not counted as a miss
- Key-aware spelling for all 30 major and minor keys, scale degrees, out-of-key highlighting
- Staff in treble, treble 8vb, bass, alto and tenor clefs
- Target note mode: pick a degree and octave, see it on the staff and the pitch curve, hear it in the drone
- Pitch curve for the last few seconds
- Repeat phrase: hear a four-note exercise, sing it back, then replay and compare your two most recent takes against the reference pitch contour. Recordings stay in memory for the current practice session.
- Drone on the tonic or the target, filtered out of detection when it leaks from the speakers into the mic
- Input level meter with too-quiet / too-loud / noisy-room hints, automatic noise gate, microphone choice
- Standard targets span E2–C6 and low-range targets span G1–C5. Tap the suggestion near the readout to switch when a sustained pitch falls in the other range.
- Solfège with Russian octave names or letter names (C4), configurable A4 (415–466 Hz)
- Installable PWA that works offline, on phones, tablets and desktops; Russian and English UI
- Pitch detection in Rust (McLeod pitch method) compiled to WebAssembly, with low latency from voice to screen

## Environment settings

The web app and PWA use the defaults in [`.env.example`](.env.example). To customize them, copy the template to `.env` at the repository root if you have no local file yet. Otherwise, edit the existing file and copy in any missing keys. Exported shell variables override file values.

Compose reads the root file automatically. It passes `VITE_SITE_URL` to the production build and `VITE_PARTY_LIVE` to the running web service. Vite reads the same root file outside Docker. Move existing settings from `web/.env*` into the root file. Use `true` or `false` for Party and one site URL for both the app and rooms. The build reads the commit SHA automatically from CI or Git and displays `dev` when neither is available. Keep secrets out of public settings.

For local live rooms, set `VITE_PARTY_LIVE=true` and `VITE_SITE_URL=http://localhost:5173`, then run `docker compose --profile party up --build web rooms`. Open [party.html](http://localhost:5173/party.html).

After editing the file, run `docker compose config -q`. To apply a Party switch change, run `docker compose --profile prod up -d --no-build app` or `docker compose up -d web` for development. Compose recreates the service with the new setting. Reopen the Party page to apply it. With live rooms disabled, production invitations open solo practice. Rebuild the static app with `docker compose --profile prod up --build app` after changing the site URL.

To add a setting, place it next to related keys in the template. Document its purpose, valid values, default and an example in `#` comments above it. Update the reader and the relevant Compose environment or build arguments. For a build argument, declare it in the Dockerfile too. Verify the default and an override.

## Android

The APK includes both modes, the audio worklet and Rust/WebAssembly detector. It works offline from the first launch on Android 8.0 or newer with an up-to-date Android System WebView. Tap Start and allow microphone access to tune. Leaving the app stops the microphone and drone.

To build an installable debug APK, install Docker with Compose, JDK 17 or 21 and the Android SDK (platform 35 and build-tools 34.0.0). Point `ANDROID_HOME` at the SDK and run from the repository root:

```sh
./scripts/build-android.sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

With a production `web/dist` already built from the same checkout (including the WASM engine), run `./android/gradlew -p android :app:assembleDebug :app:testDebugUnitTest` directly. For Android Studio, open the `android/` directory after building the web assets.

## Self-hosting

kTone is a static web app served by nginx on port 80 inside the container. To publish an image, manually run CI/CD in GitHub Actions on `main` or `dev`. Images on Docker Hub:

- `severnbli/ktone:latest` – stable, built from `main`
- `severnbli/ktone:dev` – the integration branch, built from `dev`
- `severnbli/ktone:<branch>-<sha>` – a specific build

### Docker Compose

Save as `compose.yaml` and run `docker compose up -d`:

```yaml
services:
  ktone:
    image: severnbli/ktone:latest
    restart: unless-stopped
    ports:
      - "8080:80"
```

Update to a newer image with `docker compose pull && docker compose up -d`.

### docker run

```sh
docker run -d --name ktone --restart unless-stopped -p 8080:80 severnbli/ktone:latest
```

Either way the app is on http://localhost:8080. Browsers allow microphone access only on `localhost` or over HTTPS, so for any other host put it behind a reverse proxy with TLS (Caddy, Traefik, nginx) that forwards to port 8080.

### Your own domain

The canonical link, Open Graph and JSON-LD tags in the page, `robots.txt` and `sitemap.xml` point at the public origin, which is baked in at build time from `VITE_SITE_URL` (default `https://ktone.severnbli.dev`). The prebuilt images use the default, so if search engines or link previews should see your domain, build the image yourself:

```sh
docker build --target runtime --build-arg VITE_SITE_URL=https://tuner.example.org -t ktone .
```

Outside Docker, set `VITE_SITE_URL` in the environment or root `.env` before `pnpm -C web build`. Use an absolute HTTP(S) URL with an optional path prefix. The build removes trailing slashes.

## Development

Requires Docker with Compose.

```sh
docker compose up web                    # dev server on http://localhost:5173
docker compose run --rm dev cargo test --workspace
docker compose --profile prod up app     # production image on http://localhost:8080
```

The microphone works only on `localhost` or over HTTPS.

## Project layout

```
core/     Rust: pitch detection (MPM) and music theory
wasm/     WebAssembly bindings for the core
web/      React + TypeScript PWA
android/  Android app packaging the shared UI and WASM detector
scripts/  build helpers (WASM build, icons, Open Graph and social preview images)
assets/   brand sources
docs/     decision log
```

## Contributing

Rules for humans and AI agents live in [AGENTS.md](AGENTS.md).

## License

[GPL-3.0](LICENSE)
