"""The score and every sound effect, synthesised here, so nothing needs a licence. 120 bpm, one bar is 2 s."""
import numpy as np, wave
SR, N = 48000, 48000 * 60
rng = np.random.default_rng(7)
dry, wet = np.zeros((N, 2)), np.zeros((N, 2))
duck = np.ones(N)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
def add(at, x, gain=1, pan=0, send=0.0):
    i = int(at * SR)
    if i >= N: return
    x = x[: N - i] * gain
    st = np.stack([x * np.cos((pan + 1) * np.pi / 4), x * np.sin((pan + 1) * np.pi / 4)], 1) * 1.414
    dry[i:i + len(x)] += st; wet[i:i + len(x)] += st * send
T = lambda d: np.arange(int(d * SR)) / SR
def low(x, f):  # gentle low-pass in the frequency domain
    F = np.fft.rfftfreq(len(x), 1 / SR); return np.fft.irfft(np.fft.rfft(x) / np.sqrt(1 + (F / f) ** 4), len(x))
def high(x, f):
    F = np.fft.rfftfreq(len(x), 1 / SR); return np.fft.irfft(np.fft.rfft(x) * (F / f) ** 2 / np.sqrt(1 + (F / f) ** 4), len(x))
def saw(f, t, n=14): return sum(np.sin(2 * np.pi * f * k * t) / k for k in range(1, n) if f * k < 14000) * 0.55
def pad(notes, d, bright):
    t = T(d + 0.8); env = np.minimum(1, t / 0.5) * np.minimum(1, np.maximum(0, (d + 0.8 - t) / 0.8)); x = np.zeros_like(t)
    for n in notes:
        for c in (-0.06, 0.05): x += saw(hz(n + c), t + rng.random())
    return low(x, bright) * env / len(notes)
def pluck(n, d=0.5): t = T(d); f = hz(n); return (np.sin(2 * np.pi * f * t + 2.2 * np.exp(-t * 18) * np.sin(4 * np.pi * f * t)) * np.exp(-t * 8)) * np.minimum(1, t / 0.002)
def bass(n, d): t = T(d); f = hz(n); return np.tanh(1.6 * (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t))) * np.minimum(1, t / 0.006) * np.minimum(1, (d - t) / 0.04)
def kick(): t = T(0.42); return np.tanh(2 * np.sin(2 * np.pi * (46 * t + 13 * (1 - np.exp(-t * 26)) / 2.6)) * np.exp(-t * 8))
def clap(): t = T(0.28); return high(rng.standard_normal(len(t)), 1300) * (np.exp(-t * 24) + 0.6 * np.exp(-np.abs(t - 0.012) * 400))
def hat(d=0.05): t = T(d * 3); return high(rng.standard_normal(len(t)), 7500) * np.exp(-t / d * 2)
def whoosh(d=0.8):
    t = T(d); n = rng.standard_normal(len(t)); k = t / d; return (low(n, 900) * (1 - k) + high(low(n, 5000), 900) * k) * np.sin(np.pi * k) ** 2
def boom(): t = T(2.2); return np.sin(2 * np.pi * (38 * t + 5 * (1 - np.exp(-t * 9)))) * np.exp(-t * 2.2)
def tick(): t = T(0.05); return np.sin(2 * np.pi * 2100 * t) * np.exp(-t * 130) + 0.5 * high(rng.standard_normal(len(t)), 3000) * np.exp(-t * 260)
def chime(n): t = T(1.1); return sum(np.sin(2 * np.pi * hz(n) * r * t) * a for r, a in ((1, 1), (2, .35), (3.01, .12))) * np.exp(-t * 4.5)

