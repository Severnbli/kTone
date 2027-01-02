# kTone – Score Practice, Party Rehearsal and Voice Isolation

## Implementation progress

Use this file across sessions. Start from the latest `origin/dev` and check for open milestone PRs. Update this table as part of each milestone PR. Use
the recorded commit IDs to resume work when a prerequisite is still open.
See [decisions](decisions.md) for commands, results and limitations.

| Milestone | State | Evidence and remaining work |
|---|---|---|
| M0 | PR [#26](https://github.com/Severnbli/kTone/pull/26) | Baseline verified at `3eed925`. Rust, 424 web tests, Playwright, Android tests and APK build passed. |
| M1 | PR [#27](https://github.com/Severnbli/kTone/pull/27) | `f27d70f`, `a7e5f4e`, `e34e91d` cover score timing, MusicXML and MXL. 435 web tests, lint, build and Chromium worker smoke test passed. |
| M2 | PR [#28](https://github.com/Severnbli/kTone/pull/28) | `ab1b03a` adds bounded storage, `ac073d2` connects offline import, `083f1c0` adds the audio scheduler and `328eb15` connects the practice screen. Lint, 443 web tests, build and 35 Playwright tests passed. Next M3 solo scoring and reports. |
| M3 | PR [#29](https://github.com/Severnbli/kTone/pull/29) | Solo scoring and local reports. |
| M4 | PR [#30](https://github.com/Severnbli/kTone/pull/30) | MIDI, MuseScore and Android selection. Two matched fixtures across five extensions. Android playback and cold launch verified. Physical microphone routing and interruption checks pending. |
| Studio redesign | PR [#31](https://github.com/Severnbli/kTone/pull/31) | Two modes, shared Party previews, new identity and search metadata. Web and APK checks passed. Verified the launcher, built-in mic, tab switching, background interruption and cold relaunch on Samsung SM-S731B. |
| Studio follow-up | PR [#33](https://github.com/Severnbli/kTone/pull/33) and [#20](https://github.com/Severnbli/kTone/issues/20) | Verified Studio and range switching together on Samsung SM-S731B. Synthetic G1 passed in Chromium. Physical G1 remains unverified. |
| Phase 1 gate | Passed | Two duet fixtures match across five formats. Live scoring checks in `1958e89` and the speed label fix in `c1c7c3b` passed with 481 web tests, 41 Playwright tests and Android checks. See the 2026-12-30 decision log for device limits. |
| M5 | PR [#39](https://github.com/Severnbli/kTone/pull/39) | Optional room service, validated scores, host transport, part assignment and live development UI. Verified local TLS with 32 clients and a Samsung Firefox host with two desktop guests. |
| M6 | Development implementation | Scheduled count-in, per-input feedback and local multi-input practice. Physical multi-input and timing verification remain open. |
| M7 | Complete, PR [#45](https://github.com/Severnbli/kTone/pull/45) | The [four-input Chromium rehearsal](decisions.md#2027-01-02--m7-browser-transport-timing) measured 32.6 ms p95 playhead skew over two minutes. Offline solo practice passed with the room service stopped. The physical rehearsal is deferred until after M9. |
| M8 | Complete | [Calibration and bleed-aware feedback](decisions.md#2027-01-02--m8-room-calibration) for local inputs and conservative cross-device pitch checks. |
| M9 | Complete | [Synthetic isolation benchmark](decisions.md#2027-01-02--m9-local-attribution) reduced false grades from 48 to zero across 300 observations. The physical rehearsal remains deferred. |
| Final physical rehearsal | Deferred | Run the [physical Party check](#final-physical-party-rehearsal) after M9. |

Delivery rule confirmed on 2026-12-28. For every milestone (M0–M9), run the
local checks, push its feature branch and open a separate PR targeting `dev`.
Use the existing draft for a milestone already in progress. List dependencies,
the new commit range and local results. Continue even if earlier PRs are open.
Do not watch, poll or wait for GitHub Actions workflows, CI checks or PR status.
The owner handles merges.
Use the original roadmap below for feature scope.

## Studio redesign – between M4 and M5

- Open Tuner by default. Give Tuner and Practice equal tabs, shared settings and a responsive layout in Russian and English. Practice starts with the local library. Give the notation, transport and live feedback priority during rehearsal.
- Stop capture and drone, pause playback and release wake locks on mode changes. Preserve the current score, position, controls and latest report in memory. Resume explicitly. A reload starts in Tuner with the saved library intact.
- Apply ink blue, warm ivory, electric blue controls, bold numerals and fine staff lines across both themes. Keep the pitch accuracy colors. Refresh the logo, PWA and Android icons, launch colors and social preview.
- Describe the tuner and file-based practice in the searchable HTML, page title, descriptions, structured data, share cards and manifest. Preserve the configurable canonical origin, sitemap and offline support. Keep the development preview out of production builds.
- Prototype Party from both tabs with simulated host and guest views. Cover invitations, readiness, microphone status, per-singer tuning, shared score practice, part assignments, reconnection and leaving. The host switches the entire room between modes, retaining paused rehearsal state. Guests follow the host. Live rooms require M5–M7 and the Phase 1 gate.
- Run the preview at `/party.html` on the Vite development server. The default QR and room code open a local simulation. Set `VITE_PARTY_LIVE=true` for the live room workflow described in the README. The PWA includes the entry in every build and checks the live switch when opening an invitation.
- Verify keyboard access, small screens and landscape, both themes, offline import, audio shutdown and session restoration. Run web and Android checks and record outstanding physical device checks.

### Studio follow-up – phrase practice and bass recognition

- Integrate phrase practice after #31. Open the four-note exercise from the web and WebView Practice library. Verify offline reference playback, recording, replay and two-take comparison. Stop audio and release wake locks on departure. Retain the paused score, position, controls and report.
- Deliver #20 separately. Keep 2048-sample frames and 512-sample packets and hops. Shift the low-range target to G1–C5, with a 768-sample short window and a 1280-sample maximum lag. Offer a manual switch after sustained singing in the other range. Test both directions, target fitting, latency, octave errors and drone rejection at 44.1 and 48 kHz.
- Verify the combined branches locally. Record device results and outstanding checks before proceeding to Party.

## Implementation roadmap for a coding agent

**Status:** Approved product direction; engineering proposal.
**Repository:** https://github.com/Severnbli/kTone
**Starting branch:** `dev` (inspect the current HEAD before modifying).
**Delivery order:** Score practice → Party mode → Voice isolation.

## 1. Mission and confirmed requirements

Extend kTone from a real-time solo tuner into a local-first rehearsal application for individual singers, duets and choirs. Keep its existing tuner mode working, fast, and usable offline.

The user has selected:

- **Formats:** MusicXML (.musicxml/.xml), compressed MusicXML (.mxl), native MuseScore (.mscz/.mscx), and MIDI (.mid/.midi).
- **Platforms:** Web/PWA on desktop and mobile browsers. Native wrappers are outside the current scope.
- **Playback:** Fixed transport tempo with adjustable speed. Do not implement adaptive score following in this scope.
- **Controls:** Individual part solo/mute, tempo adjustment, transposition, measure loops, metronome and count-in.
- **Feedback:** Live pitch/intonation, rhythm/timing, per-note and per-part accuracy statistics, and a post-rehearsal report.
- **Party:** Self-hosted server, room codes and QR codes. Multiple devices and multiple microphones connected to one device must both be supported.
- **Data:** Local score storage and temporary party sharing only. No permanent cloud score library.
- **Isolation:** Separate microphones assigned to singers. Improve rejection of other singers in the room. No general single-microphone polyphonic recognition requirement.

## 2. First actions for the implementing agent

1. Read repository-root and nested `AGENTS.md`, `CLAUDE.md`, README, decision logs and CI workflows.
2. Inspect `dev`: verify exact commit, current architecture, existing tests, Android permissions and audio code. Do not assume the previous inspection captures changes after it.
3. Build and test the unmodified baseline using repository-documented commands. Record any pre-existing failures.
4. Identify the existing audio capture, worklet, WASM API, tracker, settings, UI, persistence and Android lifecycle code. Prefer extension over replacement.
5. Write an architecture decision record with module boundaries, dependency choices and confirmed phase scope.
6. Implement in small reviewable changes. Keep each phase usable. Do not merge/push/deploy without explicit authorization. Do not introduce unrelated refactoring.

### Starting architecture (observed during planning, reverify)
- `core/`: Rust MPM pitch tracker and music theory, including FFT code.
- `wasm/`: WebAssembly bindings.
- `web/`: React + TypeScript PWA and audio worklet; existing tuner UI and drone filtering.
- `android/`: Android WebView wrapper contributed in PR #23; packages web assets and WASM, serves a local HTTPS origin, requests microphone permission. The inspected contribution destroys its WebView in `onStop()` and intentionally restricts networking.
- `scripts/`, `docs/`, Docker and CI already exist.

Reference: https://github.com/Severnbli/kTone/pull/23 and https://github.com/Severnbli/kTone/tree/dev.

## 3. Architecture and boundaries

Use the shared Rust DSP core through WebAssembly. Keep score rehearsal and phrase practice in the web and WebView apps.

```text
User file → isolated local parser → validated canonical score
                                     ├─ Local score library
                                     ├─ Notation renderer
                                     ├─ Playback transport / synthesizer
                                     └─ Expected-note timeline
Local mic(s) → existing MPM trackers → timestamped observations
                                     └─ Matcher → live feedback / report
Party client ↔ optional self-hosted room server ↔ other participants
              (score + control + pitch metadata, no raw audio)
```

Suggested modules (adapt to actual repository conventions):
- score model, importers, validation, transport/event compilation
- playback and notation adapters
- practice scoring, performance recording and reports
- multi-input manager and per-singer analyzer
- party protocol schema, client, room state, server
- calibration and isolation quality estimation

The canonical score and schema should be versioned. Share pure theory/validation logic where sensible; evaluate Rust/WASM parsing versus mature TypeScript parsers on compatibility, performance and maintenance rather than requiring every parser to be written in Rust. Keep raw file parsing out of the server. Proposed Rust server stack: Axum/Tokio or another compatible lightweight framework, subject to repository conventions and dependency review.

## 4. Phase 1 – Score practice (solo)

### 1A. Canonical score model and importer

Define a bounded typed model supporting:
- score metadata, part IDs, staff/voice IDs, clefs, keys, time signatures, tempo changes;
- rational musical positions or integer ticks with explicit resolution; measure identities;
- note pitch in MIDI units, onset, duration, rests, ties, lyrics and written spelling;
- instrument/channel metadata and playback flags;
- distinguish written score from compiled playback timeline (repeats and navigation).
- stable event IDs to associate rendered notes with expected notes and results.

Use one normalized internal timeline for playback and scoring rather than separate competing clocks.

Implement importers in this order:
1. **MusicXML/MXL:** read score-partwise; support separate voices on one staff via voice/staff identifiers, chords, backup/forward, duration divisions, tempo, ties, rests, repeat markings, lyrics. For MXL, use the container manifest to locate the score. Support score-timewise explicitly or report unsupported.
2. **MIDI:** support standard file formats needed for rehearsal (at least type 0 and 1), tempo map, track/channel/voice assignment, note-off and velocity-zero, simultaneous events; do not pretend MIDI contains authoritative engraved notation or individual vocal part identity.
3. **MSCX/MSCZ:** inspect real MuseScore 3/4 format variants and compatibility fixtures; use archive manifest/root where available, select only intended score entries. Prefer a maintained compatible reader if available. Implement a documented supported subset with meaningful warnings, not silent wrong notes. Do not require desktop MuseScore installed for Android or Web.

Treat these as three incremental deliverables within Phase 1. Native MuseScore format fidelity is a risk; avoid promising every engraving feature. For alternate endings, repeats, D.S./D.C., tuplets, grace notes, pickup measures, transposing instruments and complex polyphony: either implement correctly and test or issue actionable unsupported-feature diagnostics. Never silently flatten a part incorrectly.

Local files stay on the device. Support importing, naming, opening and removing songs from bounded local storage (e.g. IndexedDB). No public downloads of scores or bundled proprietary songs. Test with original synthetic or explicitly authorized fixtures.

### 1B. Display and playback

- Evaluate OpenSheetMusicDisplay for MusicXML notation; independently verify its current support, size and license. Use a piano-roll/part view for MIDI where robust notation isn't available. Keep renderer as an adapter to the internal event model.
- Add a score practice screen with responsive layout, selected vocal part, scrolling/following playhead and existing intonation readout. Preserve current tuner routes and settings.
- Implement local synthesis, initially a simple deterministic polyphonic instrument using Web Audio (or a suitable maintained library); render only the imported score. No server audio generation. No assumption that the notation renderer provides playback.
- Provide play/pause, seek, speed, transposition, part solo/mute, measure loop, count-in and metronome. Schedule audio against an AudioContext clock with lookahead, and cancel/rebuild scheduled events on seek, pause, tempo, loop or transpose.
- Tempo multiplier scales the score tempo map; transposition is reflected in playback, expected pitches and notation or clearly identified pitch overlay. Handle octave shift and tuning reference (existing A4 setting). Distinguish playback mute from practice-part selection.
- Offer silent practice / visual metronome and headphone recommendation. Reference playback audible to a mic can produce false positives: do not grade known leakage as singing. Existing drone rejection is a starting point, not a guarantee for accompaniment.

### 1C. Practice scoring and reports

- Use fixed transport time; do not warp the score to match singers.
- Associate capture timestamps with the audio clock; calibrate input/output latency and keep transport discontinuities explicit.
- Track measured frequency, pitch clarity, RMS, voiced state and stable note separately. Add per-note observations without changing existing tuner behavior.
- Intonation error in cents = 1200 × log2(measured Hz / target Hz), not nearest-note distance when grading a specific target.
- Respect ties/rests, articulation, breaths and note transitions; use configurable onset and tolerance windows; score pitch only where voiced confidence is adequate.
- Report early/late onset, missed and unexpected notes, off-pitch direction, voiced coverage, and intonation statistics. Keep uncertainty separate from mistakes. Missing notes and unavailable/muted inputs must not count as correct.
- Preserve existing vibrato-center behavior where appropriate; show instantaneous trace independently of scoring.
- Support part-level and per-note results and a clearly described composite score, if one is introduced. Reports stay local. Allow deletion and useful export (JSON/CSV proposed, not mandatory).
- First release can grade one selected monophonic vocal line while playing other parts, and must flag unsupported within-part chords for vocal grading.

### 1D. Mobile and completion gate

- Android: add a secure native file chooser through WebChromeClient / system document picker, return only selected file handles, enforce sizes, avoid broad storage permissions.
- Keep bundled first-launch offline behavior. Update PWA caching and Android APK builds together.
- Add screen wake handling during practice and interruption recovery; preserve stop-microphone-on-leave privacy behavior.
- On both platforms: test small displays, portrait and landscape, import errors, offline relaunch, microphone routing and pause/resume.

**Gate:** Several original multi-part fixtures across all five extensions share the same expected events; transport features work; live solo practice produces correct event-level and part-level reports; offline PWA and APK pass regression tests. Unsupported score constructs are explicitly documented. Do not start Party until stable.

## 5. Phase 2 – Party mode and multiple inputs

### 2A. Optional self-hosted server

Deploy a small room server separately or as an optional Docker Compose profile, behind HTTPS/WSS. Existing static offline deployments remain usable with no server. Configure server URL (same-origin preferred for web), and document deployment and reverse proxy.

Implement:
- create room, human-readable room code, QR containing a join URL/token; join as guest with display name.
- Host/conductor permissions, assign vocal parts, ready state, list participants and per-input status, remove participants, start/pause/seek/loop/tempo/transposition controls, end session.
- Make Tuner and Practice room modes. The host switches the group together. Include mode and paused score state in room snapshots. Preserve membership, assignments and reports across switches. In Tuner, display each input's note, cents and confidence without requiring a score. In Practice, require a validated score and synchronize its transport.
- Support several singers on one part, conductor as non-singer, part selection per microphone and reconnect without duplicate identity.
- Use cryptographically random session tokens and sufficient-entropy room identifiers, separate host credential, rate-limit code guesses. A room code is not an unlimited authorization token.
- Server is authority for transport state, membership and score revision. No permanent account database required. Guest access is ephemeral.
- Room expiry, connection heartbeat, reconnect backoff, state snapshots, explicit host-disconnect behavior (recommended pause and allow short rejoin; close after grace period). Deny new clients on incompatible protocol version.

### 2B. Protocol and synchronization

Use WebSocket JSON initially if performance is adequate; compact binary later only if measured necessary. Version and validate every message. Separate bounded score submission (e.g. authenticated HTTP) from frequent pitch/control messages.

Transport messages include session/room revision, monotonic server start time or future start deadline, musical position, rate, loop, playback state. Ping/pong estimate clock offset and RTT; schedule synchronized count-in and start on local audio clocks. Correct drift gently or resynchronize on safe boundaries. Never use packet arrival order or wall-clock time as the capture time.

Pitch message minimum fields: input/singer identity (bound to authenticated session), sequence, capture timestamp, frequency, level, clarity and voiced/uncertain state. Optionally add calibrated candidate harmonic energies in Phase 3. Validate finite ranges and monotonic/allowed timestamps. Forward only relevant latest data; throttle visual updates independently of processing.

Avoid raw microphone audio over network. Each phone performs local MPM as before. Score data is canonical and bounded; server validates it independently even if the official client already checked it. Every recipient validates again. Host chooses playback arrangement: default one audible playback source in-room or headphones, other devices receive visual timing to avoid competing speaker leakage. Handle playback network delays and reconnects.

### 2C. Multiple microphones on a single device

Introduce a common input abstraction (one or N inputs per client):
- enumerate input devices after permission; bind explicit deviceId and selected part; one independent detector and state per input.
- Support multichannel audio interfaces where browser/driver exposes channels: split them explicitly without downmixing. Prefer shared hardware sampling clock for isolation.
- Separate USB capture streams may differ in clocks and resampling delay; maintain input timestamps and calibrate independently.
- Request raw-suitable capture settings (AGC/noise suppression/echo cancellation off where available) and verify applied settings. Actual simultaneous capture varies by platform/driver; fail clearly instead of falling back to duplicate use of one mic.
- Test desktop browsers first and Android where hardware supports it. Mobile party has one mic/device as reliable default; don't promise multi-USB on every phone.
- A single device may join a party with multiple registered input identities; standalone multi-input practice should work locally, without server.

### 2D. Browser release

Offer an opt-in Party entry on the same HTTPS origin as the solo app. Verify that invitation links work under service worker control, the screen stays awake during playback and the offline solo workflow works without the room service.

**M7 gate:** Verify host and guest actions, synchronized transport, per-input feedback and safe reconnects in browsers. Run room abuse and load tests and verify offline solo practice with the server disabled. Defer the physical Party rehearsal until after M9.

## 6. Phase 3 – Voice isolation and robust same-room detection

The challenge is bleed: another singer may be louder on an assigned microphone, especially during rests. Do not attempt to infer singer identity from pitch only. Use separate microphones and quality-aware decisions. Do not subtract unaligned raw phone signals.

### 3A. Calibration and setup guidance

- Guide close placement (headset or directional microphone preferred; phone close and positioned away from neighbors).
- Measure room silence/noise floor per input, clipping and microphone level.
- Prompt each singer to sing alone at representative pitches and volume, while all inputs listen.
- Estimate calibrated relative leakage matrix across inputs, ideally frequency-band aware; compare levels in consistent units with measured gain scaling. Warn if AGC or unstable signals make comparisons unreliable.
- Set quality states (good / marginal / poor) and recommend repositioning/recalibration. Proposed initial isolation thresholds: 15 dB good, 8–15 dB marginal, below 8 dB poor; tune from data; not universal guarantees.

### 3B. Cross-input rejection and confidence

- Fuse timestamp-aligned pitch candidates, relative spectral/level evidence, leakage calibration, expected-note context and temporal continuity.
- Use expected pitches as soft prior only; never force target match or hide genuine wrong notes. Unison, close intervals, octaves, quiet voices and loud neighbors are ambiguity cases.
- If source cannot be attributed reliably, mark uncertain rather than grading another singer. Preserve distinct states: silence, unknown, likely bleed, valid, missed note.
- Respect singer rests and evaluate leakage separately from pitch errors.
- Start with gates and conservative evidence association before attempting advanced cancellation. A level comparison alone is insufficient when microphones differ in gain or singers sing the same pitch.

### 3C. Optional advanced isolation after benchmarks

Only if measurable improvement: investigate harmonic evidence extraction, calibrated multichannel filtering and adaptive crosstalk cancellation for inputs from a shared-clock interface. Use isolated original microphone recordings with known ground truth mixed at calibrated levels. Multi-device metadata-only mode does not support waveform cancellation; avoid adding raw audio transport unless separately approved and justified. General single-mic polyphonic detection is out of scope.

**Gate:** A singer's microphone during their rest is not falsely marked correct when another singer sings their target; ordinary singing, pitch mistakes, overlapping harmonics, unison, moving singers and uneven levels are tested. Report false attribution, missed-vocal rate, cents error, uncertain coverage and latency alongside baseline MPM. Do not claim individual accuracy where isolation is insufficient.

## 7. Security, resource limits and privacy (cross-cutting)

No server-side parsing/decompression of original music files. Parse locally in a worker; enforce limits while streaming/decompressing, then validate structure. Worker timeout must terminate work and release resources. Rust/WASM alone does not guarantee safe resource use.

Suggested initial caps, to be measured with real user-authorized fixtures:
| Resource | Proposed cap |
|---|---:|
| Original import size | 10 MiB |
| Total expanded archive bytes | 30 MiB |
| Archive entries | 128 |
| Parts / tracks | 32 |
| Measures | 2,000 |
| Compiled musical events incl. repeat expansion | 100,000 |
| Local parser execution budget | 5 seconds (tune for low-end phones) |
| Canonical transmitted score | 1 MiB |
| Participants / input identities | 32 per room (separate limits configurable) |
| Pitch stream per input | 50 messages/s burst-limited |
| Pitch message | 256 bytes proposed; tune to protocol |
| Score revisions | 3/minute/room |
| Idle room expiration | 15 min proposed; active rehearsal stays alive |

- Inspect file signatures/structure, don't trust MIME/extensions, reject unsupported archive paths, nested archives, excessive expansion, oversized entries and malformed offsets. Never extract arbitrary paths. Ignore unneeded attachments and remote resources.
- XML: disable external entity resolution, external DTD fetching and XInclude; handle MusicXML standard DOCTYPE safely without network/entity expansion or strip via trusted parser path; reject unsupported declarations. Bound depth, elements, attributes, strings and expansion. Never render user HTML or execute embedded links/scripts. Safe text rendering.
- Enforce canonical schema, lengths, finite numbers, references, event counts, durations and processing bounds at client and server. Bound decoded as well as encoded data.
- Enforce authentication/authorization per action, origin rules, WSS, body/message size caps before unbounded parsing, rate limits per connection/session/IP (consider shared NAT), total room/connection caps, score download/forward fan-out limits, bounded queues and slow-consumer eviction. Limit server CPU/RAM; clean up disconnects and expired rooms. Use structured logs without raw score contents, tokens or audio.
- Music score and part metadata only in temporary room state; no raw audio capture persistence or server upload. Reports locally stored; disclose what peers/host see before joining. Do not expose identifiable participant data beyond room membership.
- Pin dependencies, audit licenses against repository GPL-3.0, scan dependencies and run adversarial fixtures. Do not treat malware scanning or extension checks as sole defense.

References:
- https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html
- https://handbook.musescore.org/file-management/working-with-musicxml-files

## 8. QA and performance targets

Targets below are proposed engineering goals, not measured promises. Establish baseline on reference devices and adjust transparently.

- Build: existing Rust workspace tests, web lint/typecheck/test/build, room server tests and browser checks for both build modes.
- Fixtures: original synthetic scores with equivalent events across formats, tempo changes, ties, rests, voice separation, repeated sections, and deliberately malformed/bounded input cases. Verify exact expected timelines.
- DSP tests: synthetic tones, recorded authorized voices, noise, vibrato, silence, octave errors, unison, harmonic overlap, mixed levels, microphone mismatch.
- UI tests: solo workflow, loops, controls, score position, report, permission denied, unavailable input, join/leave/reconnect and host-only actions.
- Network tests: simulated latency, jitter, out-of-order sequences, reconnect, malicious messages, size limits and room expiry. Measure bandwidth and high-fan-out pressure.
- Real devices: mobile and desktop browsers including Firefox, Chrome and Safari where supported; external USB/multichannel device as available. Test at least 30 min rehearsal, rotation, screen lock, background/foreground, phone call interruption, reconnect and airplane/offline solo.
- Measure end-to-end feedback lag (initial aim p95 ≤150 ms for ordinary vocal range, report low-range separately), synchronized start error (aim ≤50 ms on stable same-room Wi-Fi after calibration), sustained CPU, memory, battery, thermal behavior, accuracy/uncertainty and server load. Publish concrete device/network conditions. A missed performance target triggers diagnosis rather than a false release claim.
- Accessibility: keyboard and touch, readable note/part labels, color not sole correctness signal, sensible focus, responsive layout, existing Russian/English translations.

## 9. Milestones and acceptance

| Milestone | Deliverable | Required prerequisite |
|---|---|---|
| M0 | Baseline verification, ADRs, fixtures, CI plan | None |
| M1 | Canonical score and MusicXML/MXL importer | M0 |
| M2 | Fixed-tempo score renderer/player, controls | M1 |
| M3 | Solo practice feedback and report | M2 |
| M4 | MIDI and native MuseScore import, offline/mobile verification | M1–M3 |
| M5 | Room server, secure protocol, host/guest workflow | Phase 1 gate |
| M6 | Sync, per-singer feedback and multi-input capture | M5 |
| M7 | Cross-platform party release and abuse/load tests | M6 |
| M8 | Room calibration and bleed-aware confidence | M7 |
| M9 | Verified isolation improvements; optional advanced shared-clock DSP | M8 and evidence |

For each milestone, deliver source and tests, documentation and known limitations, update the decision log, and record commands actually run and outcomes. Feature flags or isolated routes should preserve stable solo functionality until release gates pass. No speculative estimates as commitments.

## 10. Explicitly deferred or not yet decided

- iOS native app, permanent cloud library, LAN-only/no-server party discovery, general single-mic polyphonic detection, automatic score-following/adaptive tempo, raw audio networking and recording uploads are outside the approved scope.
- Proposed implementation choices requiring validation: notation/synthesis/parser dependencies, exact protocol encoding, default caps and scoring weights, report export format, host disconnect grace period and hardware support. Record decisions and rationale; get user input if choices change product scope, privacy, cost or compatibility.
- Native MuseScore coverage and mobile capture limitations must be documented. This roadmap is based on a repository inspection and product decisions, not a fresh build, benchmark or full score-import prototype.

## Agent execution instruction

Begin with M0, then implement the roadmap sequentially. Do not try to write all phases in one unreviewable change. For each phase, inspect actual source, propose exact changed files and tests, implement and validate, then report completed acceptance criteria and remaining blockers. Preserve current behavior and offline functionality; stop for clarification if a security, privacy, licensing or product decision cannot be resolved within the approved constraints.

## Final physical Party rehearsal

Run this check once M9 is complete. Join two mobile guests by scanning the desktop host’s QR code. Use two independent desktop microphones and four live singers, two per part. Check each input alone, then rehearse together for 30 minutes. Verify host and guest controls, per-singer feedback, screen wake during playback and guest reconnection with manual capture restart. Record devices, browsers, network, audio start skew, drift, feedback latency and resource use in the decision log.
