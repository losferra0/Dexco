# Makes src/renderer/sounds/*.ogg: every UI sound, synthesized from scratch (no samples).
# One family: soft rounded tones in D major with a breath of air and the same room. Needs numpy and ffmpeg.
# python3 build/sounds.py
import os, subprocess
import numpy as np
R = 48000
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'renderer', 'sounds')
rng = np.random.default_rng(5)
D2, D3, F3, A3, D4, E4, FS4, A4, B4 = 73.42, 146.83, 174.61, 220, 293.66, 329.63, 369.99, 440, 493.88
D5, E5, FS5, A5, D6, E6 = 587.33, 659.26, 739.99, 880, 1174.66, 1318.51


def band(x, lo, hi):  # gentle band-pass, 12 dB per octave
    X, f = np.fft.rfft(x, len(x) * 2), np.fft.rfftfreq(len(x) * 2, 1 / R)
    return np.fft.irfft(X * (f / lo) ** 2 / (1 + (f / lo) ** 2) / (1 + (f / hi) ** 2))[:len(x)]


def place(at, l, r):
    return int(at * R / 1000), np.stack([l, r])


# A rounded tone: overtones that die sooner than the note, two slightly detuned voices left and right.
# at, attack in ms; ring: ms to fall by 60 dB; bright: how much of the overtones.
def tone(f, at=0, db=0, ring=500, attack=5, bright=1.0, bend=0.0, pan=0.0):
    t = np.arange(int((ring * 1.1 + attack) * R / 1000)) / R
    env = np.minimum(t / (attack / 1000), 1)
    env = env * env * (3 - 2 * env)
    out = []
    for side in (-1, 1):
        y = np.zeros(len(t))
        for h, a in ((1, 1), (2, .22), (3, .09), (4, .035)):
            for cents in (-2.5, 2.5 + side):
                fr = f * h * 2 ** (cents / 1200)
                ph = 2 * np.pi * fr * (t + bend * .012 * (1 - np.exp(-t / .012)))  # bend: starts higher, settles
                y += .5 * a * (bright if h > 1 else 1) * np.sin(ph) * np.exp(-6.91 * t / (ring / 1000) * h ** .8)
        out.append(y * env * (1 + side * pan) * 10 ** (db / 20))
    return place(at, *out)


# Air: filtered noise that swells and fades, its colour gliding from (lo, hi) to (lo2, hi2).
def air(at, ms, db, a, b=None, peak=.5):
    n = int(ms * R / 1000)
    t = np.arange(n) / n
    env = np.where(t < peak, t / peak, (1 - t) / (1 - peak))
    env = np.sin(env * np.pi / 2) ** 2
    out = []
    for _ in range(2):
        x = rng.standard_normal(n)
        y = band(x, *a)
        y /= y.std()
        if b:
            z = band(x, *b)
            y = y * (1 - t) + z / z.std() * t
        out.append(y * env * .8 * 10 ** (db / 20))
    return place(at, *out)


def room(y, wet, secs):  # a soft hall: dark, wide, a short wait before it answers
    n = int(secs * R)
    t = np.arange(n) / R
    out = []
    for ch in y:
        ir = band(rng.standard_normal(n), 220, 2600) * np.exp(-6.91 * t / secs) * np.minimum(t / .02, 1)
        ir /= np.sqrt((ir ** 2).sum())
        m = len(ch) + n
        out.append(np.fft.irfft(np.fft.rfft(ch, m) * np.fft.rfft(ir, m), m)[:len(ch)] * wet)
    return y + np.stack(out)


def loudness(y):  # loudest A-weighted 125 ms, dB
    n = y.shape[1] + R // 2
    f2 = np.fft.rfftfreq(n, 1 / R) ** 2 + 1e-9
    a = 1.2589 * 12194 ** 2 * f2 ** 2 / ((f2 + 20.6 ** 2) * np.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2))
    p = (np.fft.irfft(np.fft.rfft(y, n) * a, n) ** 2).mean(0)
    w = int(R * .125)
    c = np.cumsum(np.concatenate([np.zeros(w), p]))
    return 10 * np.log10((c[w:] - c[:-w]).max() / w)


