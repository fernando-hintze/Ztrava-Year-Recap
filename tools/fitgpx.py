"""Minimal, dependency-free FIT + GPX readers.

Only what we need: GPS points (lat/lon), timestamps and heart rate.
FIT is a binary format; this implements the subset required to read
definition + data messages for the `record` global message (num 20).
"""
from __future__ import annotations

import gzip
import struct
import xml.etree.ElementTree as ET

# ---------------------------------------------------------------- FIT ----
BASE_TYPES = {
    0x00: ("B", 1),   # enum
    0x01: ("b", 1),   # sint8
    0x02: ("B", 1),   # uint8
    0x03: ("h", 2),   # sint16
    0x04: ("H", 2),   # uint16
    0x05: ("i", 4),   # sint32
    0x06: ("I", 4),   # uint32
    0x07: ("s", 1),   # string
    0x08: ("f", 4),   # float32
    0x09: ("d", 8),   # float64
    0x0A: ("B", 1),   # uint8z
    0x0B: ("H", 2),   # uint16z
    0x0C: ("I", 4),   # uint32z
    0x0D: ("B", 1),   # byte
    0x0E: ("q", 8),   # sint64
    0x0F: ("Q", 8),   # uint64
    0x10: ("Q", 8),   # uint64z
}
INVALID = {0x00: 0xFF, 0x01: 0x7F, 0x02: 0xFF, 0x03: 0x7FFF, 0x04: 0xFFFF,
           0x05: 0x7FFFFFFF, 0x06: 0xFFFFFFFF}
SEMI = 180.0 / (2 ** 31)


class Field:
    __slots__ = ("num", "size", "base", "endian")

    def __init__(self, num, size, base, endian):
        self.num, self.size, self.base, self.endian = num, size, base, endian


def parse_fit(path):
    """Yield dicts with lat, lon, hr, t for each record that has a position."""
    opener = gzip.open if path.endswith(".gz") else open
    with opener(path, "rb") as f:
        data = f.read()
    if len(data) < 14 or data[8:12] != b".FIT":
        return
    header_size = data[0]
    data_size = struct.unpack_from("<I", data, 4)[0]
    pos = header_size
    end = min(len(data), header_size + data_size)
    definitions = {}
    last_ts = None
    last_off = 0
    while pos < end:
        hdr = data[pos]
        pos += 1
        if hdr & 0x40:  # definition message
            dev = bool(hdr & 0x20)
            local = hdr & 0x0F
            endian = ">" if data[pos + 1] == 1 else "<"
            gmn = struct.unpack_from(endian + "H", data, pos + 2)[0]
            nfields = data[pos + 4]
            pos += 5
            fields = []
            for _ in range(nfields):
                fnum, fsize, ftype = data[pos], data[pos + 1], data[pos + 2]
                pos += 3
                fields.append(Field(fnum, fsize, ftype & 0x1F, endian))
            if dev:
                ndev = data[pos]
                pos += 1 + ndev * 3
            definitions[local] = (gmn, fields)
        else:  # data message (bit7 set == compressed timestamp header)
            local = (hdr >> 5) & 0x03 if hdr & 0x80 else hdr & 0x0F
            compressed = bool(hdr & 0x80)
            if local not in definitions:
                break
            gmn, fields = definitions[local]
            start = pos
            total = sum(f.size for f in fields if not (compressed and f.num == 253))
            if gmn == 20:
                rec = {}
                if compressed and last_ts is not None:
                    off_ts = hdr & 0x1F
                    last_ts += (off_ts - last_off) & 0x1F
                    last_off = off_ts
                    rec["t"] = last_ts
                off = start
                for f in fields:
                    if compressed and f.num == 253:
                        continue  # implicit in the header
                    raw = data[off:off + f.size]
                    off += f.size
                    fmt = BASE_TYPES.get(f.base)
                    if not fmt or f.size != fmt[1]:
                        continue
                    try:
                        val = struct.unpack(f.endian + fmt[0], raw)[0]
                    except struct.error:
                        continue
                    if f.num in (0, 1) and val == INVALID[0x05]:
                        continue
                    if f.num == 253:
                        rec["t"] = val
                        last_ts, last_off = val, val & 0x1F
                    elif f.num == 0:
                        rec["lat"] = val * SEMI
                    elif f.num == 1:
                        rec["lon"] = val * SEMI
                    elif f.num == 3 and val != 0xFF:
                        rec["hr"] = val
                    elif f.num == 2 and val not in (0xFFFF,):
                        rec["alt"] = val / 5.0 - 500
                    elif f.num == 78 and val not in (0xFFFFFFFF,):
                        rec["alt"] = val / 5.0 - 500
                if "lat" in rec and "lon" in rec:
                    yield rec
            pos = start + total


# ---------------------------------------------------------------- GPX ----
def parse_gpx(path):
    """Yield dicts with lat, lon, ele, hr, t from a GPX track."""
    ns = {"g": "http://www.topografix.com/GPX/1/1",
          "g10": "http://www.topografix.com/GPX/1/0"}
    try:
        tree = ET.parse(path)
    except ET.ParseError:
        return
    root = tree.getroot()
    for tag in (".//g:trkpt", ".//g10:trkpt", ".//{*}trkpt"):
        pts = root.findall(tag, ns) if not tag.startswith(".//{") else root.findall(tag)
        if pts:
            break
    for pt in pts:
        try:
            rec = {"lat": float(pt.get("lat")), "lon": float(pt.get("lon"))}
        except (TypeError, ValueError):
            continue
        ele = pt.find("g:ele", ns) or pt.find("{*}ele")
        if ele is not None and ele.text:
            rec["ele"] = float(ele.text)
        t = pt.find("g:time", ns) or pt.find("{*}time")
        if t is not None and t.text:
            rec["t"] = t.text
        hr = pt.find(".//g:hr", ns) or pt.find(".//{*}hr")
        if hr is not None and hr.text:
            rec["hr"] = int(hr.text)
        yield rec


def read_track(path):
    if path.endswith(".gpx"):
        return list(parse_gpx(path))
    return list(parse_fit(path))
