# Bakes public/globe.webp (grey shaded relief) from the open Terrarium tiles. Run once.
import io, os, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

Z, W, H = 4, 4096, 2048
n = 2 ** Z
merc = np.zeros((n * 256, n * 256), np.float32)
def load(k):
    x, y = k % n, k // n
    d = urllib.request.urlopen(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png", timeout=30).read()
    a = np.asarray(Image.open(io.BytesIO(d)).convert("RGB")).astype(np.float32)
    merc[y * 256:(y + 1) * 256, x * 256:(x + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
with ThreadPoolExecutor(24) as pool:
    list(pool.map(load, range(n * n)))
lat = np.radians(90 - (np.arange(H) + 0.5) / H * 180)
lat = np.clip(lat, -1.4844, 1.4844)
my = (0.5 - np.arcsinh(np.tan(lat)) / (2 * np.pi)) * n * 256
mx = (np.arange(W) + 0.5) / W * n * 256
e = merc[np.clip(my.astype(int), 0, n * 256 - 1)][:, np.clip(mx.astype(int), 0, n * 256 - 1)]
land = np.maximum(e, 0)
gy, gx = np.gradient(land)
shade = np.clip((gx + gy) / 420.0, -1, 1)
snow = np.clip(e / 5000, 0, 1)
out = np.where((e > 0)[..., None], np.stack([np.clip(214 + 14 * snow - 46 * shade, 120, 250)] * 3, -1) * np.array([1, 1, 0.985]),
               np.stack([168 + 14 * np.exp(e / 300)] * 3, -1) * np.array([0.98, 1.02, 1.05]))
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(os.path.join(os.path.dirname(__file__), "..", "public", "globe.webp"), quality=82, method=6)
