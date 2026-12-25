# OpenDX7

**Version 2.0**

A Yamaha DX7 in your browser. No plugins, no installs, no accounts: open it and play.

### ▶ [Play now](https://keithadler.github.io/opendx7/)

![OpenDX7 playing a C major chord](docs/screenshot.jpg)

Built on the Web Audio API with no dependencies. Checked against the [Dexed/msfa](https://github.com/asb2m10/dexed) open-source DX7 engine for accuracy.

Created by Keith Adler.

## What it does

**Sound**
- Six-operator FM with all 32 algorithms, routed as Dexed routes them
- Envelopes, output levels, velocity, key scaling and feedback on Dexed's curves
- 16 voices, or mono with legato and glide
- Sample-accurate arpeggiator on the audio thread: five patterns, up to four octaves, latch
- Stereo chorus, ping-pong delay and reverb, each adjustable, with eleven presets

**See it work**
- The algorithm is drawn live. Each operator lights up as it sounds, and the carriers land on the output waveform
- Click an operator to edit it, drag it sideways to change its level, double-click to mute it
- Drag envelope points directly. Edits are heard on notes you are already holding
- Chord, key and next-chord suggestions while you play

**Patches**
- 32 original built-in voices
- Opens real `.SYX` files: 32-voice banks and single voices. Drop one anywhere on the page
- Exports the whole bank as a standard `.SYX`, readable by a DX7 or Dexed
- **Store** keeps your own voices in this browser
- **Share** copies a link that contains the entire sound. Nothing is uploaded
- **Invent** makes a new sound, **Mutate** makes a relative of the current one, and **Undo** goes back

**Play**
- MIDI in: velocity, sustain, pitch bend, mod wheel, aftertouch, program change
- Multi-touch keyboard: strike nearer the front edge to play harder, slide to glide across keys
- Record what you play to a WAV file
- Plays any `.MID` file you drop on it
- Works on phones and tablets, and offline once loaded

## Quick start

```
python3 -m http.server 8080
```

Open http://localhost:8080 and play.

## Keyboard

| Keys | Action |
|------|--------|
| A S D F G H J K L ; ' | White keys from C4 |
| W E T Y U O P | Black keys from C#4 |
| Z X C V B N M | White keys from C3 |
| − and = | Octave down, up |
| ← and → | Previous, next voice (or adjust the focused control) |
| Ctrl or Cmd + Z | Undo |

Double-click any control to reset it. Hold Shift while dragging for fine adjustment.

## Architecture

```
index.html               the panel
css/style.css            styles
js/main.js               state, controls and wiring
js/dx7-processor.js      AudioWorklet: FM engine, voices, arpeggiator
js/dx7-patch.js          patch structures, SysEx reading and writing, built-in voices
js/audio.js              effects, limiter, recording
js/recorder-processor.js AudioWorklet: captures the output
js/algo-display.js       live algorithm diagram and chart
js/env-display.js        draggable envelopes
js/param.js              data-entry fader
js/keyboard.js           on-screen keyboard
js/lcd.js                dot-matrix display
js/generate.js           Invent and Mutate
js/share.js              patch links
js/midi-player.js        MIDI file player
js/chord-detect.js       chord and key detection
sw.js                    offline support
test/                    test suites
```

## Tests

```
for t in test/*.js; do node "$t" || break; done
```

## References

- [Dexed](https://github.com/asb2m10/dexed) — open-source DX7 plugin (Apache 2.0)
- [Ken Shirriff's DX7 reverse engineering](https://www.righto.com/2021/11/reverse-engineering-yamaha-dx7.html)
- [ajxs DX7 technical analysis](https://ajxs.me/blog/Yamaha_DX7_Technical_Analysis.html)

## Changelog

#### Version 2.0
- New interface, modelled on the original panel: 32 voice buttons, a dot-matrix LCD, a live algorithm diagram and an algorithm chart. The old layout ran off the side of a 1440-pixel window and did not fit a phone at all.
- The engine uses about a quarter of the CPU it did (16 voices: 19.9% of one core before, 4.8% after, measured in Node). Its output is sample-for-sample identical on all 32 built-in voices.
- Mono now works. The button was there, but it was not connected to anything.
- Glide starts from the last note played. It used to start from whatever pitch the assigned voice had last held.
- Fixed LFO delay running 64 times too slow, the counterpart of the LFO speed bug fixed in 0.2.
- Editing a patch changes notes that are already sounding.
- Taking over a voice, or changing patch, fades the old sound over 64 samples instead of cutting it. Released voices are taken before held ones.
- A voice ends when its carriers do. A modulator with a long release could hold a silent voice open.
- Muting an operator no longer writes zero into the patch, where it could be saved.
- The mod wheel now adds vibrato on every built-in voice except INIT VOICE. Most had a pitch sensitivity of zero, so it did nothing.
- Ping-pong delay is stereo. Effects are individually adjustable.
- Reads single-voice `.SYX` files, and refuses files that are not DX7 dumps instead of loading noise.
- Export writes your whole bank. It used to write one voice and 31 blanks.
- A key released while audio was still starting no longer leaves a note stuck, nor does switching windows while holding one.
- Removed the last external requests: a keyboard script from another site, and web fonts.
- Added the arpeggiator, WAV recording, patch links, Invent, Mutate, Undo, stored voices, MIDI file playback and offline support.
- Added `test/features-test.js`.

#### Version 1.1
- Fixed 13 built-in patches whose operators sat at the wrong indices for their algorithm after the v1.0 operator-order migration — modulation chains were dead or carriers played at modulator levels (FM Bass, Synth Bass, FM Brass, Soft Brass, String Pad, Warm Strings, Flute Tone, Reed Pipe, Synth Lead, Bright Lead, Harpsichord, Choir Pad, Deep Sub Bass, Pluck Bass, Warm Pad, Sync Lead).
- Fixed a stray full-level INIT sine that leaked into every built-in patch not explicitly configuring OP1.
- Operator tabs now edit the operator they're labeled with (tab 1 edited OP6 due to the msfa/Dexed ops[] ordering).
- SysEx export no longer corrupts zero-valued parameters (detune 0, coarse 0.5 ratio, transpose 0, pitch EG zeros); pitch bend range 0 is honored.
- LFO delay direction corrected: higher values now wait longer before the LFO fades in, matching the DX7.
- Algorithms 4 and 6 now use the DX7's loop feedback (OP4→OP6, OP5→OP6) instead of OP6 self-feedback.
- Algorithm diagrams redrawn from the engine's routing table — 24 of 32 were wrong (carriers, chains, or feedback op).
- Fixed a race where two quick notes during audio startup created a second AudioContext.
- Double-click knob reset now returns center-based knobs (detune, transpose, pitch EG levels, PB range) to their defaults instead of zero.
- Mod wheel and aftertouch now add vibrato (LFO pitch depth) instead of statically detuning the note.
- Removed the donation link from the README.

#### Version 1.3
- Gave the patches a keyboard. Every one held the same relative brightness from the bottom of the range to the top, which is the signature of an FM patch that was programmed at middle C and never played anywhere else: hold the modulation index constant as you climb and the upper octaves turn shrill and thin. Modulators now scale down above middle C, the way a real instrument loses harmonics as it rises, so the character at C4 and below is untouched and the top softens.
- Rebuilt the two electric pianos, which were the weakest patches in the bank and one of them is what loads on startup. Every operator sat at ratio 1, so neither had a tine: the defining sound of FM electric piano was a sine wave with a tick on the front. Both now carry a 14:1 tine modulator that dies inside a tenth of a second, and velocity drives it, so playing harder opens the timbre instead of only raising the level. Measured at the strike: 298 Hz before, 1633 Hz now.
- Gave the bank a velocity response. Twenty-one of the thirty-two patches ignored how hard you played entirely. Thirty do now; the two that still do not are a drawbar organ, which is not touch sensitive on the real instrument, and the INIT sine.
- Fixed three patches that died before they rang. Their carriers held the third envelope level at zero, so the note walked down to silence while the key was still held: the mallet was gone in a tenth of a second, the harpsichord inside one. Mallet Hit and Clavinet also gained a second and third voice, and FM Bass a second carrier it was not using.
- Levelled the bank, so changing patch no longer changes volume. The loudest patch now sits under 1 dB above the median, where the spread used to reach 20 dB.
- Added `test/bank-test.js`: 78 checks that every patch sounds, answers the hand, holds its level, rings if it is named after something struck, and does not click on release. Each assertion was confirmed by making the bank wrong and watching it fail.
- Removed 259 lines of dead patch data that shipped to every visitor. It also shadowed the live bank during edits, since it came first in the file and shared its text.

#### Version 1.2
- The bundled 32-patch bank is the only bank that ships, and it is original work. Version 1.0 removed Yamaha's ROM cartridge data, but a later change fetched the same cartridge at page load from two strangers' repositories, which put it back in all but name. One of those two URLs is now a 404, so the page was also one dead link away from silently changing what it sounds like. Load your own cartridge with **LOAD SYX**.
- Fixed the visualizations coming up the wrong size on a cold load. Each canvas is laid out at `width: 100%` with `height: auto`, so its height came from its backing store while its backing store was sized from its height. A circular definition settles on whichever measurement happens first, and on an empty cache that measurement happened before the stylesheet applied: the algorithm diagram was drawn into a 4x4 buffer and stretched across 272 pixels, and nothing redrew it for the rest of the session. Each canvas now declares its aspect ratio in CSS, and a `ResizeObserver` redraws it when its box changes.
- Added tests for three behaviours that were unguarded: modulation buses summing rather than overwriting (the version 1.0 fix, which nothing was protecting), amplitude modulation only ever attenuating, and pitch modulation actually moving the pitch. Each was verified by breaking the engine and watching the new test fail.

#### Version 1.0
- Fixed SysEx operator ordering — loaded .SYX banks were mirror-imaged relative to their algorithm roles (carriers became modulators), producing near-noise. Import/export now use msfa/Dexed operator order to match the engine.
- Fixed modulation bus summing — modulators that add to an internal bus (algorithm opcodes 0x05/0x25/0xc5) were overwriting the bus and leaking into the audio output as carriers. Now matches Dexed's `render()` add-vs-overwrite semantics.
- Corrected per-algorithm carrier counts and the default INIT voice for the fixed operator order.
- These fixes resolve the v0.2 known issue: loaded patches now match a real DX7 / Dexed, including high-feedback and complex modulation patches.
- Removed the copyrighted Yamaha ROM cartridge data; supply your own .SYX banks via **LOAD SYX**.

#### Version 0.2
- Fixed LFO running 64x too slow (advanced per-sample instead of per-block)
- Fixed output scaling to match Dexed's >>4 normalization — eliminates clipping on multi-carrier patches
- Fixed effects chain: reverb/delay isolated through master bus with brick-wall limiter
- Delay feedback clamped to prevent runaway
- Default patch set to Elec Piano 1 on startup
- Next chord suggestions stay visible until new chord played

#### Version 0.1
- Initial release

## License

MIT — see [LICENSE](LICENSE).
