#!/usr/bin/env python3
"""Cut the dish paintings out of their paper: assets/dishes/*.jpg -> assets/dishes-cut/*.webp.

Runs on a computer, never on the phone, and only when a painting is added or
changed.  The bowls are pale on pale, blotchy paper, so a plain color fill leaks
into them; matting models (IS-Net general use, and U2-Net for a few) find the
outline instead.  The painted shadow is left behind: the app draws its own flat one.

    python3 -m venv /tmp/matte && /tmp/matte/bin/pip install onnxruntime pillow scipy
    # from https://github.com/danielgatis/rembg/releases/tag/v0.0.0 into /tmp/matte:
    #   isnet-general-use.onnx and u2net.onnx
    /tmp/matte/bin/python apps/mobile/scripts/cut_dishes.py /tmp/matte [--sheet out.png] [id ...]
    npm run gen-dish-images

Look at the contact sheet before committing: a bad cut shows at once on teal.
"""

import argparse
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage
from scipy.spatial import ConvexHull

ASSETS = Path(__file__).resolve().parent.parent / "assets"
SIZE = 720
# Paintings the general setting cuts badly, sorted by what fixed them on the contact sheet.
# A pale plate that was only half found: take the loose mask and its convex outline.
PLATES = {2, 32, 133, 161, 171, 181, 233, 235, 238, 239, 255, 561, 601, 602, 639, 784, 785, 1857, 1898, 1928, 1936,
          1959, 1962, 1963, 2041, 2050, 2354, 3743, 3769, 5801}  # fmt: skip
# A painted shadow that came along: the second model leaves it (and sometimes the plate) out.
SHADOWS = {6, 31, 33, 59, 64, 69, 147, 440, 603, 1925, 1935, 1993, 2003, 2040, 4536, 5550, 5656, 5669, 5739, 5855}
# Both at once: the loose mask, but only inside the second model's outline.
BOTH = {16, 1971, 1972, 4535, 5943}
# Rims so close to the paper that every model clips them: ellipses fitted by hand to the painted
# outline and added to the mask.  Center x, center y, radius x, radius y (fractions of the picture),
# degrees clockwise, and the height above which the ellipse is ignored.  The first is the rim; a
# second is the wall of the bowl or plate under it.
RIMS = {
    2: [(0.4963, 0.4672, 0.4883, 0.3307, 0.27, 0)],
    69: [(0.4940, 0.4602, 0.4889, 0.3482, 5.54, 0), (0.5001, 0.4945, 0.4861, 0.3640, 2.15, 0)],
    135: [(0.4968, 0.4834, 0.4855, 0.3567, -0.11, 0)],
    1971: [(0.4906, 0.4177, 0.4912, 0.3136, 1.00, 0), (0.4947, 0.3691, 0.4885, 0.4564, -11.18, 0.5)],
    1972: [(0.4906, 0.4290, 0.4996, 0.3077, 0.71, 0), (0.5131, 0.3363, 0.5185, 0.4817, -36.52, 0.54)],
    5801: [(0.5018, 0.4589, 0.4940, 0.3446, 0.72, 0)],
}


def matte(session: ort.InferenceSession, image: Image.Image) -> np.ndarray:
    x = np.asarray(image.resize((1024, 1024), Image.Resampling.LANCZOS), dtype=np.float32)
    x = (x / max(x.max(), 1e-6) - 0.5).transpose(2, 0, 1)[None]
    y = session.run(None, {session.get_inputs()[0].name: x})[0][0, 0]
    return (y - y.min()) / max(y.max() - y.min(), 1e-6)


