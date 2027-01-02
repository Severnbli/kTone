# Decision log

## 2027-01-02 – M9 local attribution

M8 accepted matching pitches when movement pushed leakage above twice the predicted level. Now a matching pitch within 80 cents is uncertain when its level relative to its solo is at most half the neighbor's normalized level. A weak candidate at a common fundamental (second through fourth harmonic of the candidate matches the neighbor) is uncertain within three times predicted leakage. A clarity deficit over 0.05 relative to the neighbor also withholds grades within 16 times predicted leakage. These experimental thresholds came from the synthetic mixtures below. The same recovery rule runs in the benchmark and Party. A clean reading after uncertainty or bleed waits one more batch.

Run `docker compose run --rm dev pnpm -C web wasm` then `docker compose run --rm dev pnpm -C web test isolation.bench.test.ts`. The test skips without WASM. Fifteen two-second fixtures mix independent 48 kHz harmonic tones through a two-input RMS matrix with unequal gains. Movement increases leakage threefold or fourfold halfway through. Both paths use the same Rust MPM output and Party capture gates at 200 ms intervals. The baseline accepts every voiced reading. The calibrated path adds local classification and recovery. No score target influences attribution.

| Metric | Baseline MPM | Calibrated |
|---|---:|---:|
| False grades during 50 rests with a singing neighbor | 45 | 0 |
| Accepted errors over 50 cents among 230 active observations | 3 | 0 |
| Missed vocals | 2/230 (0.9%) | 25/230 (10.9%) |
| Uncertain coverage across 300 observations | 2/300 (0.7%) | 40/300 (13.3%) |
| Mean absolute cents error on accepted active observations | 86.74 | 0.27 |
| First accepted batch for ordinary singing | 200 ms | 200 ms |

The latency value uses the simulated sample clock from onset to publication. Physical capture, network and display latency remain unmeasured. Ordinary singing, wrong notes, octaves, equal unison, close intervals and a loud neighbor retained every active reading. The guard withheld ten quiet readings, ten uneven unison readings and five during movement. The quiet mixture produced a clear 110 Hz fundamental from 330 and 440 Hz sources. The synthetic results support conservative gating over waveform cancellation. Real voices, changing room acoustics and independent devices require the deferred physical check.

Rust formatting, Clippy and workspace tests passed with `docker compose run --rm dev` and `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings` and `cargo test --workspace`. The same container passed `pnpm -C web lint`, `pnpm -C web test` (500 tests) and `pnpm -C web build`. All 15 tests passed with `node --test server/server.test.js`. The four-input Chromium rehearsal below passed. `docker compose run --rm e2e` passed 42 tests with one spelling retry.

## 2027-01-02 – M8 room calibration

Use the existing 200 ms pitch batches for an optional silence pass and one solo pass per local input. Require at least eight of ten observations aligned within 60 ms. Reject clipping, unstable levels and weak solos. Median RMS levels form a matrix of singers by microphones. Compare each mic's own solo with its loudest neighbor or noise floor. The initial 8 and 15 dB thresholds guide placement.

Scale each neighbor's current level by its measured leakage ratio. This accounts for unequal gains. A matching pitch near the predicted leakage level can be flagged as likely bleed. Ambiguous readings and the first recovery sample receive no grade. Score targets only affect grading after attribution. Across devices, allow one publishing interval for peer evidence and withhold grades for pitches within 80 cents and 200 ms. Independent device gains and delayed packets limit attribution. This can suppress true unison. Calibration stays local and ends with capture. No raw audio or calibration matrix crosses the network.

Passed 15 server tests, web lint, 498 web tests, the production build, 42 Playwright tests and the four-input browser rehearsal. Commands used were `node --test server/server.test.js`, `docker compose run --rm dev pnpm -C web lint`, `docker compose run --rm dev pnpm -C web test`, `docker compose run --rm dev pnpm -C web build`, `docker compose run --rm e2e` and the four-input browser rehearsal below. M9 will measure attribution errors and coverage against baseline MPM. The final physical rehearsal remains deferred.

## 2027-01-02 – M7 completion and physical rehearsal timing

The owner deferred the physical Party rehearsal until after M9. M7 closes with browser, offline, abuse and load checks. M8 can start from these results. The final rehearsal will verify physical routing, QR joining and sustained audio synchronization.

## 2027-01-02 – M7 browser transport timing

Append `120` to the rehearsal command below to sample the looping demo for two minutes. The default is two seconds. Each second the script reads all three displayed positions concurrently and records the largest pairwise distance across the loop boundary. The 120 samples showed 32.6 ms skew at the 95th percentile and 33.3 ms maximum. All clients advanced, paused together and released their simulated screen locks. Headless Chromium could not hold a real screen lock. The 40 ms UI refresh interval affects these readings.

The concurrent 32-client loopback run (`node server/load.js 60`) delivered all 307,200 messages with 39.9 ms p95 latency, 8.7 seconds CPU time and 124 MB peak RSS. All 15 server tests, web lint, build, 491 web tests and 42 Playwright tests passed.

## 2026-12-31 – Phase 2 browser rehearsal

Use three isolated Chromium contexts against the production web build and a loopback room server. Substitute Web Audio tones at the microphone boundary so the real channel splitter, WASM detector and WebSocket protocol process four distinct inputs. This exercises the full browser path beyond the existing component tests with mocked sockets.

All clients opened the invitation under service worker control. The desktop host supplied A4 and C5 on separate channels. Two narrow guest views supplied G4 and E4. Each client showed all four readings with two inputs per part. Play advanced all three positions and pause produced the same position everywhere. After the server socket dropped, the guest resumed with its part intact, restarted capture manually and sent readings again. Ending the room returned the guest to the entry form.

With the WASM build and web and server dependencies installed, run from the repository root.

```sh
docker compose run --rm dev pnpm -C web build
docker compose run --rm -e VITE_PARTY_LIVE=true e2e node --experimental-strip-types scripts/rehearse-party.mjs
```

The rehearsal passed using an existing WASM package and `npm run build` in web. Web lint and `NODE_OPTIONS=--no-experimental-webstorage npm test` passed with 491 tests. `docker compose run --rm e2e` passed 42 tests with the room service stopped, including offline score import and reopening.

For the physical gate, use a desktop with two microphones and two mobile guests. Scan the host QR code, assign two singers per part and check each input alone before singing together. Interrupt a guest connection during practice and confirm that capture requires a manual restart. Record the devices, browsers, network, start skew, feedback latency and resource use during a 30-minute rehearsal. The browser run used the invitation link directly and measured neither physical capture nor audio timing.

## 2026-12-31 – M7 browser release

Every production build includes `party.html`. The web server exposes the current `VITE_PARTY_LIVE` switch at `/party-config.json` outside the service worker cache, so one image can serve either mode. A disabled or unavailable switch sends production invitations to solo practice. A build-time switch would require rebuilding to change availability. The service worker selects precached HTML entries by path, preserving invitation queries in the browser. Other navigations retain the solo fallback. Native Android integration is outside the current scope.

Samsung Firefox hosted a silent duet loop over USB with a desktop Chrome guest. The guest recorded 121 playhead samples at roughly one-second intervals, with 120 changes between consecutive readings. Android held its screen lock for over two minutes and released it after the room ended. The monitor timed out on its next read because the host closed the room and the slider disappeared. The requested two-minute run leaves the longer endurance check, four live singers, physical multi-input capture, QR scanning and cross-device audio timing open.

Web lint, both builds and 490 tests passed. The default Chromium suite passed 41 tests and skipped the opt-in invitation case. With Party enabled, the invitation and offline microphone tests both passed against the production preview. CI now runs both cases with Party enabled.

## 2026-12-31 – M7 playback and screen wake

Party uses the existing screen wake lock during connected playback, including the count-in. Both hosts and guests follow the score. The lock ends at pause, completion, disconnect or exit. Reusing the visibility handler lets the browser release the screen when hidden and reacquire it on return.

Samsung SM-S731B Firefox hosted via USB with `adb reverse tcp:5173 tcp:5173`. Desktop Chrome joined and received the shared duet, loop, play and pause. On a second run Android reported one screen wake lock during playback and zero after pause and room closure. Chrome was disabled on this phone. Two Playwright WebKit clients in Docker also verified sharing, play and pause.

Web lint, build and 489 tests passed with `npm run lint`, `npm run build` and `NODE_OPTIONS=--no-experimental-webstorage npm test` in web. `docker compose run --rm e2e` passed all 41 Chromium tests. These short browser sessions leave sustained rehearsal and physical timing open.

## 2026-12-31 – M7 room load baseline

`node --test server/server.test.js` passed all 14 tests. A full room refused a 33rd member and admitted a replacement after expiry. Invalid pitch batches disconnected their senders while the host remained responsive.

`node server/load.js` ran on Linux with Node 26.15.0. One process hosted the server and 32 loopback clients with a shared monotonic clock. Each client sent one synthetic input at 5 Hz. Over 60.4 seconds all 307,200 expected deliveries arrived, including each sender's own readings. Outbound pitch JSON totaled 51.9 MB. The 95th percentile from submission to decoded receipt was 17.1 ms. Combined CPU time was 5.02 seconds and peak resident memory was 128 MB.

The shared clock avoids clock estimation error. This baseline excludes TLS, network jitter, microphone capture and rendering. Wi-Fi timing and the 30-minute physical rehearsal still require device tests.

## 2026-12-31 – M6 rehearsal timing and capture

The room service schedules play two seconds ahead. Clients estimate the server clock from the lowest RTT of the last ten ping/pong samples. This reduces sensitivity to queued snapshots. The host can enable score audio and three half-second count-in clicks on its audio clock. Guests follow the visual clock. During playback the player can resynchronize at a loop boundary. The count-in uses a fixed interval independent of the score meter.

Each device can use up to four inputs. Separate devices use exact device IDs and independent audio contexts. A multichannel interface uses a splitter and a shared clock to keep channels distinct. Each input has its own analyzer. Worklet frame time, analysis window midpoint, reported input latency and a manual delay correction determine the sample timestamp. Capture stops on interruption, disconnect or page hiding. Practice also supports local capture without a room.

