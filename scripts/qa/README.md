# QA device harness (QA-01)

Shared tools for every device check on the Realme RMX3782 and for the journey tests QA-02 to QA-09.
They only observe the app; they never change product behaviour. Node 22, `adb` and `ffmpeg` on the Mac,
and `tatva-live` on `PATH`. No package to install.

## The five rules

1. **A screenshot before every tap.** The runner takes `tatva-live shot` before it acts on the phone.
2. **Never touch payment controls.** A step whose target says Pay, Subscribe, Buy or Purchase stops the run, and so does a tap on a control that says one of them on the screen, whatever the step calls it.
3. **Sign-ins and codes are the founder's.** They are `founder` steps: the runner pauses and waits. It never types a password or code.
4. **Staging only.** The runner refuses to start unless the live app's API host is staging, and never takes over a phone another session has claimed.
5. **Evidence stays on the SSD**, in `TATVA-MVP-EXPERIENCE/EVIDENCE/<ID>/`, never in this repository or a pull request.

## Run a journey

```bash
tatva-live claim QA-02 && export TATVA_LIVE_OWNER=QA-02
node scripts/qa/journey-runner.mjs scripts/qa/journeys/J1.yaml --dry-run      # check the script only
node scripts/qa/journey-runner.mjs scripts/qa/journeys/J1.yaml --evidence QA-02
node scripts/qa/check-evidence.mjs QA-02
tatva-live release
```

At each step the terminal shows the step number, the screen id, the instruction and what must be visible,
then asks "pass, or fail with a note". A founder step shows "Founder needed: ... Press Enter when done".
After the journey the runner saves `logs-<journey>.txt` (`tatva-live logs 200`), `flags-<YYYY-MM>.txt`
(`tatva-live flags`) and `crash-<journey>.txt` (`adb logcat -b crash`); any fatal exception line fails the run.

## Journey script format

A journey is `scripts/qa/journeys/<J-id>.yaml`, written in a strict YAML subset (maps by two-space
indentation, `- key: value` lists, `[a, b]` inline lists, plain or quoted values, `#` comments; no
anchors, tabs or multi-line strings).

```yaml
id: J1
title: New homeowner to first Tatva AI redesign
role: homeowner            # homeowner, professional, staff or none
preconditions:
  switches: [nav_v3, ai_redesign]
  account: staging test homeowner
  network: wifi            # or 3g, offline
steps:
  - n: 1
    do: Open the Create sheet
    screen: SCR-06         # an id from 09-SCREEN-INVENTORY.md
    expect: Six intents are listed
    kind: tap              # tap, type, wait, founder, observe, scroll, back
    target: Create         # visible text to tap (tap and type steps)
    timing: open-create    # optional timing point; scroll20s also reads janky frames
    network: offline       # optional: airplane mode for this step, "offline" goes in the file name
    settle: 1.5            # optional: seconds to wait after tap, back or scroll (default 1.5)
    evidence: create sheet # becomes 01-create-sheet.png
    criteria: [OX-1]
```

Check every script parses: `node scripts/qa/journey-runner.mjs <file> --dry-run`.

## Measure

- **Tap to first response**: record with scrcpy from the SSD (the RMX3782 refuses `adb shell screenrecord`):
  `scrcpy --no-playback --no-audio --no-control --max-fps 30 --max-size 720 --record r.mp4 --time-limit 6`.
  Turn on Android "show touches" for the recording so the tap frame is visible (`adb shell settings put system
  show_touches 1`, then back to 0). Find the tap frame, then `node scripts/qa/frames-latency.mjs r.mp4 --tap-frame 31`. Five runs:
  `--median a.mp4 b.mp4 c.mp4 d.mp4 e.mp4 --tap-frames 31,29,30,33,30`. The output shows the threshold and
  frame numbers so a person can check them by hand. Run `ffmpeg` through `cdt-heavy`.
- **Janky frames over a 20 s scroll**: a `scroll` step with `timing: scroll20s` resets
  `dumpsys gfxinfo`, scrolls, and saves `gfxinfo-<step>.txt` with the percentage.

## Evidence folder

`EVIDENCE/<ID>/` holds screenshots named `NN-name.png`, recordings `name.mp4` (180 s cap), `logs-*.txt`,
`flags-*.txt` and one `RESULT.md` copied from `EVIDENCE/_template/RESULT.md`: device, commit and PR lines,
then a "Criteria" table of criterion id, threshold, measured value, how measured and pass or fail.
`check-evidence.mjs` refuses a folder with an empty or TBD row, a named file that is missing, a badly
named screenshot, a file above the size cap, or secret-like text.

## Existing tools beside it

`tatva-live walk` stays the 125-screen parity tool. The Maestro flows in `apps/mobile/.maestro/` are for CI
or cloud runs and are not changed here.
