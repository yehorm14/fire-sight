"""The words on each page of a simple PDF, standard library only. For checking copied text, never for display.

It handles the way SEPA's guidance PDFs are made (Flate streams, fonts with a ToUnicode map) and nothing else. A
PDF it cannot read gives empty pages, so a caller must treat "not found" as "not checked" only when the text is
empty. Run nothing from the PDF: it is only read as bytes.
"""

import re
import zlib


def _stream(body: bytes) -> bytes | None:
    found = re.search(rb"stream\r?\n(.*?)\r?\nendstream", body, re.S)
    if not found:
        return None
    raw = found.group(1)
    if b"FlateDecode" in body.split(b"stream")[0]:
        try:
            return zlib.decompress(raw)
        except zlib.error:
            return None
    return raw


def _cmap(raw: bytes) -> dict[int, str]:
    table: dict[int, str] = {}
    for block in re.findall(rb"beginbfchar(.*?)endbfchar", raw, re.S):
        for code, value in re.findall(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", block):
            table[int(code, 16)] = bytes.fromhex(value.decode()).decode("utf-16-be", "replace")
    for block in re.findall(rb"beginbfrange(.*?)endbfrange", raw, re.S):
        for low, high, start in re.findall(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", block):
            for code in range(int(low, 16), int(high, 16) + 1):
                table[code] = chr(int(start, 16) + code - int(low, 16))
    return table


def _unescape(data: bytes) -> bytes:
    """A literal PDF string without its backslash escapes."""
    simple = {b"n": b"\n", b"r": b"\r", b"t": b"\t", b"b": b"\b", b"f": b"\f"}
    return re.sub(rb"\\([0-7]{1,3}|.)", lambda m: bytes([int(m.group(1), 8) & 255]) if m.group(1)[:1].isdigit()
                  else simple.get(m.group(1), m.group(1)), data, flags=re.S)


def _decode(data: bytes, table: dict[int, str], wide: bool) -> str:
    step = 2 if wide else 1
    out = ""
    for i in range(0, len(data), step):
        code = int.from_bytes(data[i:i + step], "big")
        out += table.get(code, "") if wide else chr(code)
    return out


def page_words(pdf: bytes) -> list[str]:
    """The text of each page, in page order, with the PDF's own line breaks as spaces."""
    objects = {int(number): body for number, body in re.findall(rb"(\d+) 0 obj(.*?)endobj", pdf, re.S)}
    fonts = {}
    for number, body in objects.items():
        found = re.search(rb"/ToUnicode (\d+) 0 R", body)
        if found and b"/Font" in body:
            fonts[number] = _cmap(_stream(objects[int(found.group(1))]) or b"")
    pages = []
    for number in sorted(n for n, body in objects.items() if re.search(rb"/Type\s*/Page\b", body)):
        body = objects[number]
        resources = re.search(rb"/Resources\s*(\d+) 0 R", body)
        scope = objects[int(resources.group(1))] if resources else body
        font_ref = re.search(rb"/Font\s*(\d+) 0 R", scope)
        font_dict = objects[int(font_ref.group(1))] if font_ref else (
            re.search(rb"/Font\s*<<(.*?)>>", scope, re.S) or [None, b""])[1]
        by_name = {name: fonts.get(int(ref), {}) for name, ref in re.findall(rb"/(\w+)\s+(\d+) 0 R", font_dict)}
        contents = re.search(rb"/Contents\s*\[?\s*((?:\d+ 0 R\s*)+)", body)
        text: list[str] = []
        for ref in re.findall(rb"(\d+) 0 R", contents.group(1) if contents else b""):
            table: dict[int, str] = {}
            for token in re.finditer(
                    rb"/(\w+)\s+[\d.]+\s+Tf|\[(.*?)\]\s*TJ|\((.*?)(?<!\\)\)\s*Tj|<([0-9A-Fa-f]+)>\s*Tj|\bT\*|[\d.\-]+\s+[\d.\-]+\s+T[dD]",
                    _stream(objects[int(ref)]) or b"", re.S):
                if token.group(1):
                    table = by_name.get(token.group(1), {})
                elif token.group(2) is not None:
                    for part in re.finditer(rb"<([0-9A-Fa-f]+)>|\((.*?)(?<!\\)\)|(-?[\d.]+)", token.group(2), re.S):
                        if part.group(1):
                            text.append(_decode(bytes.fromhex(part.group(1).decode()), table, True))
                        elif part.group(2) is not None:
                            text.append(_decode(_unescape(part.group(2)), table, False))
                        elif part.group(3) and float(part.group(3)) < -200:
                            text.append(" ")
                elif token.group(4):
                    text.append(_decode(bytes.fromhex(token.group(4).decode()), table, True))
                elif token.group(3) is not None:
                    text.append(_decode(_unescape(token.group(3)), table, False))
                else:
                    text.append(" ")
        pages.append("".join(text))
    return pages


def squeeze(text: str) -> str:
    """Text with every space removed, so that a line break in the PDF cannot hide or fake a match."""
    return re.sub(r"\s+", "", text)
