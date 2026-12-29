"""OsGis CBS motoru: stdin/stdout üzerinden satır başına bir JSON."""
import ast
import json
import operator as op
import sys

import geopandas as gpd
from raster import band_math, kmeans, raster_load, terrain


def out(gdf):
    return json.loads(gdf.to_crs(4326).to_json(default=str))


def read(geojson):
    if not geojson["features"]:
        raise ValueError("Katmanda obje yok.")
    return gpd.GeoDataFrame.from_features(geojson["features"], crs=4326)


def metric(geojson):
    gdf = read(geojson)
    return gdf.to_crs(gdf.estimate_utm_crs())


def load(path):
    gdf = gpd.read_file(path)
    if gdf.crs is None:
        raise ValueError("Koordinat sistemi tanımsız (.prj dosyasını kontrol edin).")
    return out(gdf)


def buffer(geojson, distance):
    gdf = metric(geojson)
    gdf["geometry"] = gdf.buffer(distance)
    return out(gdf[~gdf.is_empty])


def centroid(geojson, **_):
    gdf = metric(geojson)
    gdf["geometry"] = gdf.centroid
    return out(gdf)


def convex_hull(geojson, **_):
    gdf = read(geojson)
    hull = gdf.geometry.union_all().convex_hull
    return out(gpd.GeoDataFrame(geometry=[hull], crs=gdf.crs))


def dissolve(geojson, **_):
    gdf = read(geojson)
    gdf["geometry"] = gdf.make_valid()
    return out(gdf.dissolve())


def explode(geojson, **_):
    return out(read(geojson).explode(index_parts=False))


def overlay(geojson, other, how):
    a = metric(geojson)
    b = read(other).to_crs(a.crs)
    a["geometry"], b["geometry"] = a.make_valid(), b.make_valid()
    result = gpd.clip(a, b) if how == "clip" else gpd.overlay(a, b, how=how, keep_geom_type=True)
    if result.empty:
        raise ValueError("Sonuç boş: katmanlar kesişmiyor olabilir.")
    return out(result)


def calc(geojson, field, expression):
    gdf = read(geojson)
    projected = metric(geojson)
    ops = {ast.Add: op.add, ast.Sub: op.sub, ast.Mult: op.mul, ast.Div: op.truediv}

    def ev(n):
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float, str)):
            return n.value
        if isinstance(n, ast.Name):
            if n.id == "alan":
                return projected.area
            if n.id == "uzunluk":
                return projected.length
            if n.id in gdf.columns and n.id != "geometry":
                return gdf[n.id]
            raise ValueError(f"Alan bulunamadı: {n.id}")
        if isinstance(n, ast.BinOp) and type(n.op) in ops:
            return ops[type(n.op)](ev(n.left), ev(n.right))
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.USub):
            return -ev(n.operand)
        raise ValueError("Yalnızca + - * / kullanılabilir.")

    if not field or field == "geometry":
        raise ValueError("Geçerli bir alan adı yazın.")
    gdf[field] = ev(ast.parse(expression, mode="eval").body)
    gdf[field] = gdf[field].replace([float("inf"), float("-inf")], None)
    return out(gdf)


TOOLS = {f.__name__: f for f in (load, buffer, centroid, convex_hull, dissolve, explode, overlay, raster_load, band_math, terrain, kmeans, calc)}


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    for line in sys.stdin:
        msg = {}
        try:
            msg = json.loads(line)
            reply = {"id": msg["id"], "ok": True, "result": TOOLS[msg["cmd"]](**msg["args"])}
        except Exception as e:
            reply = {"id": msg.get("id"), "ok": False, "error": str(e)}
        print(json.dumps(reply), flush=True)


if __name__ == "__main__":
    main()