The client sends a batch of latest pitch readings every 200 ms during capture. The server binds the sender to the session, checks sequence, room revision, input IDs, part, timestamps and numeric bounds, and forwards readings to connected members. Empty batches clear readings. Only pitch metadata crosses the network. The local summary counts voiced samples within the configured green tolerance on unambiguous active notes. This sampling approach keeps traffic low at the cost of missing short attacks. It cannot distinguish bleed from the assigned voice.

Checks passed with node --test server/server.test.js (12 tests), docker compose --profile party build rooms, and corepack pnpm lint, test and build in web (488 tests, using NODE_OPTIONS=--no-experimental-webstorage for Vitest). After moving the microphone controls into the scrollable practice options, docker compose run --rm e2e passed all 41 tests, including both previously blocked microphone controls. The Samsung SM-S731B hosted via Firefox and wireless ADB reverse forwarding. A Chromium guest received live microphone readings. A separate three-client Chromium test used a synthetic stereo stream and two members assigned to the same part. The guest showed distinct A4 and E4 readings. Offline Practice also showed both parts after reloading with networking disabled. One local playhead comparison showed about 14 ms difference. Physical two-microphone capture, four live singers and measured audio start error across devices remain open.

## 2026-12-30 – M5 shared rehearsal

The Node 24 room service and browser use the same strict score schema and timeline compiler. This keeps repeat and tie handling consistent with solo practice. The host sends a separate score frame over the authenticated WebSocket. A second HTTP endpoint would require separate authentication and coordination with the room revision. The server caches one serialized frame and sends it on replacement, join and resume. Snapshots refer to the revision. The server limits scores to 1 MiB, three submissions per minute per room and 24 hours of playback. Controls retain the 1 KiB limit.

The host sends `score` with `score`, `assign` with `id`, `part` and `scoreRevision`, or `mode` with `tuner` or `practice`. A new score clears readiness and assignments. An empty part clears an assignment. The host sends `transport` with `scoreRevision`, `position` in score seconds, `speed` from 0.5 to 2, `transpose` in semitones from –12 to 12, and boolean `playing` and `loop`. The server records monotonic milliseconds and pauses on host loss or a switch to the tuner.

The opt-in development client holds the session token in memory and retries unexpected disconnects with exponential backoff. It advances a silent visual clock from the snapshot. Clock calibration, audio capture and singer feedback belong to later milestones.

Local checks passed with `npm test --prefix server` (8 tests), `docker compose build rooms`, `docker compose run --rm dev pnpm -C web lint`, `test` (483 tests), `build` and `docker compose run --rm e2e` (41 tests). Two Chromium contexts connected through the local Vite proxy. Verified creation, invitation link, guest join, duet sharing, part assignment, play, pause and room closure.

The loopback TLS check used nginx 1.27 with a locally trusted test certificate and the Node 24.24 room image limited to one CPU and 256 MiB. A foreign origin and a 33rd participant were rejected. Initially all clients disconnected because the 64 KiB control limit counted the queued score against its own snapshot. The server now permits one pending score plus bounded control traffic. The regression test failed before the fix and passed afterward. All nine server tests and the image build passed.

With 32 WebSocket clients on the same host, three revisions of a 1,037,806-byte synthetic score reached every participant. The 95th percentile from submission to decoded receipt was 186, 130 and 115 ms respectively. The clients received 100,897,896 bytes of application payload including membership updates. All stayed connected through a heartbeat and closed on host exit. These measurements cover local score distribution. M7 covers sustained load and network conditions.

A Samsung SM-S731B running Firefox hosted the development room through ADB reverse forwarding to Vite. Two desktop Chromium guests joined. Verified the bundled duet, Lower assignment, readiness, loop, play, pause and room closure. The device test used local HTTP and WebSocket. The TLS proxy check ran separately. Production deployment and native Android networking remain later work.

## 2026-12-30 – M5 room membership

The optional Node server uses pinned `ws` 8.23.4 (MIT) for WebSocket framing, heartbeat and payload limits. A separate service keeps the static PWA offline-capable. In-memory sessions avoid permanent accounts and expire on restart. A ten-character room code admits a guest. Each participant receives a private 256-bit credential bound to their role. The server publishes revisioned membership snapshots without credentials.

Run `VITE_SITE_URL=https://example.org docker compose --profile party up --build rooms` with the exact app origin. Terminate TLS at the reverse proxy and forward only `/party/ws` to `http://127.0.0.1:8787` using HTTP/1.1 with the Upgrade, Connection and Origin headers. Allow at least 30 seconds of idle time for the heartbeat. Apply per-client rate limits at the proxy. The server limits upgrades per direct peer, so clients behind one proxy share its 60 attempts per minute.

Version 1 accepts JSON text with `v: 1` and `type`. Send `create` with `name`, `join` with `name` and `code`, or `resume` with the private `token` within five seconds. The server replies with a private session and a room snapshot. Members can set `ready` or leave. Only the host can remove a guest by ID or end the room. A disconnected host blocks new joins and has 30 seconds to resume. Rooms expire after 15 minutes without activity.

Five tests passed with `npm test --prefix server` and the Docker dev environment. The Party image built and created a room over WebSocket. npm audit reported zero vulnerabilities. Score validation, transport, browser integration and TLS proxy testing remain open.

## 2026-12-30 – Phase 1 practice verification

- **Baseline:** `fe7bfd4` from `origin/dev`. Docker Compose passed Rust formatting, workspace Clippy and tests, WASM build, web lint, 481 Vitest tests, production build and 41 Playwright tests. Android unit tests and debug APK assembly passed with `./android/gradlew -p android :app:assembleDebug :app:testDebugUnitTest`.
- **Practice:** Both duet fixtures matched across five formats. Chromium reopened a saved score offline. With a steady 440 Hz input and silent playback, the transposed upper part scored 0% on G♯4 and 100% on tied A4. The part total was within 70–85% of judged time, around the expected 75%. A regression test reproduced the long decimal on the 110% speed option. Rounding the label fixed it.
- **Android:** Used wireless ADB on Samsung SM-S731B. Updated the installed app in place with a debug APK containing the same web assets. The system picker imported First entries. Silent looping continued through rotation, pause produced a report and Home released the microphone. A cold launch reopened the saved score without Internet permission. Removed the test score and restored the original APK.
- **Range:** Android reported active 48 kHz capture on the built-in bottom microphone. The phone detected A4 in low range and offered a return to standard range during E5. Accepting the suggestion restored E5 detection. Switching tabs released capture. The laptop speaker's G1 fixture produced silence on the phone. Chromium detected G1 with direct fake microphone input. Physical G1, external routing, calls, airplane mode and device latency remain open.

## 2026-12-29 – Bass recognition in a 2048-sample frame

- **Decision:** Keep the microphone packet and hop at 512 samples. In low range use a 1280-sample maximum lag and a 768-sample short window. At 48 kHz the lag reaches 37.5 Hz, enough to reject E1 and F1 below the 45 Hz floor. The four-period short-window threshold is 250 Hz at 48 kHz and 230 Hz at 44.1 kHz. A longer frame gave more cycles of G1 at the cost of slower response.
- **Range:** Limit low-range targets to G1–C5 and use the C5/C♯5 midpoint at the configured reference. A separate estimate suggests switching after 400 ms in the other range. The listener chooses when to switch. Silence clears the hint after 250 ms.
- **Latency:** In the 48 kHz synthetic step tests, G1 to A1 settled on the displayed note within 43 ms and the center was ready within 205 ms. C2 to G1 took up to 67 ms and 211 ms respectively. The other straight-tone cases met the standard bounds. These measurements exclude microphone and display latency.

## 2026-12-29 – Studio redesign and Party preview

- **Navigation:** Tuner opens first. Practice opens the library and retains one rehearsal by local score ID. Keep its controls and report mounted while hidden. Pause the transport and close its audio context on departure. Stop capture and drone and invalidate pending starts. This preserves the exact position without writing session data to storage. A separate destination for Party would split group tuning from rehearsal, so the preview uses the same two tabs and a shared room action.
- **Party:** `web/party.html` is a development entry with a silent Player clock, original duet fixture and simulated readings. The host switches everyone together. A guest can see the shared state and control their own readiness and microphone status. The development dependency `qrcode-generator` creates a scannable invitation locally without sending the URL to a service. Each browser runs its own demo. Live membership, synchronization and capture remain M5–M7 work.
- **Identity and discovery:** Apply ink blue and ivory themes and use electric blue for controls. Generate installed icons from the new notehead and pitch trace mark. Keep one canonical page with Russian fallback content, structured data and social cards covering tuning and score practice. Preserve the existing site origin configuration and crawler files.
- **Checks:** Docker web lint, 462 tests, production build and 39 Playwright tests passed. Checked responsive layouts in both languages and themes from 320 × 568 to 1280 × 800, including a long score title, and exercised the preview in Chromium with four singers. Android debug assembly and five unit tests passed. Verified the bundled WASM, worklet, import worker and launcher artwork. The production bundle excludes the preview.
- **Android device:** Installed a separate debug build on Samsung SM-S731B and verified the launcher icon. Android audio policy reported an active 48 kHz mono input on the built-in bottom microphone. Switching from Tuner to Practice stopped capture and released the screen wake lock. Imported the original MusicXML duet using the system picker, started a silent loop with the mic active and switched tabs. Returning to Practice preserved the paused cursor in bar 2 with the mic off. Pressing Home during playback stopped capture and released the wake lock. After a force-stop, the APK opened in Tuner and reopened the saved score without Internet permission. Removed the test build and fixture.
- **Limits:** The phone had an active network connection. This check covered backgrounding and relaunch, with airplane mode, calls, external microphones and device latency still unverified.

## 2026-12-29 – Combined M3 and M4 verification

Two original duets matched per-part pitches and start/end times across MusicXML, MXL, MIDI, MSCX and MSCZ. Docker lint, 457 web tests, production build and 37 Chromium tests passed, including offline import, landscape recovery after a broken MIDI file and solo feedback with fake input. Android debug assembly and unit tests passed.

