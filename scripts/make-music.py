#!/usr/bin/env python3
"""Composes the Studio's background music from scratch (no samples, so no licences
and nothing for YouTube Content ID to claim).

Four short, loopable tracks, one per reel feeling (src/video.mjs picks one from the
storyboard's mood when no `music` is given):
  bright   C major, 112 BPM: ukulele strums, glockenspiel, claps   (sunrise, jungle)
  warm     F major, 88 BPM: electric piano, marimba, soft snaps     (cream)
  curious  A minor, 100 BPM: pizzicato ostinato, ticking, bells     (galaxy: puzzles)
  playful  G major, 120 BPM: marimba bounce, glockenspiel, claps    (ocean)

Writes brand/music/<name>.m4a (AAC, 44.1 kHz stereo, about -15 LUFS). Deterministic:
running it again gives the same tracks. Needs only Python 3 and ffmpeg.

    python3 scripts/make-music.py            # all tracks
    python3 scripts/make-music.py curious    # one track
"""

import json
import math
import random
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

RATE = 32000  # synthesis rate; ffmpeg resamples to 44.1 kHz at the end
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "brand" / "music"

NAMES = "C C# D D# E F F# G G# A A# B".split()
FLATS = {"Db": "C#", "Eb": "D#", "Gb": "F#", "Ab": "G#", "Bb": "A#"}


def freq(note):
    """'A4' -> 440.0, 'Bb3' -> 233.08."""
    name, octave = note[:-1], int(note[-1])
    name = FLATS.get(name, name)
    return 440.0 * 2 ** ((NAMES.index(name) + 12 * (octave + 1) - 69) / 12)


# ---------------------------------------------------------------- instruments
# Every voice returns a mono list at RATE, peak about 1. Notes repeat a lot, so
# they're cached by their parameters and each is synthesised once.

_cache = {}


def cached(fn):
    def wrap(*args):
        key = (fn.__name__, args)
        if key not in _cache:
            _cache[key] = fn(*args)
        return _cache[key]
    return wrap


def _onepole_lp(xs, cutoff):
    a = math.exp(-2 * math.pi * cutoff / RATE)
    y, out = 0.0, []
    for x in xs:
        y = (1 - a) * x + a * y
        out.append(y)
    return out


def _onepole_hp(xs, cutoff):
    low = _onepole_lp(xs, cutoff)
    return [x - l for x, l in zip(xs, low)]


def _noise(n, seed):
    rnd = random.Random(seed)
    return [rnd.uniform(-1, 1) for _ in range(n)]


@cached
def pluck(f, seconds, damping=0.996, brightness=0.5, seed=1):
    """Karplus-Strong string: a ukulele / guitar-like pluck."""
    period = max(2, round(RATE / f - 0.5))
    buf = _onepole_lp(_noise(period, seed), 1500 + 6000 * brightness)
    peak = max(abs(x) for x in buf) or 1
    buf = [x / peak for x in buf]
    n = int(RATE * seconds)
    out = [0.0] * n
    i = 0
    for k in range(n):
        nxt = (i + 1) % period
        v = buf[i]
        out[k] = v
        buf[i] = damping * 0.5 * (v + buf[nxt])
        i = nxt
    # a short release so a cut-off note never clicks
    tail = min(n, int(RATE * 0.03))
    for k in range(tail):
        out[n - tail + k] *= 1 - k / tail
    return out


def _partials(f, seconds, parts, attack=0.002):
    """Sum of decaying sines; parts = [(ratio, amp, decay)]. Uses the phasor
    recurrence s[n] = 2cos(w)s[n-1] - s[n-2], much faster than math.sin."""
    n = int(RATE * seconds)
    out = [0.0] * n
    for ratio, amp, decay in parts:
        w = 2 * math.pi * f * ratio / RATE
        if w >= math.pi:
            continue
        c = 2 * math.cos(w)
        s1, s2 = math.sin(-w), math.sin(-2 * w)
        g = math.exp(-decay / RATE)
        e = amp
        for k in range(n):
            s = c * s1 - s2
            s2, s1 = s1, s
            out[k] += e * s
            e *= g
    att = int(RATE * attack)
    for k in range(min(att, n)):
        out[k] *= k / att
    tail = min(n, int(RATE * 0.02))
    for k in range(tail):
        out[n - tail + k] *= 1 - k / tail
    return out