def matte_u2(session: ort.InferenceSession, image: Image.Image) -> np.ndarray:
    x = np.asarray(image.resize((320, 320), Image.Resampling.LANCZOS), dtype=np.float32)
    x = (x / max(x.max(), 1e-6) - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    y = session.run(None, {session.get_inputs()[0].name: x.astype(np.float32).transpose(2, 0, 1)[None]})[0][0, 0]
    small = Image.fromarray(((y - y.min()) / max(y.max() - y.min(), 1e-6)).astype(np.float32))
    return np.asarray(small.resize((1024, 1024), Image.Resampling.BICUBIC))


def largest(solid: np.ndarray) -> np.ndarray:
    labels, count = ndimage.label(solid)
    return labels == 1 + int(np.argmax(ndimage.sum(solid, labels, range(1, count + 1)))) if count else solid


def hull(solid: np.ndarray) -> np.ndarray:
    points = np.argwhere(solid)[:, ::-1]
    outline = points[ConvexHull(points).vertices]
    filled = Image.new("L", solid.shape[::-1])
    ImageDraw.Draw(filled).polygon([tuple(map(int, p)) for p in outline], fill=1)
    return np.asarray(filled).astype(bool)


def rims(dish: int, shape: tuple[int, int]) -> np.ndarray:
    y, x = (np.indices(shape) + 0.5) / np.reshape(shape, (2, 1, 1))
    solid = np.zeros(shape, dtype=bool)
    for cx, cy, rx, ry, degrees, top in RIMS[dish]:
        c, s = np.cos(np.radians(degrees)), np.sin(np.radians(degrees))
        u, v = (x - cx) * c + (y - cy) * s, (y - cy) * c - (x - cx) * s
        solid |= ((u / rx) ** 2 + (v / ry) ** 2 <= 1) & (y >= top)
    return solid


def cut(models: tuple[ort.InferenceSession, ort.InferenceSession], path: Path) -> Image.Image:
    image = Image.open(path).convert("RGB")
    dish = int(path.stem)
    if dish in PLATES:
        # Opening first drops specks of paper that would stretch the outline.
        loose = ndimage.binary_opening(matte(models[0], image) > 0.05, iterations=2)
        solid = hull(largest(ndimage.binary_dilation(loose, iterations=6)) & loose)
    elif dish in BOTH:
        second = matte_u2(models[1], image) > 0.5
        solid = second | ((matte(models[0], image) > 0.05) & hull(largest(second)))
    elif dish in SHADOWS:
        solid = matte_u2(models[1], image) > 0.5
    else:
        solid = matte(models[0], image) > 0.5
    if dish in RIMS:
        solid = solid | rims(dish, solid.shape)
    # One dish with no holes: drop stray blotches, close pinholes, keep real side pieces.
    solid = ndimage.binary_closing(solid, iterations=4)
    solid = ndimage.binary_fill_holes(solid)
    solid = ndimage.binary_opening(solid, iterations=3)
    labels, count = ndimage.label(solid)
    if count > 1:
        areas = ndimage.sum(solid, labels, range(1, count + 1))
        solid = np.isin(labels, [i + 1 for i, a in enumerate(areas) if a > 0.02 * areas.max()])
    # Pull the edge in a little so no paper shows, then soften it.
    solid = ndimage.binary_erosion(solid, iterations=1)
    alpha = Image.fromarray((solid * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.2))
    alpha = alpha.point(lambda v: max(0, min(255, round((v - 64) * 255 / 128))))
    out = image.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    out.putalpha(alpha.resize((SIZE, SIZE), Image.Resampling.LANCZOS))
    # Clear the hidden color so it costs nothing and cannot bleed into the edge.
    px = np.array(out)
    hidden = ndimage.binary_dilation(px[..., 3] > 0, iterations=4)
    px[~hidden] = 0
    return Image.fromarray(px)


def contact_sheet(files: list[Path], out: Path) -> None:
    cell, columns = 200, 11
    rows = -(-len(files) // columns)
    sheet = Image.new("RGB", (cell * columns, cell * rows), "#0a7688")
    draw = ImageDraw.Draw(sheet)
    for i, f in enumerate(files):
        x, y = i % columns * cell, i // columns * cell
        picture = Image.open(f).resize((cell, cell))
        sheet.paste(picture, (x, y), picture)
        draw.text((x + 4, y + 2), f.stem, fill="white")
    sheet.save(out)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("models", type=Path, help="folder with the two .onnx files")
    parser.add_argument("ids", nargs="*", type=int)
    parser.add_argument("--sheet", type=Path, help="write a contact sheet here (keep it out of the repository)")
    args = parser.parse_args()
    names = ("isnet-general-use.onnx", "u2net.onnx")
    models = (ort.InferenceSession(str(args.models / names[0])), ort.InferenceSession(str(args.models / names[1])))
    out = ASSETS / "dishes-cut"
    out.mkdir(exist_ok=True)
    paths = sorted((ASSETS / "dishes").glob("*.jpg"), key=lambda p: int(p.stem))
    for path in paths:
        if not args.ids or int(path.stem) in args.ids:
            cut(models, path).save(out / f"{path.stem}.webp", quality=82, alpha_quality=90, method=6)
    files = sorted(out.glob("*.webp"), key=lambda p: int(p.stem))
    print(f"{len(files)} cut-outs, {sum(f.stat().st_size for f in files) / 1e6:.1f} MB")
    if args.sheet:
        contact_sheet(files, args.sheet)


if __name__ == "__main__":
    main()
