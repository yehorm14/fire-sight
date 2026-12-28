"""Write and read Mapbox Vector Tiles (spec 2.1): layers of polygons, or of single points.

Pure Python, no dependencies, so the tests can run without the geo stack.
Polygons are lists of rings, exterior first, each ring a list of integer
(x, y) tile coordinates without the repeated closing vertex.
"""

import struct

EXTENT = 4096

POINT_TYPE_POINT, POINT_TYPE_POLYGON = 1, 3
MOVE_TO, LINE_TO, CLOSE_PATH = 1, 2, 7


def varint(value: int) -> bytes:
    out = bytearray()
    while value > 0x7F:
        out.append(value & 0x7F | 0x80)
        value >>= 7
    out.append(value)
    return bytes(out)


def zigzag(value: int) -> int:
    return value << 1 if value >= 0 else (-value << 1) - 1


def field(number: int, wire_type: int, payload: bytes) -> bytes:
    key = varint(number << 3 | wire_type)
    return key + (varint(len(payload)) + payload if wire_type == 2 else payload)


def signed_area2(ring) -> int:
    """Twice the signed area. Positive is an exterior ring in tile coordinates (y down)."""
    total = 0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        total += x1 * y2 - x2 * y1
    return total


def clean_ring(ring, exterior: bool):
    """Drop repeated vertices, wind the ring as the spec asks, or return None if it has no area."""
    points = []
    for point in ring:
        point = (int(point[0]), int(point[1]))
        if not points or point != points[-1]:
            points.append(point)
    while len(points) > 1 and points[0] == points[-1]:
        points.pop()
    if len(points) < 3:
        return None
    area = signed_area2(points)
    if area == 0:
        return None
    return points if (area > 0) == exterior else points[::-1]


def is_clip_edge(a, b, extent: int = EXTENT) -> bool:
    """True for an edge MapLibre's fill-extrusion bucket treats as a tile cut and leaves without a wall.

    It skips axis-parallel edges that lie outside the tile. Both vertices of the edge share that coordinate.
    """
    return a[0] == b[0] and not 0 <= a[0] <= extent or a[1] == b[1] and not 0 <= a[1] <= extent


def entirely_outside(ring, extent: int = EXTENT) -> bool:
    """True for a ring MapLibre's fill-extrusion bucket drops whole, walls and roof: every vertex is
    beyond the same edge of the tile. For an outer ring that is a part of the building, for a hole
    its inner walls."""
    return (all(x < 0 for x, _ in ring) or all(x > extent for x, _ in ring)
            or all(y < 0 for _, y in ring) or all(y > extent for _, y in ring))


def nudge_ring(ring, extent: int = EXTENT):
    """Move vertices by one unit until no edge is a clip edge. Returns the ring and the vertices moved.

    Each move takes one end of a clip edge off the shared coordinate and must lower the number of clip
    edges around that vertex, so a corner where two clip edges meet is fixed by moving two vertices.
    """
    ring = list(ring)
    count = len(ring)
    moved = 0

    def clip_edges_at(vertex):
        return sum(is_clip_edge(ring[i], ring[(i + 1) % count], extent) for i in ((vertex - 1) % count, vertex))

    while True:
        bad = next((i for i in range(count) if is_clip_edge(ring[i], ring[(i + 1) % count], extent)), None)
        if bad is None:
            return ring, moved
        start, end = ring[bad], ring[(bad + 1) % count]
        axis = 0 if start[0] == end[0] and not 0 <= start[0] <= extent else 1
        toward = 1 if start[axis] < 0 else -1  # towards the tile first, then away from it
        for vertex in ((bad + 1) % count, bad):
            before, old = clip_edges_at(vertex), ring[vertex]
            for step in (toward, -toward):
                ring[vertex] = (old[0] + step, old[1]) if axis == 0 else (old[0], old[1] + step)
                if ring[vertex] not in (ring[(vertex - 1) % count], ring[(vertex + 1) % count]) \
                        and clip_edges_at(vertex) < before:
                    break
                ring[vertex] = old
            else:
                continue
            moved += 1
            break
        else:
            raise ValueError(f"cannot nudge ring around {end}")


def encode_geometry(polygons) -> bytes:
    """Command stream for a MultiPolygon, one closed ring after another."""
    commands = []
    cursor_x = cursor_y = 0
    for polygon in polygons:
        for ring in polygon:
            commands.append(MOVE_TO | 1 << 3)
            commands += [zigzag(ring[0][0] - cursor_x), zigzag(ring[0][1] - cursor_y)]
            cursor_x, cursor_y = ring[0]
            commands.append(LINE_TO | (len(ring) - 1) << 3)
            for x, y in ring[1:]:
                commands += [zigzag(x - cursor_x), zigzag(y - cursor_y)]
                cursor_x, cursor_y = x, y
            commands.append(CLOSE_PATH | 1 << 3)
    return b"".join(varint(c) for c in commands)