@cached
def glock(f, seconds):
    return _partials(f, seconds, [(1, 1.0, 2.6), (2.76, 0.25, 9), (5.4, 0.08, 18)])


@cached
def marimba(f, seconds):
    return _partials(f, seconds, [(1, 1.0, 5.5), (3.93, 0.18, 22), (9.2, 0.03, 40)], attack=0.003)


@cached
def bell(f, seconds):
    return _partials(f, seconds, [(1, 1.0, 1.6), (2.0, 0.3, 3.5), (3.0, 0.12, 6), (4.2, 0.06, 9)])


@cached
def epiano(f, seconds):
    """Two-operator FM electric piano with a little tine."""
    n = int(RATE * seconds)
    out = []
    w = 2 * math.pi * f / RATE
    for k in range(n):
        t = k / RATE
        index = 1.1 * math.exp(-t * 3.5) + 0.12
        ph = w * k
        v = math.sin(ph + index * math.sin(ph)) * math.exp(-t * 1.1)
        v += 0.05 * math.sin(14 * ph) * math.exp(-t * 14)
        out.append(v * min(1.0, t / 0.004))
    tail = min(n, int(RATE * 0.05))
    for k in range(tail):
        out[n - tail + k] *= 1 - k / tail
    return out


@cached
def pad(f, seconds):
    """Soft sustained chord tone: slow swell, gentle fade."""
    tone = _partials(f, seconds, [(1, 1.0, 0.0), (2, 0.18, 0.0), (1.003, 0.6, 0.0)])
    n = len(tone)
    att, rel = int(RATE * 0.6), int(RATE * 0.8)
    for k in range(n):
        env = min(1.0, k / att) * min(1.0, (n - k) / rel)
        tone[k] *= env
    return tone


@cached
def bass(f, seconds):
    n = int(RATE * seconds)
    out = []
    w = 2 * math.pi * f / RATE
    for k in range(n):
        t = k / RATE
        v = math.sin(w * k) + 0.25 * math.sin(2 * w * k) + 0.08 * math.sin(3 * w * k)
        env = min(1.0, t / 0.008) * (0.55 + 0.45 * math.exp(-t * 6))
        out.append(math.tanh(1.3 * v) * env)
    rel = min(n, int(RATE * 0.06))
    for k in range(rel):
        out[n - rel + k] *= 1 - k / rel
    return out


@cached
def kick(soft=False):
    n = int(RATE * 0.42)
    out, ph = [], 0.0
    for k in range(n):
        t = k / RATE
        f = 44 + (70 if soft else 95) * math.exp(-t * 32)
        ph += 2 * math.pi * f / RATE
        out.append(math.sin(ph) * math.exp(-t * (11 if soft else 8)))
    click = _onepole_hp(_noise(int(RATE * 0.004), 3), 2000)
    for k, c in enumerate(click):
        out[k] += (0.1 if soft else 0.25) * c
    return out


@cached
def clap():
    n = int(RATE * 0.22)
    raw = _onepole_lp(_onepole_hp(_noise(n, 11), 900), 3200)
    out = []
    for k in range(n):
        t = k / RATE
        burst = sum(math.exp(-(t - d) * 180) for d in (0.0, 0.011, 0.022) if t >= d)
        out.append(raw[k] * (burst + 0.5 * math.exp(-max(0.0, t - 0.022) * 22)))
    peak = max(abs(x) for x in out)
    return [x / peak for x in out]


@cached
def snap():
    n = int(RATE * 0.08)
    raw = _onepole_hp(_noise(n, 17), 1800)
    body = _partials(1700, 0.08, [(1, 0.5, 60)])
    return [(r * math.exp(-k / RATE * 70) + body[k]) for k, r in enumerate(raw)]


