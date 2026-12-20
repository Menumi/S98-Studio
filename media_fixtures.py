"""Local integration fixtures for Edge and WebView2 tests. FFmpeg is only a test dependency."""

import subprocess
from pathlib import Path

from PIL import Image, ImageDraw


def main():
    scratch = Path("build/fixtures").resolve()
    scratch.mkdir(parents=True, exist_ok=True)
    for count, suffix in [(160, "long"), (480, "480")]:
        path = scratch / f"s98-test-{suffix}.gif"
        if path.exists():
            continue
        frames = []
        for i in range(count):
            img = Image.new("RGB", (80, 40), (i % 256, 55, 90))
            ImageDraw.Draw(img).text((5, 5), str(i), fill="white")
            frames.append(img)
        frames[0].save(
            path, save_all=True, append_images=frames[1:], duration=50, loop=0
        )
    path = scratch / "s98-clip.mp4"
    if not path.exists():
        subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=480x270:rate=25:duration=6",
                "-pix_fmt",
                "yuv420p",
                "-c:v",
                "libx264",
                "-movflags",
                "+faststart",
                "-n",
                str(path),
            ],
            check=True,
        )


if __name__ == "__main__":
    main()