def encode_value(value) -> bytes:
    if isinstance(value, bool):
        return field(7, 0, varint(int(value)))
    if isinstance(value, str):
        return field(1, 2, value.encode())
    return field(3, 1, struct.pack("<d", value))


def encode_point(point) -> bytes:
    x, y = point
    return b"".join(varint(c) for c in (MOVE_TO | 1 << 3, zigzag(x), zigzag(y)))


def encode_layer(name: str, features, extent: int = EXTENT, points: bool = False) -> bytes:
    """features: iterable of (id, properties dict, polygons), written in the order given.

    With `points` the third item is one integer (x, y) instead of polygons."""
    kind, encode = (POINT_TYPE_POINT, encode_point) if points else (POINT_TYPE_POLYGON, encode_geometry)
    keys, values = {}, {}
    body = bytearray(field(1, 2, name.encode()))
    for feature_id, properties, polygons in features:
        tags = []
        for key, value in properties.items():
            tags.append(keys.setdefault(key, len(keys)))
            # bool and number must not share a slot (True == 1), so the type is part of the key.
            tags.append(values.setdefault((type(value), value), len(values)))
        message = field(1, 0, varint(feature_id))
        message += field(2, 2, b"".join(varint(t) for t in tags))
        message += field(3, 0, varint(kind))
        message += field(4, 2, encode(polygons))
        body += field(2, 2, message)
    for key in keys:
        body += field(3, 2, key.encode())
    for _, value in values:
        body += field(4, 2, encode_value(value))
    body += field(5, 0, varint(extent)) + field(15, 0, varint(2))
    return bytes(body)


def encode_tile(layer: bytes) -> bytes:
    return field(3, 2, layer)


def _read_varint(data: bytes, offset: int):
    shift = result = 0
    while True:
        byte = data[offset]
        offset += 1
        result |= (byte & 0x7F) << shift
        if byte < 0x80:
            return result, offset
        shift += 7


def _read_fields(data: bytes):
    offset = 0
    while offset < len(data):
        key, offset = _read_varint(data, offset)
        number, wire_type = key >> 3, key & 7
        if wire_type == 0:
            value, offset = _read_varint(data, offset)
        elif wire_type == 1:
            value, offset = data[offset:offset + 8], offset + 8
        elif wire_type == 2:
            size, offset = _read_varint(data, offset)
            value, offset = data[offset:offset + size], offset + size
        else:
            raise ValueError(f"unsupported wire type {wire_type}")
        yield number, wire_type, value


def _unzigzag(value: int) -> int:
    return value >> 1 if not value & 1 else -((value + 1) >> 1)


def decode_geometry(data: bytes):
    """Inverse of encode_geometry: a flat list of rings (polygon grouping is not recovered)."""
    rings, ring, offset = [], [], 0
    cursor_x = cursor_y = 0
    while offset < len(data):
        command, offset = _read_varint(data, offset)
        kind, count = command & 7, command >> 3
        if kind == CLOSE_PATH:
            rings.append(ring)
            ring = []
            continue
        for _ in range(count):
            dx, offset = _read_varint(data, offset)
            dy, offset = _read_varint(data, offset)
            cursor_x += _unzigzag(dx)
            cursor_y += _unzigzag(dy)
            ring.append((cursor_x, cursor_y))
    return [*rings, ring] if ring else rings


def decode_tile(data: bytes):
    """Decode a tile into {layer name: {"extent": n, "features": [{"id", "properties", "rings"}]}}."""
    layers = {}
    for number, _, payload in _read_fields(data):
        if number != 3:
            continue
        name, extent, keys, values, raw = "", EXTENT, [], [], []
        for number, wire_type, value in _read_fields(payload):
            if number == 1:
                name = value.decode()
            elif number == 2:
                raw.append(value)
            elif number == 3:
                keys.append(value.decode())
            elif number == 4:
                for _, kind, item in _read_fields(value):
                    values.append(item.decode() if kind == 2 else struct.unpack("<d", item)[0] if kind == 1
                                  else bool(item))
            elif number == 5:
                extent = value
        features = []
        for message in raw:
            feature = {"id": None, "properties": {}, "rings": []}
            for number, _, value in _read_fields(message):
                if number == 1:
                    feature["id"] = value
                elif number == 2:
                    tags, offset = [], 0
                    while offset < len(value):
                        item, offset = _read_varint(value, offset)
                        tags.append(item)
                    feature["properties"] = {keys[k]: values[v] for k, v in zip(tags[::2], tags[1::2])}
                elif number == 4:
                    feature["rings"] = decode_geometry(value)
            features.append(feature)
        layers[name] = {"extent": extent, "features": features}
    return layers