@cached
def shaker(accent=False):
    n = int(RATE * 0.07)
    raw = _onepole_hp(_onepole_hp(_noise(n, 23 if accent else 29), 4500), 4500)
    out = []
    for k in range(n):
        t = k / RATE
        out.append(raw[k] * min(1.0, t / 0.006) * math.exp(-t * (38 if accent else 55)))
    peak = max(abs(x) for x in out)
    return [x / peak for x in out]


@cached
def tick(high=True):
    f = 2300 if high else 1650
    return _partials(f, 0.05, [(1, 1.0, 90), (2.3, 0.2, 140)], attack=0.0005)


# ---------------------------------------------------------------- arranging

class Mix:
    """Two stereo buses: dry, and a send that gets the reverb."""

    def __init__(self, seconds):
        self.n = int(RATE * seconds) + RATE * 2
        self.dry = [[0.0] * self.n, [0.0] * self.n]
        self.wet = [[0.0] * self.n, [0.0] * self.n]
        self.rnd = random.Random(42)

    def add(self, sound, at, gain=1.0, pan=0.0, send=0.2, humanize=True):
        if humanize:
            at += self.rnd.uniform(-0.004, 0.004)
            gain *= self.rnd.uniform(0.9, 1.05)
        start = max(0, int(at * RATE))
        end = min(self.n, start + len(sound))
        if end <= start:
            return
        src = sound[: end - start]
        left, right = math.cos((pan + 1) * math.pi / 4), math.sin((pan + 1) * math.pi / 4)
        for bus, amount in ((self.dry, 1.0), (self.wet, send)):
            if amount <= 0:
                continue
            for ch, g in ((0, left * gain * amount), (1, right * gain * amount)):
                buf = bus[ch]
                buf[start:end] = [x + g * y for x, y in zip(buf[start:end], src)]


def phrase(spec):
    """'E5:2 r:1 G5:1' -> [(note|None, eighths)]"""
    out = []
    for tok in spec.split():
        note, length = tok.split(":")
        out.append((None if note == "r" else note, float(length)))
    return out


def play_melody(mix, voice, bars, bar_len, start_bar, gain, pan, send, note_len=None):
    eighth = bar_len / 8
    for b, spec in enumerate(bars):
        t = (start_bar + b) * bar_len
        for note, length in phrase(spec):
            if note:
                dur = note_len or max(0.25, length * eighth + 0.35)
                mix.add(voice(freq(note), round(dur, 3)), t, gain, pan, send)
            t += length * eighth


# ---------------------------------------------------------------- tracks

def track_bright():
    bpm, bars = 112, 17
    bar = 60 / bpm * 4
    e = bar / 8
    mix = Mix(bars * bar)
    chords = [  # ukulele voicings (G C E A tuning) + bass root/fifth
        (["G4", "C4", "E4", "C5"], "C2", "G2"),
        (["G4", "D4", "G4", "B4"], "G2", "D3"),
        (["A4", "C4", "E4", "A4"], "A2", "E3"),
        (["A4", "C4", "F4", "A4"], "F2", "C3"),
    ]
    strum = [(0, "d", 1.0), (2, "d", 0.8), (3, "u", 0.6), (5, "u", 0.65), (6, "d", 0.8), (7, "u", 0.55)]
    melody = [
        "E5:2 G5:2 C6:3 r:1", "B5:2 A5:1 G5:1 D5:3 r:1", "C6:2 B5:1 A5:1 E5:3 r:1", "F5:1 G5:1 A5:2 G5:2 r:2",
        "G5:1 A5:1 G5:1 E5:1 C5:2 E5:2", "D5:2 G5:2 B5:3 r:1", "A5:1 G5:1 E5:1 G5:1 A5:2 C6:2", "A5:2 G5:2 E5:2 r:2",
    ]
    for b in range(bars):
        t0 = b * bar
        strings, root, fifth = chords[b % 4]
        for pos, direction, vel in strum:
            order = strings if direction == "d" else list(reversed(strings))
            for i, s in enumerate(order):
                mix.add(pluck(freq(s), 0.9, 0.995, 0.55 if direction == "d" else 0.4, i + 1),
                        t0 + pos * e + i * 0.012, 0.16 * vel, -0.25 + 0.15 * i, 0.18)
        for i in range(16):
            mix.add(shaker(i % 4 == 2), t0 + i * e / 2, 0.06 if i % 2 else 0.1, 0.45, 0.05)
        for pos, note, length in ((0, root, 3), (3, root, 1), (4, fifth, 2), (6, root, 2)):
            mix.add(bass(freq(note) * (2 if pos == 6 else 1), round(length * e * 0.95, 3)), t0 + pos * e, 0.42, 0, 0.0)
        if b >= 1:
            mix.add(kick(), t0, 0.75, 0, 0.0)
            mix.add(kick(), t0 + 4 * e, 0.7, 0, 0.0)
            if b >= 9:
                mix.add(kick(), t0 + 7 * e, 0.4, 0, 0.0)
            mix.add(clap(), t0 + 2 * e, 0.28, 0.1, 0.25)
            mix.add(clap(), t0 + 6 * e, 0.28, 0.1, 0.25)
    play_melody(mix, glock, melody, bar, 1, 0.2, 0.2, 0.35)
    play_melody(mix, glock, melody, bar, 9, 0.22, 0.2, 0.35)
    play_melody(mix, marimba, [s.replace("5", "4").replace("6", "5") for s in melody[4:]], bar, 13, 0.12, -0.35, 0.2)
    return mix, bars * bar


