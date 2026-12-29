"""Does the edit cut to the music?  .venv/Scripts/python beats.py video.mp4 1.2,3.4,5.6  ->  one line of JSON (librosa)"""
import json
import sys

import librosa
import numpy as np
from faster_whisper.audio import decode_audio

NEAR = 0.07  # seconds: about two frames
RATE = 22050
sound = decode_audio(sys.argv[1], sampling_rate=RATE)
cuts = [float(t) for t in sys.argv[2].split(",") if t] if len(sys.argv) > 2 else []
# drums only: a voice has no steady beat and confuses the count
tempo, beats = librosa.beat.beat_track(y=librosa.effects.percussive(sound), sr=RATE, units="time")
out = {"bpm": round(float(np.atleast_1d(tempo)[0]), 1), "beats": len(beats)}
if len(beats) > 8 and len(cuts) > 7:
    out["cuts_on_beat"] = round(100 * float(np.mean([np.min(np.abs(beats - t)) <= NEAR for t in cuts])))
    out["by_chance"] = round(100 * min(1.0, 2 * NEAR / float(np.median(np.diff(beats)))))
print(json.dumps(out))
