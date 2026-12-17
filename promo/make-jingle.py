#!/usr/bin/env python3
"""Buat jingle musik Alinea (40 detik, stereo 48 kHz) secara prosedural.

Jingle: 96 BPM, progresi A - E/G# - F#m - D, pad hangat + arpeggio bell,
bass lembut, dan resolusi di nada A. Hasil: assets/jingle.wav
"""
import numpy as np
import wave

SR = 48000
DUR = 40.0
N = int(SR * DUR)
BPM = 96.0
BEAT = 60.0 / BPM
BAR = 4 * BEAT

rng = np.random.default_rng(20261217)


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def add(buf, start, sig, pan=0.0):
    i = int(round(start * SR))
    if i >= N:
        return
    sig = sig[: N - i]
    l = np.sqrt((1 - pan) / 2)
    r = np.sqrt((1 + pan) / 2)
    buf[0, i:i + len(sig)] += sig * l
    buf[1, i:i + len(sig)] += sig * r


def env(n, a=0.01, d=0.3, s=0.0, r=0.2):
    """ADSR sederhana dengan panjang n sampel."""
    a_n = max(1, int(a * SR))
    r_n = max(1, int(r * SR))
    e = np.ones(n)
    e[:min(a_n, n)] = np.linspace(0, 1, min(a_n, n))
    if s > 0:
        hold = max(0, n - a_n - r_n)
        e[a_n:a_n + hold] = 1.0
        e[a_n + hold:] = np.linspace(1, s, len(e[a_n + hold:]))
    else:
        e[a_n:] = np.exp(-np.arange(n - a_n) / (d * SR))
    if r_n < n:
        e[-r_n:] *= np.linspace(1, 0, r_n)
    return e


def bell(freq, dur=1.4, amp=0.12):
    n = int(dur * SR)
    t = np.arange(n) / SR
    parts = [(1.0, 1.0, 0.9), (2.0, 0.42, 0.55), (3.0, 0.18, 0.35), (4.18, 0.08, 0.22)]
    sig = np.zeros(n)
    for mult, a, tau in parts:
        sig += a * np.sin(2 * np.pi * freq * mult * t) * np.exp(-t / (tau * 0.7))
    sig *= env(n, a=0.004, d=dur / 3.2)
    return sig * amp


def pad_note(freq, dur=2.7, amp=0.035):
    n = int(dur * SR)
    t = np.arange(n) / SR
    vib = 1 + 0.0015 * np.sin(2 * np.pi * 0.18 * t)
    sig = np.zeros(n)
    for mult, a in [(1, 1.0), (2, 0.28), (3, 0.12), (4, 0.05)]:
        sig += a * np.sin(2 * np.pi * freq * mult * t * vib + rng.uniform(0, 6.28))
    sig *= env(n, a=0.45, d=0.4, s=0.75, r=0.7)
    return sig * amp


def bass(freq, dur=1.15, amp=0.13):
    n = int(dur * SR)
    t = np.arange(n) / SR
    sig = np.sin(2 * np.pi * freq * t) + 0.22 * np.sin(2 * np.pi * 2 * freq * t)
    sig *= env(n, a=0.012, d=0.45)
    return sig * amp


def shaker(dur=0.05, amp=0.012):
    n = int(dur * SR)
    noise = rng.standard_normal(n)
    noise = np.diff(np.concatenate([[0], noise]))  # high-pass
    noise *= np.exp(-np.arange(n) / (0.010 * SR))
    return noise * amp


def reverb(buf, wet=0.2, length=1.3):
    n_ir = int(length * SR)
    t = np.arange(n_ir) / SR
    out = np.empty_like(buf)
    size = 1 << int(np.ceil(np.log2(N + n_ir)))
    for ch in range(2):
        ir = rng.standard_normal(n_ir) * np.exp(-t / 0.38)
        ir[: int(0.006 * SR)] *= np.linspace(0, 1, int(0.006 * SR))
        ir /= np.sqrt((ir ** 2).sum())
        a = np.fft.rfft(buf[ch], size)
        b = np.fft.rfft(ir, size)
        out[ch] = np.fft.irfft(a * b, size)[:N]
    return buf * (1 - wet) + out * wet


def main():
    buf = np.zeros((2, N))

    prog = [
        [57, 61, 64],  # A
        [56, 59, 64],  # E/G#
        [54, 57, 61],  # F#m
        [50, 54, 57],  # D
    ]
    roots = [45, 44, 42, 38]

    # Pad + bass per bar, 16 bar.
    for bar in range(16):
        t0 = bar * BAR
        chord = prog[bar % 4]
        for k, m in enumerate(chord):
            add(buf, t0, pad_note(midi(m), 2.75), pan=(-0.35 if k == 0 else 0.35 if k == 2 else 0.0))
        add(buf, t0, bass(midi(roots[bar % 4]), 1.2), pan=0.0)
        add(buf, t0 + 2 * BEAT, bass(midi(roots[bar % 4]), 1.0, amp=0.09), pan=0.0)

        # Arpeggio bell, 8 not delapan.
        pat = [0, 1, 2, 1, 2, 1, 2, 1]
        if bar == 15:  # bar terakhir: melambat, resolusi
            pat = [0, 2, 1, 2]
        for j, idx in enumerate(pat):
            step = BEAT / 2
            when = t0 + j * step
            if bar == 15:
                when = t0 + j * BEAT
            if when >= DUR - 0.05:
                break
            note = chord[idx] + 12
            amp = 0.105 if bar not in (0, 15) else 0.085
            add(buf, when, bell(midi(note), 1.5, amp), pan=(-0.35 if j % 2 else 0.35))

        # Shaker halus di ketukan genap.
        for j in range(8):
            if j % 2 == 1:
                add(buf, t0 + j * BEAT / 2, shaker(), pan=0.4)

    # Motif intro 4 nada (A4-C#5-E5-A5).
    for j, m in enumerate([69, 73, 76, 81]):
        add(buf, 0.10 + j * 0.34, bell(midi(m), 1.8, 0.11), pan=(-0.5 if j % 2 else 0.5))

    # Nada penutup A5.
    add(buf, 38.75, bell(midi(81), 1.6, 0.11), pan=0.0)

    buf = reverb(buf, wet=0.22)

    # Fade in/out halus.
    fi = int(0.35 * SR)
    fo = int(0.8 * SR)
    buf[:, :fi] *= np.linspace(0, 1, fi)
    buf[:, -fo:] *= np.linspace(1, 0, fo)

    # Normalisasi ke -3 dBFS.
    peak = np.abs(buf).max()
    buf = buf / peak * 0.70
    pcm = (buf.T * 32767).astype('<i2')

    with wave.open('assets/jingle.wav', 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())

    rms = np.sqrt((buf ** 2).mean())
    print(f'jingle.wav  dur={N/SR:.2f}s peak={np.abs(buf).max():.3f} rms={rms:.4f} ({20*np.log10(rms):.1f} dBFS)')


if __name__ == '__main__':
    main()