def track_warm():
    bpm, bars = 88, 13
    bar = 60 / bpm * 4
    e = bar / 8
    mix = Mix(bars * bar)
    chords = [
        (["F3", "A3", "C4", "E4"], "F2"),
        (["D3", "F3", "A3", "C4"], "D2"),
        (["G3", "Bb3", "D4", "F4"], "G2"),
        (["E3", "Bb3", "D4", "G4"], "C2"),
    ]
    melody = [
        "C5:2 A4:2 F5:3 E5:1", "D5:4 A4:2 C5:2", "Bb4:2 D5:2 F5:2 E5:1 D5:1", "C5:4 G4:2 r:2",
        "A4:1 C5:1 F5:2 G5:2 A5:2", "F5:3 E5:1 D5:2 C5:2", "D5:2 Bb4:2 D5:2 F5:2", "E5:4 r:4",
    ]
    for b in range(bars):
        t0 = b * bar
        notes, root = chords[b % 4]
        for pos, vel, length in ((0, 1.0, 3), (3, 0.6, 2), (5, 0.75, 3)):
            for i, s in enumerate(notes):
                mix.add(epiano(freq(s), round(length * e + 0.4, 3)), t0 + pos * e + i * 0.006, 0.11 * vel, -0.3 + 0.2 * i, 0.3)
        mix.add(bass(freq(root), round(5 * e, 3)), t0, 0.4, 0, 0.0)
        mix.add(bass(freq(root) * 1.5, round(2.8 * e, 3)), t0 + 5 * e, 0.3, 0, 0.0)
        if b >= 1:
            mix.add(kick(True), t0, 0.6, 0, 0.0)
            mix.add(kick(True), t0 + 5 * e, 0.45, 0, 0.0)
            mix.add(snap(), t0 + 2 * e, 0.22, -0.15, 0.3)
            mix.add(snap(), t0 + 6 * e, 0.22, -0.15, 0.3)
            for i in range(8):  # gently swung hats
                mix.add(shaker(i % 2 == 0), t0 + i * e + (0.03 if i % 2 else 0), 0.05, 0.4, 0.05)
    play_melody(mix, marimba, melody, bar, 1, 0.26, 0.15, 0.3)
    play_melody(mix, marimba, melody[:4], bar, 9, 0.26, 0.15, 0.3)
    play_melody(mix, glock, [s.replace("4:", "5:") for s in melody[:4]], bar, 9, 0.06, -0.3, 0.4)
    return mix, bars * bar


