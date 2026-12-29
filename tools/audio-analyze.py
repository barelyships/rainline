#!/usr/bin/env python3
"""Measures a sound file, for judging a mix by numbers and pictures instead of by ear.

    tools/audio-analyze.py rain.wav [more.wav ...] [--from S] [--to S] [--png DIR] [--zoom S] [--ms 100]

--png DIR   writes a picture per file: level over time and a log-frequency spectrogram
--zoom S    writes a second picture, `--ms` milliseconds long, starting at second S: single raindrops are visible there

Needs numpy and nothing else. How to read the numbers:
  loudness    LUFS after ITU-R BS.1770 (K-weighting and gating). Streaming services play music at about -14.
  slope       tilt of the power density. White noise is 0, pink is -3, brown is -6 dB per octave.
  drops       sounds per second that stand out of the rest by 9 dB or more in some octave.
  kurtosis    3.0 is Gaussian noise. Rain is made of separate impacts, so every band of a real recording is above 3
              (McDermott, Oxenham & Simoncelli 2009); how far above says how close the drops are.
  repeats     autocorrelation at long lags. A loop playing twice shows up at its length with its share of the energy.
"""
import argparse
import os
import struct
import sys
import zlib

import numpy as np

OCTAVES = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]


# ---- files ------------------------------------------------------------------------------------------------------------