On Samsung SM-S731B, the picker imported MIDI and MSCX. After upgrading to the combined APK, the app cold-launched and reopened the stored MIDI score without Internet permission. Android held the screen on during playback and released it on pause. The phone had an active network connection. Airplane mode, physical microphone routing, interruptions and device latency remain unverified.

## 2026-12-28 – Additional score formats and Android selection (M4 draft)

- **MIDI:** use the bounded worker and split track/channel pairs into parts. Support type 0 and 1, exact tick conversion, tempo and meter maps, running status and velocity-zero releases. Split sustained notes at bar boundaries with ties. Reject SMPTE, ambiguous same-pitch overlap, bends and active sustain pedals. The part view uses synthesized pitches without instrument or engraving reconstruction.
- **MuseScore:** checked upstream [3.01](https://github.com/musescore/MuseScore/blob/v3.6.2/mtest/libmscore/barline/barline01.mscx) and [4.80](https://github.com/musescore/MuseScore/blob/master/src/engraving/tests/automation/data/tempo.mscx) structures. Use the existing XML and archive limits. Support regular measures, voices, pitches, dotted durations, rests, meter and fixed tempo changes. MSCZ requires a unique manifest reference. Reject unsupported constructs including repeats, pickups, tuplets, ties and transposition. Compatibility tests use synthetic files.
- **Android:** the local page opens a single system document selection. Require a content URI with known size up to 10 MiB. Stop microphone capture on opening the library and retain the paused WebView while the picker is pending. Share the existing wake lock during playback.
- **Checks:** Docker web lint, test (450 passed), build and e2e (36 passed). `./android/gradlew -p android :app:assembleDebug :app:testDebugUnitTest` passed five tests. Confirmed bundled WASM, worklet and import worker. No connected Android device. Picker access, offline relaunch, microphone routing, interruptions and device latency require device testing. Cross-format fixture equivalence and combined M3/M4 verification remain open.

## 2026-12-28 – Solo feedback and local reports (M3)

- **Decision:** sample the playback clock when a microphone frame arrives. Ignore count-in and stopped transport. Start a new take on seek, loop wrap, pause, input interruption or configuration change. Keep the latest take in memory until leaving practice. Export JSON or delete it locally. This avoids persistent performance history and unbounded loop storage.
- **Scoring:** use the compiled, transposed monophonic line. Flag overlapping pitches. Compare the ready vibrato center against target frequency at the configured A4. Require clarity ≥ 0.8. Report time within the yellow tolerance divided by judged time, voiced and observed fractions of note duration, and signed mean cents. JSON stores seconds and the integral of cents over judged seconds. No composite score. A silent note needs at least 80% observed coverage to count as missed. Ignore gaps over 100 ms.
- **Timing:** use stable pitch changes and new voiced runs as detected attacks. The default ±120 ms window is adjustable. Sustained repetitions may lack a distinct attack. No input latency compensation. The analyzer can return null for both silence and weak signals. Use silent playback or headphones to limit accompaniment leakage. Short notes may lack a ready center. Device latency and physical microphone behavior remain unmeasured.
- **Checks:** `docker compose run --rm dev pnpm -C web lint`, `test` (448 passed), `build` and `docker compose run --rm e2e` (35 passed). Chromium exercised the report with a fake microphone at 360×640.

## 2026-12-28 – Local rehearsal and fixed transport (M2)

Keep validated scores in IndexedDB (100 scores, 50 MiB). Import and reopen
from the tuner header. A selected vocal part is independent of the audible
mix. The practice screen shows the current bar as timed note labels, rests
and lyrics by voice, with a following cursor. Transposition changes the
displayed pitch, playback and live gauge target. The gauge uses a single
sounding note as target. Chords and rests fall back to the tuner readout.
Use headphones for accompaniment. Scoring and leakage attribution belong to M3.

OpenSheetMusicDisplay renders MusicXML using VexFlow. The npm registry lists
version 3.0.0 under BSD-3-Clause with 2,631,657 unpacked bytes, a package
measurement rather than a browser download size. See
https://github.com/opensheetmusicdisplay/opensheetmusicdisplay and
https://registry.npmjs.org/opensheetmusicdisplay/latest.
Use the canonical model directly to avoid retaining and parsing original XML
again. This supports a shared renderer for later formats. The current view
shows one bar at a time and omits engraved staff notation. Dense passages
can truncate labels.

Integrate the tempo map once into score seconds, including ties and repeats.
Use the AudioContext clock with 120 ms lookahead and a 25 ms pump. Cancel
scheduled voices and rebuild on seek or control changes. Pause on hidden
pages or suspended playback. A simple sine synthesizer uses up to 128
simultaneous voices. Count-in is capped at 16 beats. Above 100,000 beats
the metronome and count-in are unavailable. Silent mode keeps visual timing.

Local Docker Compose checks passed with the real WASM build. Chromium
cleared the HTTP cache, went offline, imported an original MusicXML fixture
through the production worker and reopened it after reload. A second test
checked octave shift, bar selection, silent playback, pause and fake mic
input at 360 × 640. Physical devices and Android practice remain for M4.

```sh
docker compose run --rm dev pnpm -C web wasm
docker compose run --rm dev pnpm -C web lint
docker compose run --rm dev pnpm -C web test  # 443 passed
docker compose run --rm dev pnpm -C web build
docker compose run --rm e2e  # 35 passed
```

## 2026-12-28 – MusicXML import (M1)

Use saxes 6.0.0 for XML and zip.js 2.30.0 for MXL. Both run in the same disposable
worker. ZIP metadata is checked before reading the manifest and its first score
entry. A bounded sink checks actual bytes. This keeps unrelated attachments out
of memory and avoids relying solely on declared expansion sizes.

The version 1 model uses 10,080 ticks per quarter. Reject inexact durations.
Compile simple repeats and ties into a separate timeline with written IDs.
The importer handles UTF-8 partwise scores with aligned measures. It rejects
timewise scores, nested repeats, endings, navigation, tuplets, grace notes and
transposing instruments. The UI and persistent library are still pending.

Docker Compose dev commands pnpm -C web lint, test and build passed (435 tests).
A Chromium smoke test with Vite loaded the worker and decoded both parts of
entries.musicxml. MXL equivalence and malformed archives were tested in Vitest.
The production worker bundle and device performance remain unverified.

## 2026-12-28 – Rehearsal architecture and verification (M0)

Start from dev at 3eed9257d5bf31db1ed2d675276b3726bbddea1c. Keep the tuner entry point
and share the existing Web Audio capture, worklet and Rust/WASM pitch tracker.
Analysis runs on the main thread. Import and decompression belong in a disposable
worker with a five-second deadline so large files cannot stall the tuner. Use
TypeScript for the first importer so the PWA and APK share the same implementation
without a second WASM interface. Evaluate saxes (ISC) for streaming XML and zip.js
(BSD-3-Clause) for bounded output against malformed inputs before adoption.
Browser DOMParser is unavailable in workers.

- M1–M4. Keep versioned written events and stable IDs in web/src/score. Compile
  repeats and ties into one fixed-tempo timeline for notation, playback and scoring.
  Store validated scores in IndexedDB independently of localStorage settings.
  Ship MusicXML/MXL first, then controls, reports, MIDI and MuseScore. Require
  offline PWA and APK practice before rooms. Android destroys its WebView on stop,
  so persist progress and require explicit capture restart.
- M5–M7. Add an optional self-hosted room service with bounded canonical scores,
  transport commands and timestamped pitch summaries. Keep original files and raw
  audio local. Require explicit trusted HTTPS/WSS endpoints for Android rooms.
- M8–M9. Calibrate independent inputs and measure false attribution against MPM
  before considering shared-clock DSP. Treat ambiguous frames as uncertain.

The original entries fixture in web/src/score/fixtures uses quarter-note units,
part order, null for rests and one event per tied chain. Python XML and JSON
decoding confirmed all five events and 90 BPM. Extend this oracle across formats
and add malformed input and resource-limit cases to Vitest. Keep the existing
Rust, web and fake-mic Playwright jobs. Add offline worker and practice flows
alongside the features, Android assembly and unit tests after the web build for
M4, and protocol, reconnect and load checks when the server lands. Measure
feedback latency and capture reliability on physical devices before release.

Baseline commands passed in Docker Compose (424 web tests). The web build includes
TypeScript checks. Android used JDK 17, SDK 35 and build tools 34.0.0.

```sh
docker compose run --rm dev cargo fmt --all -- --check
docker compose run --rm dev cargo clippy --workspace --all-targets -- -D warnings
docker compose run --rm dev cargo test --workspace
docker compose run --rm dev pnpm -C web install --frozen-lockfile
docker compose run --rm dev pnpm -C web wasm
docker compose run --rm dev pnpm -C web lint
docker compose run --rm dev pnpm -C web test
docker compose run --rm dev pnpm -C web build
docker compose run --rm e2e
./android/gradlew -p android :app:assembleDebug :app:testDebugUnitTest
```

## 2026-12-26 – Repeat phrase practice

The first exercise is a four-note vocal drill. The reference playback and graph use the same pitches and timings. Each take uses the tuner's microphone and pitch detector. Recorded samples supply the playback audio and the time axis for the pitch trace, so pauses remain visible and a late entrance stays late on the graph.

Keep the latest two takes in memory for comparison. Leaving practice clears the session. The APK includes the exercise and the installed PWA caches it together with the tuner. Future song import, looping, transposition and saved progress can build on these timings.

## 2026-11-25 – Offline Android app

The Android APK packages the production web build and uses the system WebView to run the existing AudioWorklet and Rust/WASM detector. A private HTTPS origin serves the bundled files and allows microphone capture in a secure context. The APK owns updates, so the web service worker is skipped on that origin.

A hosted app would depend on a successful first download. A separate native UI and audio pipeline would duplicate the current tuner and need their own pitch and latency validation.

## 2026-11-08 – MVP architecture

- **Decision:** Rust core (`core/`) with pitch detection (MPM) and music theory, exposed to the web via `wasm-bindgen` (`wasm/`). React + TypeScript + Vite PWA in `web/`. Docker Compose for the dev environment and the prototype.
- **Why:** one DSP/theory implementation reusable later in native apps; MPM is fast, accurate on voice and simple to implement without allocations.
- **Audio path:** `AudioWorklet` captures mic samples and posts them to the main thread; the main thread runs the WASM analyzer on 2048-sample frames with a 512-sample hop. Running WASM inside the worklet is a later optimization.
- **Alternatives:** YIN (similar quality, slightly more expensive), CREPE/SwiftF0 (more robust, much heavier – possible future option).

## 2026-11-08 – Pitch detector details

- **Decision:** MPM with NSDF computed via an in-house radix-2 FFT autocorrelation (frame 2048 padded to 4096), key-maxima threshold 0.9, parabolic interpolation. Tracker: RMS and clarity gates, 5-frame median (3 since the 2026-11-09 latency work) in the semitone domain, octave guard (a jump of 1–2 octaves must persist for 4 frames), 30-cent hysteresis on the displayed note, history reset after 4 silent frames.
- **Why:** no runtime dependencies, no allocations per frame, sub-cent accuracy on clean signals, no octave errors in tests.
- **Trade-offs:** a real octave leap shows up after ~40 ms; low notes (~E2) in heavy noise can be off by up to ~7 cents.

## 2026-11-08 – Note spelling rule

- **Decision:** each key maps the 12 pitch classes to one spelling. Diatonic notes use the key spelling; minor keys spell raised 6th and 7th as raised degrees; other chromatic notes pick the spelling with the smaller accidental, ties go to raising in sharp keys and lowering in flat keys; C major / A minor use C♯ E♭ F♯ G♯ B♭.
- **Why:** deterministic, readable, avoids double accidentals for chromatic notes.

## 2026-11-08 – Engine loading

- **Decision:** the web app loads the WASM package through `import.meta.glob`, so builds and unit tests work without Rust; when the package is missing or fails to load, the TS mock engine is used. Analysis runs on the main thread; the AudioWorklet only captures audio.

## 2026-11-08 – Offline support and service worker updates

- **Decision:** a small in-repo Vite plugin (`web/sw/precache.ts`) writes `dist/sw.js` at build time: a precache manifest (every emitted file plus the public files, minus source maps and the worker itself) followed by the worker source `web/sw/sw.js`. The cache is named `ktone-<version>`, where the version is a SHA-256 over all precached paths and contents, so every build gets a fresh cache and a byte-different `sw.js`. Paths are relative to the worker scope, so a non-root Vite `base` works.
- **Fetch strategy:** precached files and all navigations (SPA fallback to `index.html`) are served cache-first from the active build's cache; other requests are not intercepted. A page therefore always runs one consistent build: bundles, `pitch-worklet.js` and the `.wasm` come from the same cache.
- **Update flow:** the new worker precaches the new build in the background and waits; it does not call `skipWaiting` on its own, so the open page (maybe mid-exercise) is never switched under the user. On the next launch `src/registerSW.ts` sees the waiting worker, sends `SKIP_WAITING` and reloads once on `controllerchange`, right at startup. On activate the worker deletes older `ktone-*` caches and claims the clients. The app also calls `registration.update()` when it returns to the foreground, for long-lived installed PWAs.
- **Server:** nginx serves `/assets/` (hashed) as `immutable` for a year and everything else (`index.html`, `sw.js`, the worklet, the manifest, icons) as `no-cache`. The precache also fetches with `cache: 'reload'` so a stale HTTP cache cannot leak into a new build's cache.
- **Alternatives:** Workbox / `vite-plugin-pwa` (heavy dependency and generated code for what is ~100 lines here); network-first navigations (fresh HTML online, but an old worker would then mix a new `index.html` with an old cached worklet); `skipWaiting` on install (immediate updates, but an open page could get a worklet from a different build); a "new version, reload?" prompt (needs UI in `App.tsx`, can be added later on top of the same waiting worker).
- **Caveats:** an update takes effect on the second launch after deploy (one to download it, one to apply it). With several tabs open, the tab that applies the update reloads, the others keep running and are claimed by the new worker.

## 2026-11-08 – Recorded voice test fixtures

- **Decision:** test the pitch tracker on five short excerpts (about 11 s, under 1 MB in total) from VocalSet 1.2 (Zenodo, DOI 10.5281/zenodo.1442513, CC BY 4.0): bass and baritone long tones, a soprano F5, a bass C4 with strong vibrato, a sung phrase with consonant onsets and an ascending scale. Clips live in `core/tests/fixtures/voice/` with `SOURCES.md` (attribution, cuts, ground truth); tests in `core/tests/pitch_voice.rs` read them with `hound` (dev-dependency only).
- **Why:** VocalSet is recorded by professional singers of known voice types, sung from a published score (so every note has a stated target), is mono 16-bit 44.1 kHz WAV, and its license allows redistribution with attribution. Single files can be extracted from the Zenodo archive with HTTP range requests, so the whole 2–6 GB archive is not needed.
- **Ground truth:** the note from the score, confirmed and refined (median pitch, note boundaries) by an independent offline YIN analysis with a spectral octave check, never by the detector under test.
- **Alternatives:** freesound.org CC0 vocals (no stated target notes, quality and licenses vary per upload), datasets under NC licenses such as Children's Song Dataset or GTSinger (not compatible with an open-source repository).

## 2026-11-08 – Judge accuracy by the vibrato center

- **Decision:** `PitchTracker` reports a vibrato center (`center_midi`, `center_cents` relative to `stable_midi`): a triangular-weighted moving average (weights 1, 2, .., 2, 1) of the accepted, octave-guarded but unmedianed estimates over `CENTER_WINDOW_SECS` = 300 ms. The window is configured in frames (`TrackerConfig::center_window`, default 28 for hop 512 at 48 kHz); `TrackerConfig::for_hop(sample_rate, hop)` sizes it for other rates. The center history restarts when `stable_midi` changes and with the rest of the smoothing state (pause of 4 frames, `reset`, A4 change). The WASM output appends `centerMidi` and `centerCents` (slots 12 and 13, 14 fields). The cents gauge needle, readout and zone follow `centerCents`; the pitch curve draws the raw pitch and colors segments by the center-based zone.
- **Why:** a ±40 cent vibrato at 5–6 Hz made the per-frame zone flick between green and red, although AGENTS.md says vibrato is judged by its center. A triangular window is two cascaded box filters: on synthetic ±40 cent vibrato the residual is about 5 cents at 4.5 Hz, 3 cents at 5 Hz and 1 cent or less from 5.5 Hz up, where a plain 250 ms average leaves up to about 9 cents. Restarting on a new stable note lets the needle settle on the new note about 60 ms after a leap.
- **Trade-offs:** the needle lags slow pitch drifts within a note by about half the window (~150 ms) – a calm needle was preferred over an instant one. Right after an onset or a note change the window holds only a few frames, so the center briefly follows the vibrato until it refills (~300 ms). A vibrato wide enough to cross the hysteresis band restarts the center on every crossing.
- **Alternatives:** plain moving average (cheaper, but leaves too much vibrato), low-pass IIR (no allocation either, but its long tail drags the previous note and needs explicit resets anyway), peak/valley tracking of the vibrato cycle (more precise for regular vibrato, fragile for irregular singing).

## 2026-11-08 – Mobile lifecycle: wake lock and audio interruptions

- **Decision:** the app reacts to phone-style interruptions with a few simple rules, implemented in `web/src/audio/lifecycle.ts`, `mic.ts`, `pitchEngine.ts`, `wakeLock.ts` and `DroneControls.tsx`:
  - **Screen Wake Lock** is held while the mic is running or the drone is playing, released otherwise, and re-requested when the page becomes visible again (the browser drops it when hidden). Missing API or refused requests are ignored.
  - **Mic track ended** (device unplugged, permission revoked, mic taken by another app): the engine stops and the UI says the mic was disconnected; "Start" starts a fresh session.
  - **Mic paused** (`AudioContext` `suspended` or Safari `interrupted`, or a muted track): the UI shows a "paused" state. While the page is visible the engine makes one automatic `resume()` attempt (immediately, or when the page becomes visible). If that fails, a "Resume" button appears; it is a user gesture, so it resumes the context, or restarts the mic if resuming the old session is not possible.
  - **Background:** after 60 s hidden the mic is stopped (freeing it for other apps) and the UI says so; coming back sooner changes nothing.
  - **Drone:** its own context follows the same rules: one automatic resume while visible; if that fails, the drone turns off with a short message, and a tap restarts it; 60 s hidden stops it.
  - `resume()` attempts are capped at 1 s, because iOS can leave the promise pending outside a user gesture.
- **Why:** before this, the app silently stopped producing frames while the UI still said it was listening. Automatic recovery covers the common short interruptions; anything that needs a gesture gets an explicit button; long background stays do not hold the mic.
- **Testability:** page visibility, the wake lock API, the mic starter and the drone's `AudioContext` are injected, and the track/context event mapping is a pure function (`watchMicState`), so all rules are covered by Vitest with fakes; e2e checks a real suspended context and an ended track in Chromium.
- **Alternatives:** stopping the mic as soon as the page is hidden (loses the session on a quick app switch); never stopping in the background (keeps the mic indicator on and blocks other apps); auto-retrying resume in a loop (useless on iOS without a gesture, wastes battery).

## 2026-11-08 – Input level meter, level hints and microphone choice

- **Decision:** the web side measures the raw input on every analysis frame (2048 samples, every 512), whether or not a pitch was found, in `web/src/audio/level.ts`: RMS in dBFS (digital silence is −Infinity) and the linear peak, allocation-free. `PitchEngine` feeds a `LevelStore` that the meter reads imperatively, like the cents gauge; React re-renders only when the hint changes.
- **Meter:** RMS on a −70..0 dBFS bar under the cents gauge, with a marker at the analyzer gate. The gate is the core's `rms_threshold` 0.005 (about −46 dBFS), kept as one constant (`ANALYZER_GATE_RMS`) that the meter and hints take as a parameter, so a future noise calibration can pass a measured value instead. _Superseded 2026-11-09: the gate and floor now come from the analyzer, see "Automatic noise gate"._
- **Hints** (time hysteresis, so they do not flicker):
  - _Too quiet_: no pitch while the RMS is between the noise floor (−60 dBFS) and the gate, uninterrupted for 1 s. (_Superseded 2026-11-09: the floor is measured, see "Automatic noise gate"._)
  - _Too loud_: a sample at or above 0.98 (about −0.2 dBFS) keeps a "clipping" condition true for 250 ms; the hint shows once that has held for 300 ms.
  - A shown hint disappears after its condition has been gone for 1 s, and at once when listening stops or is suspended.
- **Microphone choice:** a picker in the settings, filled from `enumerateDevices()` (audio inputs only, Chrome's `default` alias dropped, unnamed inputs shown as «Микрофон N», a note while the browser hides the list before permission), refreshed on `devicechange`. The choice is saved as `micDeviceId` (`''` = system default; any non-string or a string over 256 chars falls back to `''`). `startMic` asks for `deviceId: { exact }` with all voice processing still off; if that device is gone (`OverconstrainedError` or `NotFoundError`) it retries once with the system default. The saved id is kept even when the device is missing (a USB mic that comes back is used again); the picker then shows the default with a note. Changing the device while listening restarts the mic session without going idle.
- **Why:** before this, a too-quiet singer saw only "silence" with no clue why; a level meter with the gate marker shows how far off the input is. Exact `deviceId` makes the choice binding instead of a hint the browser may ignore; the fallback keeps a stale id from breaking Start.
- **Alternatives:** measuring in the worklet (more plumbing for no gain at a 512-sample hop); reusing `PitchFrame.rms` (only reported for voiced frames); dropping the stale id from settings (loses the choice when a device is briefly unplugged); `deviceId` as an ideal constraint (silently opens another device).

## 2026-11-08 – Drone filter

- **Decision:** when the app drone plays, `PitchTracker::set_drone(hz, filter)` checks every frame whose detected pitch is within `drone_tolerance_cents` = 15 cents of the drone or one octave of it. `Mpm::periodic_residual` removes the drone partials (1, 2, 6 and 10 times the drone: the sine plus the triangle's 1st, 3rd and 5th harmonics) and DC by a least-squares fit of amplitude and phase, then measures what is left at the detected period: `periodic` = 2·Σ r(t)·r(t+T) / Σ (x(t)² + x(t+T)²) and the residual's own `clarity` = 2·Σ r(t)·r(t+T) / Σ (r(t)² + r(t+T)²). The fit runs twice, at the nominal drone pitch (exact, robust to noise) and at the measured one (absorbs glides and clock differences); if either leaves `periodic` < `drone_voice_energy` = 0.001 (-30 dB) or `clarity` < `drone_voice_clarity` = 0.5 (the residual is noise), the frame is drone leakage. `drone_leak()` reports it; with the filter on the frame is unpitched. When a frame on the drone pitch itself leaves a residual with clarity ≥ 0.9 at half the period (odd harmonics about 13 dB below the even ones), the singer is an octave above the drone and the pitch is doubled: a louder drone makes the mixture repeat at the drone period, which used to show such a singer an octave low. The setting `droneFilter` (default on) switches the filter off; the leak flag is reported either way, and the UI shows a headphones hint once leaking frames have kept coming (gaps under 500 ms) for 1.5 s, hiding it 500 ms after the last one. WASM: `Analyzer.setDrone(hz, filter)` (hz ≤ 0 = off) and the `droneLeak` getter; TS: `Analyzer.setDrone(hz | null, filter)` and `droneLeak`, with a port in the mock engine (`droneCheck.ts`). Setting the drone never resets the tracker.
- **Why:** the mic runs without echo cancellation, so over speakers the silent singer was shown "hitting" the tonic. A singer on the tonic must still be heard, and the only thing that tells them apart is timbre: the leaked drone is the known partials plus noise, a voice also has the other harmonics (3, 4, 5, 7, …) and jitter that the fit cannot remove. Measured on synthetic signals (`core/tests/pitch_drone.rs`, drones D2, C3, D3, A3, E4, C5 rendered like `drone.ts` incl. the Web Audio biquad, room reflections and noise): the leaked drone through a speaker, with about 1 % distortion, through a small speaker that loses the fundamental, and at 17 dB SNR just above the RMS gate is never shown (0 false accepts) and flagged in 100 % of frames; its `periodic` is ≤ 3·10⁻⁴ (typically 10⁻⁵). Voices (bright, "a", dark "u") on the drone pitch, an octave above and below: 0 % false rejects 6 dB above the drone, at most 2.3 % (dark "u") at the same level; a ±40 cent vibrato on the tonic: 0 %. Notes away from the drone are never checked, so the output is unchanged for them.
- **Trade-offs:** speaker distortion is indistinguishable from voice harmonics: above about 4 % third-harmonic distortion (seen at E4–C5 and D2 in the tests) the leak is shown again – the hint still explains why. A nearly sinusoidal voice on the tonic that is quieter than the leak can be rejected. The filter does not fix the other effect of a loud leak: a voice a fourth, fifth or sixth from the drone at a similar level drops below the clarity gate with or without it. The check costs two small (17×17 with the envelope terms below) least-squares fits per drone-pitched frame, a few times the work of the MPM FFTs, and nothing for other frames.
- **Alternatives:** harmonic-to-fundamental ratio from the MPM spectrum (needs a window and fails below about C3, where the 23 Hz bins cannot separate the harmonics), clarity close to 1 (a steady voice gets there too), subtracting the drone before detection (would also rescue the other intervals, but changes every frame and the latency budget; a good follow-up), learning the leak level while the singer is silent and accepting energy above it (more robust for quiet singers, more state).

## 2026-11-08 – Drone onsets: envelope terms and digitally silent frame edges

- **Decision:** the drone fit lets every partial's amplitude change linearly over the frame (`ENVELOPE_TERMS` = 2: `cos`, `sin`, `u·cos`, `u·sin` with `u` = -0.5..0.5 over the frame). Independently of the drone, `PitchTracker` treats a frame that starts or ends with 16 or more digitally silent samples (|x| ≤ 10⁻⁶) as unpitched. Both are mirrored in the mock engine. The UI still shows a new note from its first accepted frame.
- **Why:** the drone e2e test failed in CI but not for the author (who most likely ran it without the WASM build, i.e. on the mock): with the real engine, the very first frame after the mic starts was shown as «до», and NoteDisplay keeps the last note, so one frame was enough. It was not a race – `setDrone` reaches the analyzer before the first frame. Chromium's fake capture (and real devices while they warm up) deliver exact zeros first, so the first frames are zeros followed by the drone. Such a gated frame both biases the MPM estimate (18 cents in a core test, outside the 15 cent tolerance) and leaves the step in the fit residual, periodic at the drone pitch, i.e. "voice". The same flaw showed up for real use: with a constant-amplitude fit, about 20 frames of the drone's 400 ms attack and 300 ms release were shown as a sung note (`drone_attack_and_release_are_never_a_note`). A linear envelope models those ramps exactly and volume changes closely; silent edges carry no sound and only occur at stream start or dropouts, where skipping the up to 4 partly silent frames (~45 ms) costs nothing.
- **Trade-offs:** the fit is about 3.5 times more work (still only on drone-pitched frames). The envelope terms also absorb a small frequency offset of a pure sine, but a voice is recognized by its other harmonics, and every existing voice test passes unchanged. A real voice that starts right after digital silence is shown up to 4 hops later.
- **Alternatives:** requiring several consecutive voiced frames in NoteDisplay before showing a new note (hides any single stray frame, but adds 1–2 hops of latency to every note against a 30 ms target and treats the symptom; not needed once the filter rejects every onset frame), relaxing the e2e test (would hide a real product bug), trimming the silent edges and fitting only the rest (the biased pitch estimate still fails the tolerance check).

## 2026-11-09 – Latency: how it is measured, and the baseline

- **Decision:** latency is measured in audio time by `core/tests/pitch_latency.rs`: a synthetic voice (4 harmonics, phase-continuous) steps between two notes; frames of 2048 every 512 samples at 48 kHz, four onset positions relative to the hop grid. A frame's result exists once its newest sample has arrived, so the delay of a frame is `frame end - onset`. Reported (mean / max over the alignments, ms), each "for good", i.e. from that frame on: (a) `midi` within 50 cents of the new note, (b) `stable_midi` is the new note, (c) the center within ±10 cents of it. Run it with `cargo test -p ktone-core --test pitch_latency -- --nocapture`. The web app adds the rest of the path, shown by the `?debug` overlay: input buffering (the worklet posts 512-sample blocks, so a frame is analyzed as soon as its last block arrives), message passing, the analysis itself, and up to one display frame (~8 ms on average at 60 Hz). `baseLatency`/`outputLatency` of the `AudioContext` describe the output side; browsers do not expose the input latency, typically 5–20 ms.
- **Baseline** (frame 2048, 5-frame median, 30 cent hysteresis, 300 ms center; vibrato ±35 cents at 5.5 Hz):

  | step | (a) midi | (b) stable | (c) center |
  | --- | --- | --- | --- |
  | bass semitone up (A2→B♭2) | 49 / 53 | 60 / 64 | 60 / 64 |
  | bass fourth down | 63 / 67 | 63 / 67 | 63 / 67 |
  | bass E2 → G2 | 60 / 64 | 60 / 64 | 60 / 64 |
  | tenor semitone down | 49 / 53 | 60 / 64 | 60 / 64 |
  | tenor third up | 57 / 61 | 57 / 61 | 57 / 61 |
  | tenor fifth up | 60 / 64 | 60 / 64 | 60 / 64 |
  | tenor octave up | 73 / 77 | 73 / 77 | 73 / 77 |
  | soprano semitone up | 47 / 51 | 60 / 64 | 60 / 64 |
  | soprano sixth down | 52 / 67 | 52 / 67 | 52 / 67 |
  | bass semitone + vibrato | 47 / 51 | 124 / 128 | 263 / 267 |
  | bass fifth + vibrato | 60 / 64 | 60 / 64 | 241 / 245 |
  | tenor semitone + vibrato | 44 / 48 | 124 / 128 | 263 / 267 |
  | tenor third + vibrato | 63 / 67 | 63 / 67 | 247 / 259 |
  | soprano tone + vibrato | 57 / 61 | 124 / 128 | 263 / 267 |

- **Reading:** the detector needs most of its 43 ms frame filled with the new note, and the 5-frame median adds two hops (21 ms), so a new pitch shows up 45–65 ms after the onset, the note 60 ms after it; an octave leap waits for the octave guard. With vibrato, a step of a tone or less is shown only after ~125 ms (a trough of the new note falls back into the hysteresis band of the old one), and the center needs most of its 300 ms window. Before browser overhead, the AGENTS.md budget (≤ 50 ms, aim 30 ms) is already exceeded by the core.

## 2026-11-09 – Lower latency: short window, 3-frame median, a new switching rule, center readiness

- **Short window:** while the current pitch has at least 4 periods in half a frame (≥ 187.5 Hz at 48 kHz, i.e. most tenor and all soprano notes), only the newest 1024 samples are analyzed (`TrackerConfig::short_window`, on by default; never shorter than 256 samples). The full frame is used again for a jump of more than 1.5 semitones, an unclear short window, the drone check, and every note below the limit. Short and full window agree within 0.15 semitone; leaps out of the short range show no octave errors (`core/tests/pitch_short_window.rs`).
- **Median:** 3 frames instead of 5 (one hop less delay). The octave guard (4 frames) still protects against octave errors, and the switching rule below takes over the anti-flicker role of the longer median.
- **Switching rule** (`PitchTracker::decide_note`): within 0.5 semitone of the shown note nothing changes; a jump of more than 1.5 semitones switches at once. In between (past the band of 0.5 + 30 cents hysteresis), the note switches at once when the current note is settled (steady for 3/4 of the center window), during the transit right after an onset or a leap (first 3 frames), or for a straight tone. When the note is swinging (its center history turned by ≥ 0.2 semitone down and up again, i.e. vibrato) or not yet settled, the pitch must stay past the band for `switch_dwell` frames (60 ms, 6 at 48 kHz) or its summed excess past the band must reach 0.3 semitone. A steady (not swinging) note also switches when its center has moved more than half a semitone after a third of the window. This fixes the two ignored voice tests (`bass_c4_vibrato_does_not_flicker`, `ascending_scale_each_note_settles`): wide vibrato (up to ±0.9 semitone at 4.5–6.5 Hz) never switches, while a held pitch past the midpoint is shown as the neighbor within 0.1–0.4 s (`core/tests/pitch_switching.rs`).
- **Center readiness:** `TrackedPitch::center_ready` (WASM slot 14, `PitchFrame.centerReady`, 15 fields) is true once the center can be judged: 3/5 of the center window is filled, or the last 6 estimates lie within 0.08 semitone (a straight tone). It latches until the note changes or the history resets. The cents gauge shows `data-zone="pending"` and the pitch curve draws in a neutral gray until then, so a note no longer starts red or yellow while the center is still catching up; the needle and readout keep moving. A test over 24 phases and several depths and rates checks that a ready center at a vibrato onset is never in the red.
- **`?debug`:** an overlay (and a console line every 5 s) with per-frame analysis time, frames dropped by the scheduler and `baseLatency`/`outputLatency`. Measured in headless Chromium: analysis 0.3 ms mean / 1.7 ms max per frame, no drops, baseLatency 10 ms, outputLatency 40 ms (44.1 kHz).
- **After** (same signals as the baseline; (d) is the time until `center_ready` and the zone shows):

  | step | (a) midi | (b) stable | (c) center | (d) ready |
  | --- | --- | --- | --- | --- |
  | bass semitone up (A2→B♭2) | 39 / 43 | 49 / 53 | 49 / 53 | 103 / 107 |
  | bass fourth down | 52 / 56 | 52 / 56 | 52 / 56 | 105 / 109 |
  | bass E2 → G2 | 49 / 53 | 49 / 53 | 49 / 53 | 103 / 107 |
  | tenor semitone down | 28 / 32 | 33 / 37 | 33 / 37 | 87 / 91 |
  | tenor third up | 47 / 51 | 47 / 51 | 47 / 51 | 100 / 104 |
  | tenor fifth up | 49 / 53 | 49 / 53 | 49 / 53 | 103 / 107 |
  | tenor octave up | 73 / 77 | 73 / 77 | 73 / 77 | 127 / 131 |
  | soprano semitone up | 25 / 29 | 33 / 37 | 33 / 37 | 87 / 91 |
  | soprano sixth down | 52 / 56 | 52 / 56 | 52 / 56 | 105 / 109 |
  | bass semitone + vibrato | 36 / 40 | 135 / 139 | 252 / 256 | 305 / 309 |
  | bass fifth + vibrato | 49 / 53 | 49 / 53 | 156 / 160 | 220 / 224 |
  | tenor semitone + vibrato | 25 / 29 | 124 / 128 | 241 / 245 | 295 / 299 |
  | tenor third + vibrato | 52 / 56 | 52 / 56 | 244 / 248 | 223 / 227 |
  | soprano tone + vibrato | 39 / 45 | 79 / 128 | 199 / 245 | 249 / 299 |

  `core/tests/pitch_latency.rs` asserts bounds on these: 60 ms for (a)–(c) on straight steps (80 for the octave), 150 ms for a vibrato step of up to 2.5 semitones, 300 ms for a vibrato center, readiness within 60 ms after (b) for straight tones and 330 ms for vibrato.
- **Trade-offs:** straight steps now show the note in 33–53 ms (was 57–67), high voices meet the 30 ms target for the raw pitch. The zone appears ~55 ms after a straight note change and ~180 ms after a vibrato one, on purpose. A semitone step with vibrato on a low voice is slightly slower than with the 3-frame median alone (135 ms vs. ~115 ms) because of the swing dwell, the price of the vibrato not flickering. The octave leap still waits for the octave guard. The TS mock engine reports `centerReady` but keeps the simple hysteresis rule. `process` stays allocation-free (`core/tests/pitch_no_alloc.rs` now also steps across the short-window limit).
- **Alternatives considered:** a dwell of 4 frames (wide 4.5 Hz vibrato flickered); a center switch after 4 frames (wide vibrato flipped back and forth); readiness at half the window (+25 cents at 4.5 Hz ±40 cents); a smaller frame overall (loses E2 and bass accuracy, hence the pitch-dependent short window); moving the analysis into the AudioWorklet (out of scope for now, saves message passing only).

## 2026-11-09 – SEO: meta tags, crawler files and a static fallback

- **Decision:** the single page carries everything crawlers and link previews need without running JavaScript:
  - **Head:** a descriptive Russian title and description, canonical link, Open Graph (`website`, `ru_RU` + `en_US`, a 1200×630 image), Twitter Card `summary_large_image` and `WebApplication` JSON-LD (free, any browser, music and education categories).
  - **Site origin:** one build-time value, `VITE_SITE_URL` (default `https://ktone.severnbli.dev`), resolved by the Vite plugin in `web/seo/site.ts`. It is exposed to `index.html` as `%VITE_SITE_URL%` and used to emit `robots.txt` (allow all, sitemap link) and `sitemap.xml` (the one page). The Docker build takes it as a build arg, so self-hosters can point canonical links at their own domain.
  - **Preview image:** `web/public/og-image.png`, generated by `scripts/make-og-image.py` from the brand banner with a Russian tagline (palette PNG, about 50 KB).
  - **Static fallback:** `#root` contains an h1, a short description, the feature list and a `<noscript>` note. An inline script adds a `js` class to `<html>` before the body is parsed, and CSS hides the fallback under it, so normal users never see it flash; React's `createRoot().render` then replaces it.
  - **nginx:** paths whose last segment has an extension are file requests and return a real 404 when missing (previously `/robots.txt` and `/sitemap.xml` returned `index.html` with 200); navigations still fall back to the SPA. Everything outside `/assets/` stays `no-cache`.
  - **Service worker:** `robots.txt`, `sitemap.xml` and `og-image.png` are not precached – the app never requests them.
- **Why:** crawlers without JavaScript (Yandex in many cases, Telegram/VK/Slack link previews) saw only `<title>kTone</title>` and an empty div. The fallback gives them the same text the app is about, and hiding it only when JavaScript runs is not cloaking: a JS-rendering crawler sees the real app, a non-JS one sees an honest description of it.
- **Alternatives:** SSR (needs a Node server instead of static nginx and a server-safe render of an app that is all microphone and canvas – not worth it for one page); build-time prerendering with a headless browser (heavier build, and the prerendered app UI is an idle "Start" screen with less useful text than the hand-written fallback); a `%VITE_…%` value in a committed `.env` file (works, but a typo would ship silently, while the plugin validates the URL and fails the build).
- **Left for the owner:**
  - Verify the domain in Google Search Console and Yandex Webmaster with DNS TXT records in Cloudflare, then submit `https://ktone.severnbli.dev/sitemap.xml` in both.
  - In Cloudflare, make sure Bot Fight Mode / Super Bot Fight Mode and any WAF rules allow verified bots (Googlebot, YandexBot, link preview fetchers such as TelegramBot), and that the "AI crawl" managed `robots.txt` option does not replace ours unless that is intended.
  - Check previews with the Facebook Sharing Debugger, Telegram's @WebpageBot and Google's Rich Results Test after deploy.

### 2026-12-21 – Search indexing follow-up

- The HTTP homepage permanently redirects to HTTPS. The HTTPS URL returns 200, matches the canonical link and sitemap, and allows crawling.
- Google renders JavaScript before indexing. Keep the static HTML fallback visible until React replaces it, so a failed script still leaves useful content. The rendered idle prompt now explains the voice tuner and its note and cents readout in both supported languages.
- Search Console reports the HTTPS URL as crawled but currently excluded. These changes improve the available page content, and indexing remains a Google decision.

## 2026-11-09 – UI redesign: dark stage, one-screen layout, chips and sheets

- **Decision:** the web UI is a dark "stage" by default with a polished light theme. The theme follows `prefers-color-scheme` (dark when there is no preference) unless the user picks one in settings (`theme`: `system` / `dark` / `light`, applied as `<html data-theme>` before paint). All colors, spacing, radii and shadows are CSS custom properties on `:root` in `web/src/styles.css`, redefined once for light.
- **Color roles never overlap:** the brand accent (fuchsia `#c026d3` → violet `#6d28d9`, on the logo's deep indigo) is for chrome and selection only (Start button, selected segments and keys, focus rings, tonic line); accuracy uses mint / amber / coral (`--zone-*`, the logo's mint "hit" dot and coral note); out-of-key notes are sky blue. The logo itself is coral + mint on indigo, not a gradient – so the brand gradient lives in the UI chrome and the logo colors became the accuracy colors. Light theme zone colors are darkened to ≥ 4.5:1 on white; dark theme text is ≥ 7:1.
- **Accuracy is not color-only:** the gauge shows the needle position, tick marks and scale numbers at the zone edges, a center line, a big numeric readout with a check mark on a hit, and lights the «ниже» / «выше» side label when the vibrato center is off. The zones are a clean strip along the track edge instead of translucent fills (those mixed into muddy browns).
- **Layout:** the app is exactly one viewport tall (`100dvh`, safe-area insets): header (logo, key chip, clef chip, settings), then the stage – note + compact staff, full-width gauge, the pitch curve taking the remaining height, a labelled input level meter – and a bottom bar with the drone, a round Start/Stop and a disabled target slot (`FEATURES.target` in `web/src/features.ts`, a placeholder for the target-note feature). From 900×560 the stage is a grid: note | gauge | staff on top, a wide curve, the bar centered. An e2e test asserts no scrolling at 390×844, 360×640 and 1280×800 and ≥ 44 px touch targets.
- **Settings:** key and clef are header chips opening pickers (key: major/minor switch over a 3×5 grid ordered by key signature, 7♭ to 7♯ with C in the middle – a circle of fifths read in rows, usable at 360 px with 56 px cells; clef: list with clef signs). Everything else is a grouped sheet (Звук, Нотация, Точность, Интерфейс) with segmented controls and switches – a bottom sheet on phones, a side panel on desktop – with a light backdrop so detection stays visible. The drone has its own sheet from the bottom bar («Бурдон · до малой октавы»). Sheets are portalled modal dialogs that trap focus, close on Esc or a tap outside and restore focus.
- **Messages:** errors, the paused state with Resume, the level hints and the drone hints are toasts above the bottom bar (components portal them into the toast area).
- **Curve:** labels are placed by priority (tonic, dominant, mediant, rest) only where they fit 16 px apart inside the canvas; the line is drawn in runs of one zone color, each stroked wide and translucent, then thin and solid ("neon" without `shadowBlur`, fewer strokes than before). Measured in headless Chromium at 390×844 while listening: 60 fps with no frame over 25 ms, also with 4× CPU throttling, the same as before the redesign.
- **Accessibility:** only the note (not the 10 Hz frequency readout) is an `aria-live` region; the level meter's gate marker is explained by an info button and `aria-describedby`; `prefers-reduced-motion` turns off animations; system font stack only (works offline, no CDN).
- **Alternatives:** a true circular circle-of-fifths picker (prettier, but 15 keys incl. enharmonic pairs at ≥ 44 px do not fit a 360 px phone readably), inline settings (pushed the stage off screen), native `<dialog>` (not supported by jsdom for tests; the custom sheet is small), `shadowBlur` glow (noticeably costlier on phones).

## 2026-11-09 – Target note: degree + octave, measured from the vibrato center

- **Decision:** the singer can pick a target note («пой эту ноту») as a **scale degree I–VII of the current key plus an octave**, from the bottom-bar target button (the `FEATURES.target` gate is gone). The math is pure functions in `web/src/music/target.ts`; the engine and its `PitchFrame` contract are unchanged.
  - **Note:** the degree's letter and accidental come from `scaleOf` (natural minor for minor keys); the octave is the scientific octave of the target note itself, so C♭4 in C♭ major is «до-бемоль первой октавы» and sounds as B3. A diatonic target therefore never needs an accidental on the staff.
  - **Range:** octaves are limited to the voice range E2–C6 per degree (`octaveRange`); stored or carried-over octaves are clamped into it.
  - **Settings:** `target: { enabled, degree, octave }` (default off, I, 4) and `droneTarget` (default off), sanitized field by field; the octave is clamped against the saved key. A key change keeps the degree and octave (III stays the third of the new key) and clamps the octave.
  - **Default:** switching on picks the tonic in the octave closest to the last sung note (ties go to the lower octave), or before anything was sung the clef's octave (treble, alto: 4; bass, treble 8vb, tenor: 3). While off, the sheet shows the target a switch-on would pick, and picking a degree or stepping the octave also switches it on.
- **Measuring:** with a target, deviation = (`centerMidi` − target) × 100 cents (the vibrato center, as the gauge already used). Rounded to whole semitones:
  - 0 (within ±50 cents): `near` – needle, zones, check mark and side labels as usual, relative to the target;
  - a nonzero multiple of 12: `octave` – «нота верная, октава ниже/выше» («на 2 октавы ниже» for more), describing the octave being sung;
  - otherwise `far` – «выше на 2 полутона» / «ниже на 1 полутон» (Russian plural forms полутон / полутона / полутонов, English semitone / semitones), an instruction where to go, with the needle pinned to the edge and an arrow.
  - With the latency work's `centerReady`, a `near` reading stays `pending` (neutral) until the center is ready; `far` and `octave` show at once, since they do not depend on fine accuracy. The curve follows the same rule.
- **Display:** the note readout keeps showing the sung note and adds «Цель: ми первой октавы» below it (outside the live region); the staff draws the target as a ghost head (outlined, translucent brand accent) to the right of the sung note, which moves left to make room; the pitch curve draws a labelled target line with its ± green band in the accent color (`--curve-target*` tokens), colors the line by the distance from the target, and keeps the view on the target while the sung note is within 5.5 semitones of it (an arrow label at the edge when the target is out of view). The bottom-bar button shows «Цель / ми¹» (traditional Russian octave marks; «E4» in letter mode) and an active state.
- **Drone:** «Бурдон играет цель» in the drone sheet: while a target is on, the drone plays the target instead of the tonic, and the analyzer is told that exact frequency, so the drone filter keeps working.
- **Accessibility:** the sheet is the shared `Sheet` (focus trap, Esc, focus restore; the on/off switch gets the focus); degrees are a native radio group; the octave stepper buttons are disabled at the range ends; the direction message goes to a polite live region outside the meter (a meter's children are presentational) only once it has held for 700 ms, so it is not announced every frame.
- **Why:** degrees match how singers practise (sing the third, the fifth) and keep a target meaningful across keys; the octave switch avoids a 44-key picker on a phone. Measuring from the center keeps vibrato around the target a hit, as without a target. A pinned needle alone says "far" but not how far – the semitone count and the octave hint are the actionable part, and octave errors are the most common confusion for beginners (especially men reading treble clef).
- **Alternatives:** picking the target on the staff or a keyboard (precise, but cramped at 360 px and slower than seven buttons), an octave relative to the tonic instead of the note's own octave (B in C major "octave 4" would sound in octave 4 or 5 depending on convention – the note's own octave reads the same as the preview), a ±1200-cent gauge (unreadable near the target), keeping the view on the sung note only (the target line would often be off screen).

## 2026-11-09 – Build version in the settings "About" section

- **Decision:** the settings sheet ends with «О kTone»: name, tagline, `Версия <version> · <sha>`, a link to the source on GitHub and to the GPL-3.0 license (new tab, `noopener noreferrer`). On screens from 900 px a quiet GitHub icon link sits next to the settings button; phones only get it in settings to keep the header clean. The version is `web/package.json`'s `version`; the build is the short commit SHA from `GITHUB_SHA` in CI or the local Git checkout, else `dev`. Both are injected with Vite `define` in `web/vite.config.ts` and read via `web/src/buildInfo.ts`.
- **Why:** a bug report needs to say which build it is from, and the source link belongs to an open-source app without taking space on the one-screen layout.
- **Alternatives:** running `git rev-parse` in the Vite config (the Docker build context has no `.git`, so it would need a fallback anyway); a generated `version.json` fetched at runtime (an extra request and a service worker cache entry for one string).

## 2026-11-09 – Automatic noise gate

- **Decision:** the RMS gate is set automatically from the measured background noise, with no manual slider. `PitchTracker` (core) estimates the noise floor with **minimum statistics**: the quietest frame RMS over the last 1.5 s of *unpitched* frames, kept as 6 sub-window minima (fixed arrays, allocation-free). The gate is the floor + 11 dB, clamped to −60..−34 dBFS; until 0.5 s of unpitched frames have been seen it stays at `rms_threshold` (0.005, about −46 dBFS).
- **Never learning the voice:** a frame counts as pitched when the detector finds clarity ≥ 0.8 inside 70..1400 Hz – at any level, so frames below the gate are analyzed too (a soft voice or a hum is not noise). Pitched frames and the 0.3 s after them (note tails, reverb, breathy dips inside a note) do not advance the window and can only lower the floor. A sustained note therefore freezes the floor where the last pause left it. Any quieter frame lowers the floor at once; it rises only after a whole window (1.5 s) of louder unpitched sound.
- **API:** `PitchTracker::noise_floor() -> Option<f32>` and `gate() -> f32` (linear RMS, valid after every `process` call, pitched or not); `TrackerConfig` gains `auto_gate` (default on), `noise_window`, `noise_settle`, `noise_holdoff` (frames, sized by `for_hop`); `reset()` also forgets the floor. WASM: `Analyzer.noiseFloor` (0 while unknown) and `Analyzer.gate`. TS `Analyzer`: `noiseFloor: number | null`, `gate: number`; the TS mock ports the estimator (`web/src/engine/noiseFloor.ts`) and both engines run the same noise test. A device change creates a new analyzer, so the floor restarts there. (_An A4 change used to restart it too, through `reset()` in the WASM `configure`; since 2026-11-09 it keeps the floor, see "Hardening" below._)
- **UI:** the meter's gate marker follows the live gate, a subtle band shows the floor (both hidden until known) and the info popover explains them. _Too quiet_ = no pitch, at least 4 dB above the floor and below the gate, for 1 s; unknown floor: no hint. A new _noisy room_ hint («Вокруг шумно – распознавание может пропускать тихие ноты») appears when the gate stays within 3 dB of its maximum (≥ −37 dBFS) for 3 s; it wins over _too quiet_, since noise swells in such a room would otherwise look like a quiet singer. The `ANALYZER_GATE_RMS` duplicate and the −60 dBFS floor guess are gone; only the gate bounds are mirrored in TS (checked against the real engine in `wasm.test.ts`).
- **Measured** (`core/tests/pitch_noise_gate.rs`, 48 kHz, hop 512): the floor is known 0.53 s after start; a −70 dBFS room (pink noise + 50/100 Hz hum) gives a −72 dBFS floor and the −60 dBFS minimum gate, and a −50 dBFS voice is pitched in 184/184 frames (it was below the old fixed −46 dBFS gate); a −45 dBFS room gives a −47 dBFS floor and a −36 dBFS gate with 0 of 372 noise frames pitched, and a −30 dBFS voice in it is pitched in 184/184 frames; white noise from −65 to −25 dBFS is never pitched; a 12 s note at −20 dBFS with breathy dips leaves the floor at −72 dBFS; a 200 ms clap does not move it; quiet → noisy reaches the maximum gate after 1.65 s, noisy → quiet falls back within one frame. Voice fixtures, drone, latency and no-alloc tests are unchanged.
- **Trade-offs:** the floor is a minimum, so it sits 1–2 dB below the mean noise level (the 11 dB margin accounts for it). Frames below the gate now run the detector (the same cost as a voiced frame, so the worst case per frame is unchanged). A steady tonal noise in range (a loud hum, a fan whine with clear pitch) is "pitched" and never trains the floor – the gate stays where it was, and such a tone above it may show as a note, as before. Singing without any pause from the very start keeps the default gate until a breath gives 0.5 s of unpitched audio.
- **Alternatives considered:** a manual sensitivity slider (rejected by the user); an exponential average of unpitched frames with fast attack / slow release (follows the mean, so a single loud stretch drags it up and its release time trades against recovery); a fixed calibration at start (breaks when the room changes, and the user may start singing at once); a percentile over a stored history (needs a sort or a histogram per frame for no gain over sub-window minima).

## 2026-11-09 – Hardening: drone glitch guard, mock parity, A4 and the noise floor, mic list refresh

- **Drone e2e flake, root cause:** a starved audio thread (seen in headless Chromium right after Start, and reproduced in 8 of 10 runs with the e2e container limited to one CPU) loses, repeats or zeroes blocks of the input stream. For the leaking drone that is a phase jump: one least-squares fit of amplitude and phase cannot explain both sides, so the residual stays periodic and the frame passed the drone check as voice, sometimes 25–65 cents off the drone. One such frame put the drone on screen, and the note display keeps the last note (dimmed). Frame dumps from the failing runs showed the accepted frames each held one sample jump of 10× the drone's slope, moving 512 samples per hop through the frame.
- **Decision:** while the drone has leaked in the last 0.5 s (`DRONE_LEAK_MEMORY_SECS`, `drone_leak_memory`), a pitched frame within a semitone (`DRONE_CONFIRM_CENTS` = 100) of the drone or an octave of it is shown only after 5 such frames in a row (`TrackerConfig::drone_confirm`); a glitch stays in a 2048-sample frame for 4 hops. Ported to the TS mock. Tests: `input_glitches_in_the_leaked_drone_are_never_a_note` (6 drones, lost/repeated/zeroed blocks of 128, 300 and 480 samples), a bound on the delay (`a_voice_entering_after_the_leak_is_delayed_only_on_the_drone_pitch`), and the same glitches through both engines in `parity.test.ts`. The drone e2e passed 30 of 30 runs at one CPU afterwards.
- **Trade-off:** with the drone leaking from speakers, a voice entering on the tonic (or within a semitone of it, or an octave) shows up to 4 frames (about 43 ms) later. With headphones (no leak) and for every other note nothing changes. Alternatives: detecting the discontinuity (a sample-jump heuristic is fooled by consonants and noise), fitting each half of the frame (too few periods at D2 for the thresholds), or holding every onset for a few frames in the UI (would add the delay everywhere).
- **Dropouts and the noise floor:** the same starvation inserts blocks of exact zeros. Such a frame is quieter than the room and the minimum-statistics floor followed it down at once (2–4 dB low in the level-quiet e2e at one CPU, so the gate hit −60 dBFS and the −60 dBFS singer meant to stay below it was shown). Frames with 16 digitally silent samples in a row anywhere (`MIN_SILENT_RUN`, as for the silent frame edges) are no longer fed to the estimator, in the core and the mock. Trade-off: an input that is digitally silent in long runs (a muted device, or a 16-bit input in a near-silent room) never trains the floor and keeps the default gate. The e2e check of the hit mark (a one-shot `getComputedStyle` read) now polls, since a single unpitched frame under load can blank the zone for 10 ms.
- **Mock engine parity:** the TS fallback used a plain 15-cent hysteresis on the raw pitch. `web/src/engine/noteTracker.ts` now ports the smoothing half of `PitchTracker` line by line (octave guard, 3-frame median, `decide_note`, swing/settle/transit, center, `center_ready`, the reset after 4 unpitched frames, Rust's half-away-from-zero rounding). The detectors still differ (YIN vs MPM, no short window), so parity is asserted on outcomes, not on bit-exact frames: `parity.test.ts` runs the `pitch_switching.rs` cases (wide vibratos at 4.5–6.5 Hz, a held pitch past the midpoint, a glide through a passing note, a step after a vibrato, straight steps and leaps), an A4 change over a quiet room and drone glitches through the mock and the real WASM engine and checks the same displayed notes and switch times within two hops; a straight tone must give identical notes frame by frame. Six cases fail with the old mock.
- **A4 change keeps the noise floor:** the WASM `configure` no longer calls `reset()` on a new A4. Nothing in the tracker depends on the reference except the displayed note: the history and the center are kept at 440 Hz, and `process` already drops `stable` when `a4_hz` changes, so the next frame re-decides the note (and restarts the center) with the new reference. The noise floor is about the room, so it stays; before, the gate fell back to −46 dBFS for 0.5 s and a quiet singer disappeared. The TS mock already kept its floor and now also keeps its pitch state.
- **Microphone list after permission:** browsers reveal device names after the first successful `getUserMedia` without reliably firing `devicechange`. `openMicStream` announces the grant (`announceMicPermission` in `audio/devices.ts`) and the picker refreshes on it, besides on mount (the settings sheet mounts it on each open) and on `devicechange`.

## 2026-11-10 – Low range mode down to G1

- **Decision:** an optional setting «Низкий диапазон» (off by default) for octavist basses. Off, nothing changes: a 2048-sample frame and the 70 Hz floor (E2 with margin). On, the analyzer is built with a 4096-sample frame (`LOW_RANGE_FRAME_SIZE`) and `TrackerConfig::low_range`, which lowers `min_hz` to 45 Hz (`LOW_RANGE_MIN_HZ`, G1 = 49 Hz with margin) and raises `drone_confirm` to 9 (one more than the hops a stream glitch stays in a 4096 frame). Hop stays 512, so the update rate is the same. The target note's octave range goes down to G1 (`TARGET_LOW_MIN_MIDI`); switching the mode off pulls a lower target back into E2–C6.
- **API:** WASM `new Analyzer(sampleRate, frameSize, hopSize, lowRange)` and `lowRangeFrameSize()`; TS `AnalyzerFactory(sampleRate, { lowRange })`, implemented by both the WASM wrapper and the mock (YIN searching down to 45 Hz on the long frame). The frame size is fixed per analyzer, so `PitchEngine.setLowRange` restarts a running session with a new analyzer (as a device change does); the noise floor is measured again.
- **Why 4096 and not just a lower `min_hz`:** on clean synthetic G1–C2 tones (also with a weak or missing fundamental, jitter, shimmer and 10 dB noise) a 2048 frame already finds the pitch, since G1's period (980 samples) fits under its longest lag (1024 samples, 47 Hz). But that is the edge: a note just under it (F1, E1) falls outside the lag search, and the 2048 detector reports a wrong note (F♯1 for F1, `notes_under_the_floor_are_not_shown`). The 4096 frame reaches 23 Hz, sees the real pitch and rejects it, and gives four periods of G1 instead of two for a real voice.
- **Measured** (`core/tests/pitch_latency.rs`, `low_range_step_latency_table`, 48 kHz): a new note is shown 73–117 ms after the onset (default mode: 49–77 ms for the same steps), about +40 ms for every range, because leaps over 1.5 semitones are re-checked on the full frame. After a leap the zone colors after 144–251 ms (default 104–131 ms): the longer transition stays in the new note's center, so `center_ready` waits for 3/5 of the center window. Small steps inside a note use the 2048 short window from about 94 Hz up. The user accepted the extra delay for this mode; the setting's note says «Отклик чуть медленнее (≈ 40 мс)».
- **Tests:** `core/tests/pitch_low_range.rs` (detector within 3 cents for G1–C2 at 44.1/48 kHz on five bass spectra; no octave errors with noise, vibrato, jitter and short octave glitches; leaps G1 ↔ G3 ↔ C5; E2–C6 still tracked; 40–44 Hz rejected; the default mode shows neither G1 nor G2 for a G1 input); the no-alloc test covers the low-range tracker; the WASM binding test; `parity.test.ts` runs G1–C2, a G1 vibrato, a leap and F1 through the mock and WASM; component tests for the setting and the target range; e2e `low-range.spec.ts` with a G1 fake mic.
- **Alternatives considered:** always using 4096 (adds the delay for everyone), a variable frame size chosen from the current pitch (the frame scheduler and the analyzer would need resizing on the fly, and the frame needed to see a low note is the one that would have to be chosen before seeing it), a third, longer window only below ~94 Hz on top of the existing two (possible later: it would keep the default latency above the bass range, at the cost of one more detector and its fall-back rules).