def track_curious():
    bpm, bars = 100, 17
    bar = 60 / bpm * 4
    e = bar / 8
    mix = Mix(bars * bar)
    chords = [("A", ["A2", "E3", "A3", "E3", "C4", "E3", "A3", "E3"], ["A3", "C4", "E4"]),
              ("F", ["F2", "C3", "F3", "C3", "A3", "C3", "F3", "C3"], ["F3", "A3", "C4"]),
              ("C", ["C3", "G3", "C4", "G3", "E4", "G3", "C4", "G3"], ["G3", "C4", "E4"]),
              ("G", ["G2", "D3", "G3", "D3", "B3", "D3", "G3", "D3"], ["G3", "B3", "D4"])]
    motif = ["E5:1 r:1 A5:1 r:1 B5:2 C6:2", "r:8", "C6:1 r:1 B5:1 r:1 G5:2 E5:2", "r:8",
             "A5:1 r:1 C6:1 r:1 E6:2 D6:2", "r:8", "C6:1 B5:1 A5:1 G5:1 E5:2 r:2", "r:8"]
    for b in range(bars):
        t0 = b * bar
        _, ostinato, padnotes = chords[b % 4]
        for i, note in enumerate(ostinato):
            mix.add(pluck(freq(note), 0.32, 0.982, 0.35, i + 1), t0 + i * e, 0.22 if i % 4 == 0 else 0.15, -0.2, 0.2)
        for i in range(8):
            mix.add(tick(i % 2 == 0), t0 + i * e, 0.08, 0.5, 0.1)
        if b >= 1:
            for s in padnotes:
                mix.add(pad(freq(s), round(bar + 0.3, 3)), t0, 0.05, -0.4, 0.5, humanize=False)
        if b >= 1:
            mix.add(kick(True), t0, 0.55, 0, 0.0)
            mix.add(kick(True), t0 + 4 * e, 0.35, 0, 0.0)
            mix.add(bass(freq(ostinato[0]), round(3.5 * e, 3)), t0, 0.35, 0, 0.0)
            mix.add(snap(), t0 + 6 * e, 0.12, 0.2, 0.3)
    play_melody(mix, bell, motif, bar, 1, 0.14, 0.25, 0.45, note_len=1.4)
    play_melody(mix, bell, motif, bar, 9, 0.14, 0.25, 0.45, note_len=1.4)
    return mix, bars * bar


def track_playful():
    bpm, bars = 120, 21
    bar = 60 / bpm * 4
    e = bar / 8
    mix = Mix(bars * bar)
    chords = [(["G3", "B3", "D4", "G4"], "G2"), (["E3", "G3", "B3", "E4"], "E2"),
              (["C4", "E4", "G4", "C5"], "C2"), (["D4", "F#4", "A4", "D5"], "D2")]
    melody = [
        "B4:1 D5:1 G5:2 F#5:1 G5:1 A5:2", "G5:2 E5:2 B4:2 r:2", "C5:1 E5:1 G5:2 A5:1 G5:1 E5:2", "F#5:2 A5:2 D6:2 r:2",
        "D6:1 B5:1 G5:2 A5:1 B5:1 G5:2", "E5:2 G5:2 B5:3 r:1", "A5:1 G5:1 E5:1 G5:1 C6:2 B5:2", "A5:2 F#5:2 D5:2 r:2",
    ]
    arp = [0, 1, 2, 3, 2, 1, 2, 3]
    for b in range(bars):
        t0 = b * bar
        notes, root = chords[b % 4]
        for i, idx in enumerate(arp):
            mix.add(marimba(freq(notes[idx]), 0.5), t0 + i * e, 0.2 if i % 2 == 0 else 0.14, -0.3, 0.2)
        for i in range(16):
            mix.add(shaker(i % 4 == 2), t0 + i * e / 2, 0.05 if i % 2 else 0.08, 0.45, 0.05)
        if b >= 1:
            for beat in range(4):
                mix.add(kick(), t0 + beat * 2 * e, 0.6 if beat % 2 == 0 else 0.45, 0, 0.0)
            mix.add(clap(), t0 + 2 * e, 0.26, 0.1, 0.25)
            mix.add(clap(), t0 + 6 * e, 0.26, 0.1, 0.25)
            for pos in (0, 3, 4, 6):
                f = freq(root) * (2 if pos == 6 else 1)
                mix.add(bass(f, round((3 if pos == 0 else 1.5) * e * 0.9, 3)), t0 + pos * e, 0.4, 0, 0.0)
    play_melody(mix, glock, melody, bar, 1, 0.2, 0.25, 0.35)
    play_melody(mix, glock, melody, bar, 9, 0.2, 0.25, 0.35)
    play_melody(mix, pluck_lead, melody[4:], bar, 13, 0.16, -0.2, 0.25)
    play_melody(mix, glock, melody[:4], bar, 17, 0.18, 0.25, 0.35)
    return mix, bars * bar