def mix(level, wet, secs, *layers):
    n = max(a + x.shape[1] for a, x in layers) + int(secs * R)
    y = np.zeros((2, n))
    for a, x in layers:
        y[:, a:a + x.shape[1]] += x
    y = room(y, wet, secs)
    y *= 10 ** ((level - loudness(y)) / 20)
    end = np.nonzero(np.abs(y).max(0) > np.abs(y).max() / 1000)[0][-1] + 1  # cut at -60 dB
    y = y[:, :end]
    fade = min(end, int(.03 * R))
    y[:, -fade:] *= np.linspace(1, 0, fade)
    assert np.isfinite(y).all() and np.abs(y).max() < .7
    return y


S = {}
# The focus: a tiny soft drop. Five takes a hair apart, always the same note.
for i, (c, d) in enumerate([(0, 0), (-12, -.8), (9, -.4), (-6, .4), (14, -1)], 1):
    f = D5 * 2 ** (c / 1200)
    S[f'move{i}'] = (-47, .12, .25, tone(f, 0, d, 75, 2, .7, .5), air(0, 22, -13, (2200, 5200), peak=.15))
for i, c in enumerate([0, -10, 10], 1):
    S[f'step{i}'] = (-46, .1, .2, tone(A5 * 2 ** (c / 1200), 0, 0, 55, 2, .5, .3), air(0, 16, -14, (3000, 6500), peak=.15))
