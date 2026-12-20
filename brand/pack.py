"""Build Windows ICO: DIB at small sizes, PNG for the large Explorer views."""

from io import BytesIO
from pathlib import Path
from struct import pack

from PIL import Image, ImageFilter
from PIL.IcoImagePlugin import IcoImageFile

folder = Path(__file__).parent
image = Image.open(folder / "S98.png").convert("RGBA")
sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
frames = []
for n in sizes:
    icon = image.resize((n, n), Image.Resampling.LANCZOS)
    if n <= 32:
        icon = icon.filter(
            ImageFilter.UnsharpMask(radius=0.65, percent=85, threshold=3)
        )
    if n < 64:
        mask = bytes(4 * ((n + 31) // 32) * n)
        pixels = icon.transpose(Image.Transpose.FLIP_TOP_BOTTOM).tobytes("raw", "BGRA")
        data = (
            pack("<IiiHHIIiiII", 40, n, 2 * n, 1, 32, 0, len(pixels), 0, 0, 0, 0)
            + pixels
            + mask
        )
    else:
        buf = BytesIO()
        icon.save(buf, format="PNG")
        data = buf.getvalue()
    frames.append(data)
info = bytearray(pack("<HHH", 0, 1, len(sizes)))
offset = 6 + 16 * len(sizes)
for n, frame in zip(sizes, frames):
    info.extend(pack("<BBBBHHII", n % 256, n % 256, 0, 0, 1, 32, len(frame), offset))
    offset += len(frame)
file = folder / "S98.ico"
file.write_bytes(info + b"".join(frames))
with Image.open(file) as ico:
    assert isinstance(ico, IcoImageFile)
    assert ico.ico.sizes() == {(n, n) for n in sizes}
    for n in sizes:
        alpha = ico.ico.getimage((n, n)).convert("RGBA").getchannel("A").tobytes()
        assert alpha[0] < 20 and alpha[(n // 2) * n + n // 2] > 240
    print("Decoded all ICO frames:", sizes)
