<p align="center">
  <img src="assets/brand/banner-readme.png" alt="kTone" width="600">
</p>

<p align="center"><b>Voice tuner and score practice for singers.</b></p>

<p align="center"><a href="https://ktone.severnbli.dev"><b>Try it at ktone.severnbli.dev</b></a></p>

kTone listens to your voice and shows in real time which note you are singing, how many cents you are off, and whether you hit the target. Unlike a plain tuner it understands music notation: notes are spelled according to the selected key (F♯ in D major, G♭ in D♭ major), shown as scale degrees, and drawn on a staff in the selected clef.

Open **Practice** to import a MusicXML, MXL, MIDI or MuseScore file. Choose a part, slow down the accompaniment and loop a passage. Review your intonation and timing after singing. Scores stay on your device. Switching to **Tuner** pauses the rehearsal and stops audio. Return to Practice to pick up where you left off.

![Tuner on desktop and score practice on a phone](assets/brand/promo.png)

For the development-only Party preview, start the Vite server and open [party.html](http://localhost:5173/party.html). Choose either tab, open Party and create a room or join with `KT4028`. Use the view selector to switch between the host and individual singers. The invitation QR opens the same demo with the code filled in. Each browser runs its own simulation with sample readings and a silent transport.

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

## Android

### Native tuner and phrase practice

kTone Native runs on Android 8.0 or later. Tap **Start microphone** to see the detected note, frequency, cents and recent pitch curve.

In **Repeat the phrase**, start with the built-in four notes or choose an audio file from the phone. Drag across the song waveform to mark a passage up to 30 seconds long. Release to hear it loop, drag either edge to trim it, or zoom in to place an edge precisely. The time fields remain available for exact boundaries. Raise or lower the reference in semitone steps, up to one octave in either direction. Its duration and tempo stay the same. Play the selected fragment once or loop it while listening. Tap **Record** and sing after the one-second lead-in. The chart overlays the transposed reference and your last two takes on the same timeline. Each take plays back at the pitch you sang.

Tap **Save** beside a take to keep it on this phone. **History** groups recordings by source, exact fragment boundaries and transposition. Open a group and choose up to two dated takes. Play either recording or compare both pitch curves against the same reference. The percentage beside each date measures time sung within half a semitone of the target using the stable center of each note. Voiced transitions without a settled center are skipped. The graph shows the full pitch movement, including vibrato. A silent take scores zero against a voiced reference. When the reference has no detectable pitch, the graph has no percentage.

Use **Practice this fragment** in history to return to the saved passage and key, even if the source file has moved. A take stays in history until you delete it or clear the app's data. Uninstalling removes the local archive. Changing the key or fragment starts a fresh comparison, and switching between the three tabs keeps the current exercise. Closing the app can discard unsaved takes. Editing the boundaries of the same song keeps its key. Reset returns to the original pitch.

The **Open X-Minus** button opens the backing-track catalog in your browser. To practise with a file you have saved on your phone, return to kTone and use the audio picker.

Song analysis follows a single pitch, so a solo voice or instrument gives the clearest reference. With a mix it can follow the accompaniment. All audio stays on the phone.

The Compose app uses the device microphone and speaker offline. It has its own application ID, so you can install it alongside the WebView app. To build on Linux or macOS, install JDK 17 or 21, Android SDK platform 35, build-tools 34.0.0, NDK r28c (28.2.13676358) and rustup. Set `ANDROID_HOME` to the SDK root. Gradle builds the JNI libraries for both ARM and x86, in 32-bit and 64-bit versions.

```sh
./android/gradlew -p android :native:assembleDebug :native:testDebugUnitTest
adb install -r android/native/build/outputs/apk/debug/native-debug.apk
# With a connected device or emulator
./android/gradlew -p android :native:connectedDebugAndroidTest
```

### Bundled web app

The APK includes both modes, the audio worklet and Rust/WebAssembly detector. It works offline from the first launch on Android 8.0 or newer with an up-to-date Android System WebView. Tap Start and allow microphone access to tune. Leaving the app stops the microphone and drone.

To build an installable debug APK, install Docker with Compose, JDK 17 or 21 and the Android SDK (platform 35 and build-tools 34.0.0). Point `ANDROID_HOME` at the SDK and run from the repository root:

```sh
./scripts/build-android.sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

With a production `web/dist` already built from the same checkout (including the WASM engine), run `./android/gradlew -p android :app:assembleDebug :app:testDebugUnitTest` directly. For Android Studio, open the `android/` directory after building the web assets.

## Self-hosting

kTone is a static web app served by nginx on port 80 inside the container. Images on Docker Hub:

- `severnbli/ktone:latest` – stable, built from `main`
- `severnbli/ktone:dev` – the integration branch, updated on every merge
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

Outside Docker, set `VITE_SITE_URL` in the environment or in `web/.env.production` before `pnpm -C web build`. It must be an absolute `http(s)` URL without a trailing slash; a path prefix is kept as is.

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
android/  Compose app and Rust JNI bindings, plus the bundled web app
scripts/  build helpers (WASM build, icons, Open Graph and social preview images)
assets/   brand sources
docs/     decision log
```

## Contributing

Rules for humans and AI agents live in [AGENTS.md](AGENTS.md).

## License

[GPL-3.0](LICENSE)