def read_wav(path):
    """Returns (rate, samples) with samples as float64 [frames, 2]. Understands 16, 24 and 32 bit integers and 32 bit floats."""
    data = open(path, 'rb').read()
    if data[:4] != b'RIFF' or data[8:12] != b'WAVE':
        raise ValueError(f'{path} is not a WAV file')
    pos, fmt, raw = 12, None, None
    while pos + 8 <= len(data):
        tag, size = data[pos:pos + 4], struct.unpack('<I', data[pos + 4:pos + 8])[0]
        if tag == b'fmt ':
            fmt = struct.unpack('<HHIIHH', data[pos + 8:pos + 24])
        if tag == b'data':
            raw = data[pos + 8:pos + 8 + size]
        pos += 8 + size + (size & 1)
    code, channels, rate, _, _, bits = fmt
    if bits == 24:
        b = np.frombuffer(raw[:len(raw) // 3 * 3], np.uint8).reshape(-1, 3).astype(np.int32)
        x = ((b[:, 0] << 8 | b[:, 1] << 16 | b[:, 2] << 24) >> 8) / 2 ** 23
    elif bits == 32 and code == 3:
        x = np.frombuffer(raw, '<f4').astype(np.float64)
    else:
        x = np.frombuffer(raw, {16: '<i2', 32: '<i4'}[bits]) / 2.0 ** (bits - 1)
    x = x[:len(x) // channels * channels].reshape(-1, channels)
    return rate, (np.repeat(x, 2, axis=1) if channels == 1 else x[:, :2])


def write_png(path, rgb):
    height, width, _ = rgb.shape
    rows = np.concatenate([np.zeros((height, 1), np.uint8), rgb.reshape(height, width * 3)], axis=1).tobytes()
    chunk = lambda tag, body: struct.pack('>I', len(body)) + tag + body + struct.pack('>I', zlib.crc32(tag + body))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(rows, 6)) + chunk(b'IEND', b''))


# ---- measuring --------------------------------------------------------------------------------------------------------

def db(power):
    return 10 * np.log10(np.maximum(power, 1e-20))


class Spectrum:
    """The whole file in the frequency domain, where band filters are just masks."""

    def __init__(self, x, rate):
        self.n, self.rate = len(x), rate
        self.f = np.fft.rfftfreq(self.n, 1 / rate)
        self.X = np.fft.rfft(x, axis=0)

    def back(self, gain):
        return np.fft.irfft(self.X * gain[:, None], self.n, axis=0)

    def band(self, lo, hi):
        """Band-passed signal. The edges are a sixth of an octave wide so that the filter itself does not ring."""
        octave = np.log2(np.maximum(self.f, 1e-3))
        edge = lambda centre: np.clip((octave - np.log2(centre)) * 6 + 0.5, 0, 1)
        return self.back(np.sin(np.pi / 2 * edge(lo)) * np.cos(np.pi / 2 * edge(hi)))


def k_weighting(f, rate):
    """Magnitude response of the two filters of BS.1770: a shelf for the head, a high-pass for the ear."""
    z = np.exp(-2j * np.pi * f / rate)
    def biquad(b, a):
        return np.abs((b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z))
    k, q, high = np.tan(np.pi * 1681.974450955533 / rate), 0.7071752369554196, 10 ** (3.999843853973347 / 20)
    mid = high ** 0.4996667741545416
    shelf = biquad([high + mid * k / q + k * k, 2 * (k * k - high), high - mid * k / q + k * k], [1 + k / q + k * k, 2 * (k * k - 1), 1 - k / q + k * k])
    k, q = np.tan(np.pi * 38.13547087602444 / rate), 0.5003270373238773
    norm = 1 + k / q + k * k
    return shelf * biquad([1, -2, 1], [1, 2 * (k * k - 1) / norm, (1 - k / q + k * k) / norm])


def window_power(x, rate, seconds, hop):
    """Mean power (both channels added) in sliding windows."""
    total = np.concatenate([[0], np.cumsum((x ** 2).sum(axis=1))])
    size, step = max(1, int(seconds * rate)), max(1, int(hop * rate))
    starts = np.arange(0, max(1, len(x) - size + 1), step)
    ends = np.minimum(starts + size, len(x))
    return (total[ends] - total[starts]) / (ends - starts)


def loudness(weighted, rate):
    """Integrated loudness with the two gates of BS.1770, and the range of the 3 s short-term loudness."""
    blocks = window_power(weighted, rate, 0.4, 0.1)
    lufs = lambda power: -0.691 + db(power)
    loud = blocks[lufs(blocks) > -70]
    if not len(loud):
        return -np.inf, (-np.inf, -np.inf)
    loud = loud[lufs(loud) > lufs(loud.mean()) - 10]
    short = lufs(window_power(weighted, rate, 3.0, 0.5))
    return lufs(loud.mean()), (short.min(), short.max())


def slope(f, psd, lo, hi):
    """dB per octave of the power density, fitted over sixth-octave steps so that high bands do not outvote low ones."""
    centres = 2 ** np.arange(np.log2(lo), np.log2(hi), 1 / 6)
    level = [db(psd[(f >= c / 2 ** (1 / 12)) & (f < c * 2 ** (1 / 12))].mean()) for c in centres]
    return np.polyfit(np.log2(centres), level, 1)[0]


def kurtosis(x):
    power = (x ** 2).mean()
    return (x ** 4).mean() / power ** 2 if power > 1e-18 else 0.0


def repeats(x, rate, shortest=1.0, count=3):
    """The strongest long-lag peaks of the autocorrelation, as (seconds, share of the energy), and the noise floor."""
    n, size = len(x), 2 ** int(np.ceil(np.log2(2 * len(x))))
    X = np.fft.rfft(x - x.mean(), size)
    power = np.abs(X) ** 2
    # flatten the spectrum first: a coloured sound correlates with itself for a while and would hide a repeat
    smooth = np.convolve(power, np.ones(2001) / 2001, 'same')
    corr = np.fft.irfft(power / np.maximum(smooth, smooth.max() * 1e-9), size)[:n]
    corr = corr / corr[0] * n / np.maximum(n - np.arange(n), 1)
    lo, hi = int(shortest * rate), int(n * 0.8)
    if hi <= lo + 10:
        return [], 0.0
    part, found = np.abs(corr[lo:hi]), []
    floor = np.sqrt((part ** 2).mean())
    for _ in range(count):
        i = int(part.argmax())
        found.append(((i + lo) / rate, part[i]))
        part[max(0, i - rate // 20):i + rate // 20] = 0
    return found, floor


def clicks(x, rate):
    """Times of digital clicks.

    A jump in the waveform puts a sixth of its height into the last few kHz below the Nyquist frequency, where natural and designed
    sounds have next to nothing. So a click is a peak up there that is large for its neighbourhood and for the sound it sits in.
    """
    fade = np.minimum(1, np.minimum(np.arange(len(x)), np.arange(len(x))[::-1]) / (rate / 50))  # the file's own ends are not clicks
    x = x * fade[:, None]
    top = (Spectrum(x, rate).band(rate * 0.42, rate) ** 2).max(axis=1)
    top = np.sqrt(np.convolve(top, np.ones(6), 'same'))  # a few samples together, so it does not matter where a click falls between them
    size = rate // 50
    blocks = lambda v: np.pad(v, (0, -len(v) % size)).reshape(-1, size).max(axis=1)
    peaks, loud = blocks(top), blocks(np.abs(x).max(axis=1))
    found = np.flatnonzero(peaks > np.maximum(np.maximum(np.median(peaks) * 7, 0.05 * loud), 2e-5))
    return [i * size / rate for i in found if i - 1 not in found]


def drops(spec, seconds=0.005, above=9.0):
    """Sounds that stand out, per second: 5 ms in which an octave band is 9 dB louder than its median over the surrounding second.

    Gaussian noise scores 0; a listener would hear these as separate drops on top of the rest.
    """
    hits = None
    for centre in (1000, 2000, 4000, 8000):
        if centre * 1.5 > spec.rate / 2:
            continue
        env = db(window_power(spec.band(centre / 2 ** 0.5, centre * 2 ** 0.5), spec.rate, seconds, seconds / 2) + 1e-12)
        block = max(8, int(1 / (seconds / 2)))
        padded = np.pad(env, (0, -len(env) % block), mode='edge').reshape(-1, block)
        usual = np.repeat(np.median(padded, axis=1), block)[:len(env)]
        hit = env > usual + above
        hits = hit if hits is None else hits | hit
    starts = np.flatnonzero(hits[1:] & ~hits[:-1])
    apart = np.diff(starts, prepend=-100) > 4  # the echo of a drop is not another drop
    return np.count_nonzero(apart) / (spec.n / spec.rate)


def report(name, x, rate):
    spec = Spectrum(x, rate)
    weighted = spec.back(k_weighting(spec.f, rate))
    lufs, (low, high) = loudness(weighted, rate)
    power, peak = (x ** 2).mean(), np.abs(x).max()
    psd = (np.abs(spec.X) ** 2).mean(axis=1)
    inside = (spec.f > 20) & (spec.f < min(20000, rate / 2))
    fluct = lambda seconds: db(window_power(x, rate, seconds, seconds)).std()
    left, right = x[:, 0], x[:, 1]
    both = np.sqrt((left ** 2).mean() * (right ** 2).mean())

    print(f'\n{name}  {len(x) / rate:.1f} s at {rate} Hz')
    print(f'  loudness    {lufs:6.1f} LUFS   short-term {low:.1f} .. {high:.1f}   rms {db(power):.1f} dBFS   peak {db(peak ** 2):.1f} dBFS   crest {db(peak ** 2 / max(power, 1e-20)):.1f} dB')
    print(f'  slope       {slope(spec.f, psd, 250, 8000):6.1f} dB/oct 250-8k   {slope(spec.f, psd, 100, 1000):.1f} below 1k   {slope(spec.f, psd, 1000, 8000):.1f} above 1k')
    print(f'  level moves {fluct(0.1):6.2f} dB (0.1 s)   {fluct(1):.2f} dB (1 s)   single drops {drops(spec):.1f}/s')

    rows = []
    for centre in OCTAVES:
        if centre * 1.42 > rate / 2 * 1.05:
            continue
        band = spec.band(centre / 2 ** 0.5, centre * 2 ** 0.5)
        l, r = band[:, 0], band[:, 1]
        corr = (l * r).mean() / max(np.sqrt((l ** 2).mean() * (r ** 2).mean()), 1e-20)
        rows.append((centre, db((band ** 2).mean() / max(psd[inside].sum() * 2 / len(x) ** 2, 1e-20)), (kurtosis(l) + kurtosis(r)) / 2, corr))
    label = lambda c: f'{c / 1000:g}k' if c >= 1000 else f'{c:g}'
    print('  octave      ' + ''.join(f'{label(c):>7}' for c, *_ in rows))
    print('  share dB    ' + ''.join(f'{share:7.1f}' for _, share, *_ in rows))
    print('  kurtosis    ' + ''.join(f'{k:7.1f}' for *_, k, _ in rows))
    print('  L/R corr    ' + ''.join(f'{c:7.2f}' for *_, c in rows) + f'   all {(left * right).mean() / max(both, 1e-20):.2f}')

    found, floor = repeats(x.mean(axis=1), rate)
    if found:
        print('  repeats     ' + '   '.join(f'{share:.3f} at {lag:.2f} s' for lag, share in found) + f'   (noise floor {floor:.4f})')
    clicked = clicks(x, rate)
    print(f'  clicks      {len(clicked)}' + (' at ' + ', '.join(f'{t:.2f}' for t in clicked[:12]) + ' s' if clicked else '') + f'   DC {x.mean():+.5f}')


# ---- pictures ---------------------------------------------------------------------------------------------------------

INK, PAPER, FAINT = np.array([206, 218, 226]), np.array([12, 17, 22]), np.array([44, 54, 64])
HEAT = np.array([[12, 17, 22], [28, 38, 84], [92, 40, 122], [184, 62, 98], [244, 132, 66], [253, 236, 172]], float)
FONT = {  # 3 x 5 pixels, one number per row
    '0': (7, 5, 5, 5, 7), '1': (2, 6, 2, 2, 7), '2': (7, 1, 7, 4, 7), '3': (7, 1, 7, 1, 7), '4': (5, 5, 7, 1, 1), '5': (7, 4, 7, 1, 7),
    '6': (7, 4, 7, 5, 7), '7': (7, 1, 1, 2, 2), '8': (7, 5, 7, 5, 7), '9': (7, 5, 7, 1, 7), '.': (0, 0, 0, 0, 2), '-': (0, 0, 7, 0, 0),
    'k': (4, 5, 6, 6, 5), 's': (0, 3, 2, 1, 3), 'L': (4, 4, 4, 4, 7), 'R': (6, 5, 6, 5, 5),
}


def text(img, x, y, string, scale=2):
    for ch in string:
        for row, bits in enumerate(FONT[ch]):
            for col in range(3):
                if bits >> (2 - col) & 1:
                    img[y + row * scale:y + (row + 1) * scale, x + col * scale:x + (col + 1) * scale] = INK
        x += 4 * scale


def heat(v):
    """0..1 to colour."""
    at = np.clip(v, 0, 1) * (len(HEAT) - 1)
    i = np.minimum(at.astype(int), len(HEAT) - 2)
    return (HEAT[i] + (HEAT[i + 1] - HEAT[i]) * (at - i)[..., None]).astype(np.uint8)


def spectrogram(x, rate, width, height, size, lo=30, hi=20000):
    """Power in dB on a log-frequency grid, top row = highest frequency. Short windows for the highs, longer ones for the lows."""
    freqs = lo * (hi / lo) ** (np.arange(height)[::-1] / (height - 1))
    out = np.zeros((height, width))
    for part, (low, high) in ((size, (700, 1e9)), (size * 4, (0, 700))):
        win = np.hanning(part)
        padded = np.concatenate([np.zeros(part // 2), x, np.zeros(part)])
        starts = np.linspace(0, len(x) - 1, width).astype(int)
        frames = np.stack([padded[s:s + part] for s in starts]) * win
        power = np.abs(np.fft.rfft(frames, axis=1)) ** 2 / (win ** 2).sum()
        rows = np.flatnonzero((freqs >= low) & (freqs < high))
        bins = freqs[rows] / rate * part
        i = np.minimum(bins.astype(int), power.shape[1] - 2)
        out[rows] = db(power[:, i] + (power[:, i + 1] - power[:, i]) * (bins - i)).T
    return out


def picture(path, x, rate, start, zoom=False):
    """Waveform on top (left over right when zoomed in), spectrogram below."""
    width, height, wave, left, foot = 1200, 420, 120, 46, 24
    rows = 2 if zoom else 1
    img = np.empty((wave * rows + height + foot, left + width, 3), np.uint8)
    img[:] = PAPER
    edges = np.linspace(0, len(x), width + 1).astype(int)
    for row in range(rows):
        y = x[:, row] if zoom else x.mean(axis=1)
        top, middle = max(np.abs(x).max(), 1e-6), row * wave + wave // 2
        img[middle, left:] = FAINT
        for i in range(width):
            part = y[edges[i]:max(edges[i] + 2, edges[i + 1] + 1)]
            if len(part):
                a, b = (middle - np.array([part.max(), part.min()]) / top * (wave // 2 - 6)).astype(int)
                img[a:b + 1, left + i] = INK
        if zoom:
            text(img, 6, middle - 5, 'LR'[row])
    level = spectrogram(x.mean(axis=1), rate, width, height, 256 if zoom else 4096)
    ceiling = np.percentile(level, 99.7)
    img[wave * rows:wave * rows + height, left:] = heat((level - ceiling + 72) / 72)
    for f in (50, 100, 200, 500, 1000, 2000, 5000, 10000):
        y = wave * rows + int((height - 1) * (1 - np.log(f / 30) / np.log(20000 / 30)))
        img[y, left - 5:left] = INK
        text(img, 2, y - 5, f'{f // 1000}k' if f >= 1000 else str(f))
    seconds = len(x) / rate
    step = next(s for s in (0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 60) if seconds / s <= 12)
    for i in range(int(seconds / step) + 1):
        px = left + int(i * step / seconds * (width - 1))
        img[-foot:-foot + 5, px] = INK
        text(img, min(px + 3, left + width - 60), img.shape[0] - foot + 8, f'{start + i * step:.{2 if step < 0.1 else 1 if step < 1 else 0}f}s')
    write_png(path, img)
    print(f'  picture     {path}')


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('files', nargs='+')
    p.add_argument('--from', dest='start', type=float, default=0.0)
    p.add_argument('--to', dest='end', type=float, default=None)
    p.add_argument('--png', metavar='DIR')
    p.add_argument('--zoom', type=float, metavar='S')
    p.add_argument('--ms', type=float, default=100)
    a = p.parse_args()
    for path in a.files:
        rate, x = read_wav(path)
        end = a.end or len(x) / rate
        part = x[int(a.start * rate):int(end * rate)]
        if len(part) < rate // 10:
            sys.exit(f'{path}: nothing between {a.start} and {end} s')
        name = os.path.splitext(os.path.basename(path))[0]
        report(name, part, rate)
        if a.png:
            os.makedirs(a.png, exist_ok=True)
            picture(os.path.join(a.png, name + '.png'), part, rate, a.start)
            if a.zoom is not None:
                piece = x[int(a.zoom * rate):int((a.zoom + a.ms / 1000) * rate)]
                picture(os.path.join(a.png, name + '-zoom.png'), piece, rate, a.zoom, zoom=True)


if __name__ == '__main__':
    main()
