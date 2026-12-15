"""Prepare New Jersey site features from the 2020 NLCD TIFF and bundled 3DEP grid."""

import argparse
import base64
import gzip
import json
import math
import re
import struct
from collections import Counter
from pathlib import Path
from statistics import mean

DOCS = Path(__file__).resolve().parent / "docs"
RADIUS_KM = 5
KM_PER_DEGREE = 111.195
LAND_GROUPS = {
    "water": {11},
    "forest": {41, 42, 43},
    "developed": {21, 22, 23, 24},
    "wetland": {90, 95},
    "open": {12, 31, 52, 71, 81, 82},
}


def read_bundle(name):
    return json.loads((DOCS / name).read_text(encoding="utf-8").split("=", 1)[1].strip().removesuffix(";"))


def read_terrain():
    # The terrain bundle contains JavaScript metadata and an encoded Int16 grid.
    source = (DOCS / "new-jersey-elevation.js").read_text(encoding="utf-8")
    metadata, encoded = source.split("encoded:", 1)
    header = {key: float(value) for key, value in re.findall(r"(west|north|step|columns|rows):\s*(-?[\d.]+)", metadata)}
    values = base64.b64decode("".join(re.findall(r'"([A-Za-z0-9+/=]+)"', encoded)))
    cols, rows = int(header["columns"]), int(header["rows"])
    return (header["west"], header["north"], header["step"], header["step"], cols, rows,
            lambda x, y: struct.unpack_from("<h", values, 2 * (y * cols + x))[0])


def read_regional_tiff(path, bits, sample_type, pixel_format):
    data = path.read_bytes()
    if path.suffix == ".gz":
        data = gzip.decompress(data)
    if data[:4] != b"II*\x00":
        raise ValueError("Expected the little-endian TIFF from the NLCD export service.")
    def unpack(fmt, offset):
        return struct.unpack_from("<" + fmt, data, offset)

    index = unpack("I", 4)[0]
    tags = {}
    for i in range(unpack("H", index)[0]):
        tag, _, count, value = unpack("HHII", index + 2 + 12 * i)
        tags[tag] = (count, value)
    if any(tags[tag][1] != value for tag, value in {258: bits, 259: 1, 277: 1, 339: sample_type}.items()):
        raise ValueError("Export one uncompressed band with the requested pixel type.")
    cols, rows = (tags[tag][1] for tag in (256, 257))
    tile_width, tile_height = (tags[tag][1] for tag in (322, 323))
    count, pointer = tags[324]
    offsets = unpack("I" * count, pointer) if count > 1 else (pointer,)
    tile_columns = math.ceil(cols / tile_width)
    dx, dy, _ = unpack("ddd", tags[33550][1])
    _, _, _, west, north, _ = unpack("dddddd", tags[33922][1])

    def cell(x, y):
        start = offsets[(y // tile_height) * tile_columns + x // tile_width]
        if not start:
            return None
        offset = start + ((y % tile_height) * tile_width + (x % tile_width)) * (bits // 8)
        return unpack(pixel_format, offset)[0]

    return west, north, dx, dy, cols, rows, cell


def read_land_cover(path):
    return read_regional_tiff(path, 8, 1, "B")


def read_terrain_tiff(path):
    west, north, dx, dy, cols, rows, read = read_regional_tiff(path, 32, 3, "f")

    def cell(x, y):
        value = read(x, y)
        return round(value) if value is not None and -500 <= value <= 9000 else -32768

    return west, north, dx, dy, cols, rows, cell


def neighborhood(grid, lat, lon):
    west, north, dx, dy, cols, rows, value = grid
    x_km = KM_PER_DEGREE * math.cos(math.radians(lat))
    y_km = KM_PER_DEGREE
    center_x, center_y = (lon - west) / dx, (north - lat) / dy
    radius_x, radius_y = RADIUS_KM / (dx * x_km), RADIUS_KM / (dy * y_km)
    for y in range(max(0, math.floor(center_y - radius_y)), min(rows, math.ceil(center_y + radius_y))):
        for x in range(max(0, math.floor(center_x - radius_x)), min(cols, math.ceil(center_x + radius_x))):
            if ((x + 0.5 - center_x) / radius_x) ** 2 + ((y + 0.5 - center_y) / radius_y) ** 2 <= 1:
                yield value(x, y)


def summarize_sites(locations, land_cover, terrain, *, skip_missing=False):
    west, north, dx, dy, cols, rows, elevation_at = terrain
    results = []
    known = set().union(*LAND_GROUPS.values())
    for lat, lon, *_ in locations:
        x, y = math.floor((lon - west) / dx), math.floor((north - lat) / dy)
        center = elevation_at(x, y) if 0 <= x < cols and 0 <= y < rows else -32768
        elevations = [elevation for elevation in neighborhood(terrain, lat, lon) if elevation != -32768]
        counts = Counter(neighborhood(land_cover, lat, lon))
        unexpected = set(counts) - known - {None, 0, 250, 255}
        if skip_missing and (not elevations or center == -32768):
            continue
        if unexpected or not elevations or center == -32768:
            raise ValueError(f"Unexpected or missing geography at {lat}, {lon}: {unexpected}")
        classified = sum(counts[code] for code in known)
        if skip_missing and not classified:
            continue
        if not classified:
            raise ValueError(f"No classified NLCD cells at {lat}, {lon}")
        coverage = classified / sum(counts.values())
        results.append({
            "location": [lat, lon],
            "terrain_elevation": center,
            "relative_elevation": round(center - mean(elevations), 3),
            "land_cover": {name: round(100 * sum(counts[code] for code in codes) / classified, 4)
                           for name, codes in LAND_GROUPS.items()},
            "classified_coverage_pct": round(100 * coverage, 2),
        })
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("land_cover_tiff", type=Path, help="Uncompressed regional NLCD 2020 TIFF, WGS84")
    args = parser.parse_args()
    land_cover = read_land_cover(args.land_cover_tiff)
    terrain = read_terrain()
    results = summarize_sites(read_bundle("weather.js")["locations"], land_cover, terrain)
    output = DOCS / "site-geography.json"
    output.write_text("[\n" + ",\n".join(json.dumps(site) for site in results) + "\n]\n", encoding="utf-8")
    print(f"Wrote {len(results)} sites; minimum classified NLCD coverage: {min(site['classified_coverage_pct'] for site in results):.1f}%.")


if __name__ == "__main__":
    main()
