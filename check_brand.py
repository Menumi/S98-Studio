"""Verify the standalone HTML and every icon resource without starting the app."""

import base64
import struct
import sys
from pathlib import Path

import pefile


def check(exe):
    with pefile.PE(str(exe), fast_load=True) as pe:
        pe.parse_data_directories(
            directories=[pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_RESOURCE"]]
        )

        def entries(kind):
            root = next(e for e in pe.DIRECTORY_ENTRY_RESOURCE.entries if e.id == kind)
            result = {}
            for e in root.directory.entries:
                info = e.directory.entries[0].data.struct
                result[e.id] = pe.get_data(info.OffsetToData, info.Size)
            return result

        icons = entries(3)
        groups = entries(14)
        assert len(groups) == 1
        group = next(iter(groups.values()))
        sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
        assert struct.unpack_from("<HHH", group) == (0, 1, len(sizes)), (
            "Missing dedicated Windows icon sizes"
        )
        ico = Path("brand/S98.ico").read_bytes()
        for i, size in enumerate(sizes):
            width, height, _, _, planes, bits, n, key = struct.unpack_from(
                "<4BHHIH", group, 6 + i * 14
            )
            assert (width or 256) == (height or 256) == size and bits == 32
            offset = struct.unpack_from("<I", ico, 6 + i * 16 + 12)[0]
            assert len(icons[key]) == n and icons[key] == ico[offset : offset + n]
        print("EXE: matching 32-bit icons:", sizes)
    html = Path("studio.html").read_text("utf8")
    logo = (
        "data:image/svg+xml;base64,"
        + base64.b64encode(Path("brand/S98.svg").read_bytes()).decode()
    )
    assert html.count(logo) == 2, "Expected inline header and favicon"
    print("Header and favicon match vector source")


if __name__ == "__main__":
    check(Path(sys.argv[1] if len(sys.argv) > 1 else "S98 Studio.exe"))