# D major, hopeful: Bm7 Gmaj7 D A
chords = [([59, 62, 66, 69], 35), ([55, 59, 62, 66], 31), ([57, 62, 66, 69], 38), ([57, 61, 64, 69], 33)]
quiet = lambda b: b < 5 or b in (17, 18, 19) # bars without the full beat
for b in range(30):
    t0, (ch, root) = b * 2.0, chords[b % 4]
    if b in (25, 26): continue                         # three bare hits instead
    if b >= 28: ch, root = chords[2]                    # come home to D
    if b == 29: continue
    add(t0, pad(ch, 4.0 if b == 28 else 2.0, 700 + 90 * min(b, 5) if b < 5 else 1900), 0.17 if b < 5 else 0.14, 0, 0.5)
    arp = [ch[0], ch[2], ch[1], ch[3], ch[2] + 12, ch[3], ch[1] + 12, ch[2]]
    for i in range(8):
        if b >= 2: add(t0 + i * 0.25, pluck(arp[i] + 12), (0.07 if b < 5 else 0.12), 0.5 * (-1) ** i, 0.55)
    if b >= 5:
        for i, (s, d) in enumerate([(0, .4), (.75, .22), (1.0, .4), (1.5, .22), (1.75, .2)] if not quiet(b) else [(0, 1.9)]): add(t0 + s, bass(root + (12 if i in (3,) else 0), d), 0.27)
    if b >= 5 and not quiet(b) and b < 28:
        for i in range(4):
            at = t0 + i * 0.5; add(at, kick(), 0.62); j = int(at * SR); m = min(N - j, int(0.3 * SR)); duck[j:j + m] = np.minimum(duck[j:j + m], 0.45 + 0.55 * np.arange(m) / (0.3 * SR))
        for i in (1, 3): add(t0 + i * 0.5, clap(), 0.13, 0, 0.35)
        for i in range(8): add(t0 + i * 0.25, hat(0.09 if i % 2 else 0.035), 0.075 if i % 2 else 0.045, 0.3)
t = T(2.6); add(7.4, high(rng.standard_normal(len(t)), 1500) * (t / 2.6) ** 3, 0.17, 0, 0.3)            # riser into the logo
t = T(1.6); add(49.4, high(rng.standard_normal(len(t)), 1500) * (t / 1.6) ** 3, 0.13, 0, 0.3)
for at in (10, 26, 55): add(at, boom(), 0.5, 0, 0.2)
for at in (51, 52, 53): add(at, boom(), 0.6, 0, 0.25); add(at, kick(), 0.7); add(at, clap(), 0.22, 0, 0.6); [add(at, pluck(n, 1.2), 0.16, 0, 0.8) for n in (50, 57, 62, 66 if at != 52 else 64)]
for at in (3.8, 9.6, 12.7, 17.3, 21.7, 25.9, 33.1, 39.2, 42.8, 47.0, 54.4): add(at, whoosh(), 0.13, 0, 0.3)
for at in (15.5, 19.2, 20.7, 24.6, 27.9, 28.05, 35.6, 37.95): add(at, tick(), 0.32, 0.1, 0.15)
for at, n in ((16.0, 81), (19.35, 86), (24.75, 86), (44.4, 81), (46.0, 86), (40.1, 78), (40.6, 83)): add(at, chime(n), 0.09, 0.2, 0.6)
for i, n in enumerate((50, 57, 62, 66, 69, 74)): add(56 + i * 0.03, pluck(n, 2.6) , 0.12, (i - 2.5) / 5, 0.9)

ir_t = T(2.4); L = N + len(ir_t); room = np.zeros_like(wet)
for c in range(2):
    ir = low(rng.standard_normal(len(ir_t)), 5200) * np.exp(-ir_t * 2.6); ir[: int(.012 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum())
    room[:, c] = np.fft.irfft(np.fft.rfft(wet[:, c], L) * np.fft.rfft(ir, L), L)[:N]
mix = dry * (0.35 + 0.65 * duck[:, None]) + high(room.sum(1), 160)[:, None] * 0 + room * 0.55 * duck[:, None]
mix *= np.minimum(1, (60 - np.arange(N) / SR) / 1.6)[:, None]
mix = np.tanh(mix / np.abs(mix).max() * 1.7); mix *= 0.89 / np.abs(mix).max()
with wave.open('raw-score.wav', 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype('<i2').tobytes())
