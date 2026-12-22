# Napoli JP local viewer

This fork adds a local Nagami setup for Napoli `nabulesi_3`. All game-derived assets are prepared on the owner's machine. The generated `assets/nabulesi_3` folder and skin-list JavaScript files are ignored by Git and must remain private.

## Prepare the local package

Requirements are Windows, Python 3.10 or newer, an internet connection during preparation, the extracted Napoli directory, and the locally prepared Japanese WAV files. The default batch paths match sibling `AzurLaneResearch` and `AzurLaneLocalData` checkouts.

From Explorer, run `setup-napoli.bat`, accept the shown paths, and wait for the verification summary. Or from PowerShell run:

```powershell
python setup_napoli.py `
  --local-assets "C:\Projects\AzurLaneResearch\extracted\nabulesi_3" `
  --voice-root "C:\Projects\AzurLaneLocalData\JP\Napoli\cue_extracted"
```

The setup validates pinned JP model, animator and state JSON; fetches the 102 referenced JP motion files; copies MOC3, three textures and physics from the local extracted package; and copies readable WAVs from the three recognized Napoli cue banks. Conflicting existing files are left untouched and reported. No game-derived assets, voices or extra runtime libraries belong in a commit.

## Launch offline

After setup, disconnect from the internet if desired. Run `run-local.bat`, or from PowerShell run:

```powershell
python run_local.py
```

The launcher checks the local files, starts an HTTP server bound only to `127.0.0.1`, and opens Microsoft Edge. Press Ctrl+C in the console to stop the server. No server is installed as a service.

In **Viewer**, Napoli starts with its login motion and returns to idle. Nagami's existing pointer controller handles taps and forwards pointer movement; the **Animations** tab lists its motion groups for manual playback. In **Quotes**, select a motion or select one of the **Local Japanese voices** buttons. Voice buttons show the source cue and bank only. All 77 cues stay available manually.

Automatic mappings use the existing `NagamiCore.Controller.onActionChange` callback. One binding is confirmed in the viewer, `touch_head → cv-69902/touch_head_2`. Twelve additional mappings are explicitly marked inferred from the JP tables and Animator action/clip data: `touch_body → touch_1_2`, `touch_special → touch_2_2`, `complete → expedition`, `login → login_2`, `wedding → propose`, `home → home_2`, `mail → mail`, `main_1 → main_1_2`, `main_2 → main_2_2`, `main_3 → main_3_2`, `mission → task`, and `mission_complete → mission_complete` (all in `cv-69902`). The viewer lacks the intimacy/extra-line selection state, so `_ex1100` variants are excluded. The client-side event routing itself remains an inference. The other 64 WAV cues have no automatic animation match.

Nagami's `get_skin.py` uses voice metadata and `VOICE_MAP` aliases to save OGG files under UI keys, while the generic playback path tries the motion-group name. Napoli's JP Cue names do not consistently match those action names, so this local WAV path uses the explicit JP-derived map above and keeps other cues manual.

## Verification

The launcher and package preparation have automated Python tests in `tests/`. `node --test tests/napoli-voice-map.test.cjs` checks mapping confidence, cue availability, and unsupported/conditional cues. Windows Edge 159 with external hosts blocked verified a real TouchBody tap calling `onActionChange` for `main_3` and starting `main_3_2.wav`, manual `touch_special` and confirmed `touch_head` playback, and a repeated `touch_special` that used the no-new-callback fallback and started one WAV. Browser playback time advanced and no external requests or page errors were observed. Audible output through a physical audio device was not assessed in headless mode.