def pluck_lead(f, seconds):
    return pluck(f, seconds, 0.996, 0.7, 5) if f < 700 else glock(f, seconds)


TRACKS = {"bright": track_bright, "warm": track_warm, "curious": track_curious, "playful": track_playful}


# ---------------------------------------------------------------- output

def write_wav(path, left, right):
    peak = max(1e-9, max(max(abs(x) for x in left), max(abs(x) for x in right)))
    scale = 0.9 / peak
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(RATE)
        frames = bytearray()
        for a, b in zip(left, right):
            frames += struct.pack("<hh", int(a * scale * 32767), int(b * scale * 32767))
        w.writeframes(bytes(frames))
    return scale


def reverb_ir(seconds=1.6):
    """Stereo impulse response: darkened noise with an exponential tail."""
    n = int(RATE * seconds)
    pre = int(RATE * 0.018)
    chans = []
    for seed in (101, 202):
        noise = _onepole_lp(_noise(n, seed), 5200)
        chans.append([0.0] * pre + [x * math.exp(-6.9 * (k / RATE) / seconds) for k, x in enumerate(noise)][: n - pre])
    return chans


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def render(name):
    mix, seconds = TRACKS[name]()
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        dry_scale = write_wav(tmp / "dry.wav", *mix.dry)
        # the send keeps the dry bus's scale so the balance stays as arranged
        wet_scale = write_wav(tmp / "wet.wav", *mix.wet)
        write_wav(tmp / "ir.wav", *reverb_ir())
        wet_gain = 0.8 * dry_scale / wet_scale
        chain = (
            f"[1:a][2:a]afir=gtype=gn[rv];"
            f"[rv]volume={wet_gain:.4f},highpass=f=200[rvh];"
            f"[0:a][rvh]amix=inputs=2:normalize=0,"
            f"atrim=0:{seconds + 1.2:.3f},afade=t=out:st={seconds:.3f}:d=1.2,"
            "highpass=f=32,acompressor=threshold=-18dB:ratio=2.5:attack=15:release=180:makeup=2,"
            "alimiter=limit=0.89,aresample=44100[pre]"
        )
        mixed = tmp / "mixed.wav"
        ffmpeg("-i", tmp / "dry.wav", "-i", tmp / "wet.wav", "-i", tmp / "ir.wav",
               "-filter_complex", chain, "-map", "[pre]", mixed)
        # two-pass loudness normalisation to about -15 LUFS
        r = subprocess.run(["ffmpeg", "-hide_banner", "-i", mixed, "-af",
                            "loudnorm=I=-15:TP=-1.5:LRA=9:print_format=json", "-f", "null", "-"],
                           capture_output=True, text=True, check=True)
        m = json.loads(r.stderr[r.stderr.rindex("{"):r.stderr.rindex("}") + 1])
        OUT.mkdir(parents=True, exist_ok=True)
        out = OUT / f"{name}.m4a"
        ffmpeg("-i", mixed, "-af",
               f"loudnorm=I=-15:TP=-1.5:LRA=9:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
               f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true,"
               "aresample=44100",
               "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out)
    print(f"{out.relative_to(ROOT)}  {seconds:.1f}s")


if __name__ == "__main__":
    for track in sys.argv[1:] or TRACKS:
        render(track)
