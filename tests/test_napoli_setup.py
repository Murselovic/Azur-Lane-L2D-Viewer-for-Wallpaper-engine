import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import setup_napoli


def write_test_wav(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(44100)
        wav.writeframes(b"\x01\x00" * 64)


class NapoliSetupTests(unittest.TestCase):
    def test_motion_paths_reject_traversal_and_ambiguous_separators(self):
        for value in ("../outside.json", "motions/../../outside.json", "motions\\idle.json", "motions/idle.json?x"):
            with self.subTest(value=value), self.assertRaises(setup_napoli.SetupError):
                setup_napoli.safe_motion_path(value)

    def test_only_the_confirmed_touch_head_voice_is_automatically_bound(self):
        cues = [
            {"bank": "cv-69902", "cue": "touch_head_2"},
            {"bank": "cv-69902", "cue": "login_2"},
        ]
        self.assertEqual(
            setup_napoli.confirmed_voice_bindings(cues),
            {"touch_head": setup_napoli.CONFIRMED_BINDINGS["touch_head"]},
        )
        self.assertEqual(setup_napoli.confirmed_voice_bindings(cues[:1]), {"touch_head": setup_napoli.CONFIRMED_BINDINGS["touch_head"]})
        self.assertEqual(setup_napoli.confirmed_voice_bindings(cues[1:]), {})

    def test_voice_collection_keeps_bank_identity_and_copies_wavs(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for bank in setup_napoli.VOICE_BANKS:
                (root / bank).mkdir()
            write_test_wav(root / "cv-69902" / "touch_head_2.wav")
            write_test_wav(root / "cv-69902" / "login_2.wav")
            write_test_wav(root / "cv-69902-gift" / "present_like.wav")
            output = root / "package"

            with patch.object(setup_napoli, "ASSET_ROOT", output):
                cues, hashes = setup_napoli.collect_voices(root)

            self.assertEqual(len(cues), 3)
            self.assertEqual(len(hashes), 3)
            self.assertEqual(
                {entry["file"] for entry in cues},
                {
                    "sounds/cv-69902/touch_head_2.wav",
                    "sounds/cv-69902/login_2.wav",
                    "sounds/cv-69902-gift/present_like.wav",
                },
            )
            self.assertTrue((output / "sounds/cv-69902/touch_head_2.wav").is_file())

    def test_invalid_wav_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for bank in setup_napoli.VOICE_BANKS:
                (root / bank).mkdir()
            (root / "cv-69902" / "broken.wav").write_bytes(b"not a wav")
            with patch.object(setup_napoli, "ASSET_ROOT", root / "package"):
                with self.assertRaises(setup_napoli.SetupError):
                    setup_napoli.collect_voices(root)


if __name__ == "__main__":
    unittest.main()
