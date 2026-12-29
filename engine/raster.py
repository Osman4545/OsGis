import ast
import base64
import os

import numpy as np
import rasterio
from rasterio.io import MemoryFile
from rasterio.vrt import WarpedVRT
from scipy.cluster.vq import kmeans2

MAX_PIXELS = 60_000_000
ALLOWED = (ast.Expression, ast.BinOp, ast.UnaryOp, ast.Name, ast.Load, ast.Constant,
           ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow, ast.USub)


def _read(path):
    with rasterio.open(path) as src:
        if src.crs is None:
            raise ValueError("Rasterda koordinat sistemi tanımsız.")
        if src.width * src.height * src.count > MAX_PIXELS:
            raise ValueError("Raster bu sürüm için çok büyük.")
        return src.read(masked=True).astype("float32").filled(np.nan), src.profile


def _write(path, suffix, data, profile):
    target = f"{os.path.splitext(path)[0]}_{suffix}.tif"
    profile.update(driver="GTiff", count=1, dtype="float32", nodata=np.nan, compress="deflate")
    for key in ("photometric", "blockxsize", "blockysize", "tiled", "interleave"):
        profile.pop(key, None)
    with rasterio.open(target, "w", **profile) as dst:
        dst.write(data.astype("float32"), 1)
    return raster_load(target)


def raster_load(path):
    """Haritada gösterim için EPSG:3857 PNG önizleme üretir."""
    with rasterio.open(path) as src, WarpedVRT(src, crs="EPSG:3857", add_alpha=True) as vrt:
        scale = min(1, 1500 / max(vrt.width, vrt.height))
        h, w = max(1, int(vrt.height * scale)), max(1, int(vrt.width * scale))
        bands = [1, 2, 3] if src.count >= 3 else [1, 1, 1]
        data = vrt.read(bands, out_shape=(3, h, w), masked=True).astype("float32").filled(np.nan)
        alpha = vrt.read(vrt.count, out_shape=(h, w))
        extent = list(vrt.bounds)
    valid = (alpha > 0) & np.isfinite(data).all(axis=0)
    if not valid.any():
        raise ValueError("Rasterda geçerli piksel yok.")
    low, high = np.percentile(data[:, valid], (2, 98))
    rgb = np.nan_to_num(np.clip((data - low) / ((high - low) or 1) * 255, 0, 255))
    image = np.concatenate([rgb, valid[None] * 255]).astype("uint8")
    with MemoryFile() as mem:
        with mem.open(driver="PNG", width=w, height=h, count=4, dtype="uint8") as png:
            png.write(image)
        encoded = base64.b64encode(mem.read()).decode()
    values = data[0][valid]
    return {"path": path, "png": encoded, "extent": extent,
            "stats": f"min {values.min():.3f}, maks {values.max():.3f}, ort {values.mean():.3f} (önizleme, 1. bant)"}


def band_math(path, expression):
    data, profile = _read(path)
    tree = ast.parse(expression.lower(), mode="eval")
    names = {f"b{i + 1}": band for i, band in enumerate(data)}
    for node in ast.walk(tree):
        if not isinstance(node, ALLOWED) or (isinstance(node, ast.Name) and node.id not in names):
            raise ValueError("Geçersiz ifade veya olmayan bant.")
        if isinstance(node, ast.Constant) and not isinstance(node.value, (int, float)):
            raise ValueError("Yalnızca sayı kullanılabilir.")
        if isinstance(node, ast.Constant):
            node.value = float(node.value)
    with np.errstate(all="ignore"):
        result = eval(compile(tree, "band", "eval"), {"__builtins__": {}}, names)
    result = np.where(np.isfinite(result), result, np.nan)
    return _write(path, "hesap", np.broadcast_to(result, data[0].shape), profile)


def terrain(path, kind):
    data, profile = _read(path)
    if profile["crs"].is_geographic:
        raise ValueError("DEM metre birimli (ör. UTM) olmalı.")
    t = profile["transform"]
    dy, dx = np.gradient(data[0], t.e, t.a)
    slope = np.arctan(np.hypot(dx, dy))
    aspect = np.arctan2(-dx, -dy)
    if kind == "slope":
        result = np.degrees(slope)
    elif kind == "aspect":
        result = np.where(slope == 0, np.nan, np.degrees(aspect) % 360)
    else:
        az, alt = np.radians(315), np.radians(45)
        result = 255 * np.clip(np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect), 0, 1)
    return _write(path, kind, result, profile)


def kmeans(path, classes):
    data, profile = _read(path)
    valid = np.isfinite(data).all(axis=0)
    pixels = data[:, valid].T
    classes = int(classes)
    if not 2 <= classes <= 20 or len(pixels) < classes:
        raise ValueError("Sınıf sayısı 2-20 arasında olmalı.")
    rng = np.random.default_rng(0)
    sample = pixels[rng.choice(len(pixels), min(len(pixels), 50000), replace=False)]
    centers, _ = kmeans2(sample, classes, minit="++", seed=0)
    labels = np.empty(len(pixels))
    for i in range(0, len(pixels), 100000):
        block = pixels[i:i + 100000]
        labels[i:i + 100000] = np.argmin([((block - c) ** 2).sum(axis=1) for c in centers], axis=0) + 1
    result = np.full(valid.shape, np.nan)
    result[valid] = labels
    return _write(path, "kmeans", result, profile)
