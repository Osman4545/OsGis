import engine

pt = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"ad": "Ankara"},
      "geometry": {"type": "Point", "coordinates": [32.85, 39.93]}}]}
buf = engine.buffer(pt, 1000)
area = engine.metric(buf).area.iloc[0]
assert 3.0e6 < area < 3.2e6, area
for tool in (engine.centroid, engine.convex_hull, engine.dissolve):
    assert len(tool(buf)["features"]) == 1
for how in ("clip", "intersection", "union", "difference"):
    other = engine.buffer(pt, 500)
    assert engine.overlay(buf, other, how)["features"], how
assert len(engine.explode(buf)["features"]) == 1
import tempfile, os, numpy as np, rasterio
path = os.path.join(tempfile.mkdtemp(), "t.tif")
with rasterio.open(path, "w", driver="GTiff", width=20, height=20, count=2, dtype="float32",
                   crs="EPSG:32636", transform=rasterio.transform.from_origin(500000, 4400000, 30, 30)) as dst:
    dst.write(np.random.default_rng(1).random((2, 20, 20)).astype("float32") + 1)
assert engine.band_math(path, "(b2-b1)/(b2+b1)")["png"]
for kind in ("slope", "aspect", "hillshade"):
    assert engine.terrain(path, kind)["png"]
assert engine.kmeans(path, 3)["png"]
calc = engine.calc(pt, "yeni", "ad + '!'")
assert calc["features"][0]["properties"]["yeni"] == "Ankara!"
assert engine.calc(buf, "m2", "alan / 1")["features"][0]["properties"]["m2"] > 3.0e6
print("Motor testleri geçti")