S['tab'] = (-42, .2, .4, tone(A4, 0, -3, 130, 3, .7), tone(E5, 38, 0, 190, 4, .6), air(0, 110, -17, (900, 2500), (2200, 5200), .4))
# Confirm: full and warm, an open fifth with a little light on top. Back: the same, falling and darker.
S['ok'] = (-36, .3, .7, tone(D4, 0, 0, 420, 4, .9, .3), tone(A4, 12, -3, 420, 5, .7), tone(D5, 45, -4, 480, 6, .6), tone(A5, 60, -17, 380, 8, .3), air(0, 60, -18, (1500, 4500), peak=.12))
S['back'] = (-39, .25, .5, tone(A4, 0, -2, 170, 4, .5), tone(D4, 48, 0, 300, 5, .5), air(0, 80, -21, (1500, 3500), (500, 1400), .15))
# Pages: air that opens, or closes, around the same chord.
S['open'] = (-37, .35, .9, tone(D4, 0, -2, 420, 6, .7), tone(A4, 55, -3, 480, 14, .6), tone(E5, 110, -5, 560, 22, .5), air(0, 330, -14, (400, 1100), (2200, 6000), .55))
S['close'] = (-39, .3, .6, tone(E5, 0, -7, 200, 6, .4), tone(A4, 45, -3, 260, 8, .5), tone(D4, 95, 0, 330, 8, .5), air(0, 240, -16, (1800, 5000), (300, 900), .25))
S['on'] = (-39, .22, .4, tone(A4, 0, -3, 110, 3, .7), tone(D5, 60, 0, 260, 4, .7))
S['off'] = (-41, .2, .35, tone(D5, 0, -4, 100, 3, .4), tone(A4, 60, 0, 210, 4, .3))
S['fav'] = (-36, .35, .9, tone(D4, 0, -4, 340, 4, .7), tone(FS5, 40, -2, 420, 5, .5), tone(A5, 100, -4, 480, 5, .4), tone(E6, 165, -9, 560, 6, .3))
S['install'] = (-36, .35, .9, tone(D4, 0, -1, 380, 5, .8), tone(A4, 80, -1, 400, 5, .7), tone(D5, 160, 0, 480, 5, .6), tone(FS5, 240, -2, 620, 6, .5), air(0, 320, -18, (600, 1500), (2400, 6000), .7))
S['trash'] = (-38, .3, .6, tone(A4, 0, -6, 170, 5, .4), tone(E4, 70, -4, 220, 6, .4), tone(D3, 150, 3, 360, 6, .8, .8), air(0, 280, -13, (1500, 4000), (250, 700), .3))
# A question stays open (no third, no way home); an error is low and muted, never sharp.
S['ask'] = (-37, .35, .8, tone(E4, 0, -1, 340, 6, .7), tone(B4, 0, -4, 340, 8, .5), tone(A4, 130, 0, 460, 8, .6), tone(E5, 130, -5, 460, 10, .4))
S['error'] = (-41, .2, .45, tone(F3, 0, 0, 200, 5, 1.6), tone(D3, 0, -3, 200, 5, 1.6), tone(D3, 150, 0, 320, 6, 1.6), tone(D4 * 1.0595, 0, -11, 130, 5, .5))
S['shot'] = (-37, .25, .5, air(0, 34, -3, (1800, 5000), peak=.1), tone(A4, 0, -5, 90, 2, .6, .4), air(95, 60, -5, (1200, 3800), peak=.12), tone(D5, 95, -1, 330, 3, .6))
S['clip'] = (-36, .35, .8, tone(A4, 0, -2, 260, 4, .8), tone(D5, 75, -1, 360, 4, .7), tone(A5, 150, -4, 560, 5, .4), tone(D4, 150, -4, 480, 6, .6))
S['message'] = (-35, .4, 1.0, tone(FS5, 0, -1, 380, 4, .5), tone(A5, 115, 0, 640, 5, .4), tone(A4, 115, -8, 500, 8, .5))
S['remind'] = (-35, .45, 1.3, tone(A4, 0, 0, 900, 10, .6), tone(A5, 0, -14, 600, 10, .3), tone(E5, 260, -1, 1100, 12, .5), tone(D4, 260, -5, 1000, 14, .6))
# The big moments: the same chord, opened wide.
S['unlock'] = (-33, .5, 1.8, tone(D4, 0, -5, 1300, 10, .8), tone(A4, 0, -7, 1200, 10, .6), tone(D5, 0, -1, 600, 4, .6, 0, -.25), tone(FS5, 95, -1, 650, 4, .6, 0, .25), tone(A5, 190, -1, 750, 4, .5, 0, -.25), tone(D6, 285, -2, 1200, 5, .4, 0, .25), tone(E6, 430, -8, 1400, 8, .3), air(150, 900, -21, (2500, 6000), (4500, 9000), .35))
# 0, 130, 260 ms: the three covers slide in; 700 ms: the name appears.
S['boot'] = (-32, .55, 2.2, tone(D4, 0, -7, 500, 12, .5, 0, .35), tone(A4, 130, -7, 550, 12, .5), tone(E5, 260, -8, 650, 12, .4, 0, -.35), air(0, 950, -14, (250, 700), (1500, 4500), .72), tone(D2, 420, -1, 2400, 280, 1.4), tone(D3, 640, -2, 2300, 70, 1), tone(A3, 660, -4, 2200, 60, .9, 0, -.2), tone(D4, 680, -4, 2100, 45, .8, 0, .2), tone(FS4, 700, -5, 2000, 35, .7, 0, -.3), tone(A4, 715, -6, 1900, 30, .6, 0, .3), tone(E5, 740, -9, 1800, 30, .5), tone(D6, 800, -19, 1600, 60, .2))
# The screen opens at 380 ms.
S['wake'] = (-37, .45, 1.2, tone(D4, 0, -5, 300, 10, .6), air(60, 720, -13, (300, 900), (1800, 5000), .55), tone(A4, 380, -2, 800, 40, .6), tone(D5, 400, -4, 850, 50, .5), tone(D3, 380, -3, 800, 40, .9))
S['launch'] = (-33, .5, 2.0, tone(D4, 0, -2, 380, 4, .9, .3), tone(A4, 12, -5, 380, 5, .7), air(60, 720, -10, (250, 700), (1800, 5500), .62), tone(D2, 380, 1, 2000, 130, 1.4), tone(D3, 480, 0, 1900, 40, 1), tone(A3, 490, -3, 1800, 40, .9, 0, .25), tone(E4, 500, -5, 1700, 40, .7, 0, -.25), tone(D5, 520, -8, 1500, 45, .4))

if __name__ == '__main__':
    for name, spec in S.items():
        y = mix(*spec)
        p = os.path.join(OUT, name + '.ogg')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(R), '-ac', '2', '-i', '-', '-c:a', 'libvorbis', '-q:a', '5', '-map_metadata', '-1', p], input=y.T.astype(np.float32).tobytes(), check=True)
        print(f'{name:9s}{y.shape[1] / R * 1000:6.0f} ms  peak {np.abs(y).max():.2f}  loud {loudness(y):.1f}  {os.path.getsize(p)} B')
