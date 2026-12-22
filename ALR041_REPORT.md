# ALR-041 implementation report

The importer now uses the existing `get_skin.py` pipeline through both supported entry points. Batch selection is explicit and JP-only.

Available commands from the repository directory:

```powershell
py get_skin.py --select aerbien_5 --jp
py get_skin.py --select aerbien_5 chicheng_5 --jp
py get_skin.py --first 10 --jp
py get_all_skins.py --all --jp
```

Repeating a command resumes an interrupted import. Existing valid files are retained. Completed imports write an ignored `.jp-origin.json` marker with region and skin identifiers. Unknown existing folders are left untouched and require safe migration. A per-run report is written to `assets/import-report.json`. This file and downloaded game resources are ignored by Git.

Use `py get_skin.py --first 10 --jp --dry-run` to preview a selection without changing files.

## Development import

Eight new JP packages were imported with `py get_skin.py --first 8 --jp --workers 4`.

- 8/8 packages passed model, Animator, states, physics, texture, and referenced-motion validation.
- 8/8 were added to the generated local catalog.
- Two packages reported a missing voice metadata key. The model import continued.
- Napoli remained present and was not overwritten.

## Checks

- `python -m unittest discover -s tests` passed.
- `node --test tests/napoli-voice-map.test.cjs` passed.
- Windows Edge 159 headless with external requests blocked rendered three imported skins. The checks observed WebGL, physics, idle, states, drawables, and motion definitions for each. Screenshots were retained outside the repository under `%TEMP%`.
- Edge observed automatic Napoli local audio still active after switching back to `nabulesi_3`. A separate new pointer-trigger voice start was not counted in this session because the selected test hit returned to the login audio already in progress. This is a verification limitation, not a change to the ALR-040 controller hook.
- Full-library import was not run during development.

The Nagami engine, Cubism Core, existing runtime, and proprietary resources were not modified or added to Git.
