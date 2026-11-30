"""Build the bundled benchmark from the Oxford and EuroSAT public archives."""

import argparse
from collections import Counter, defaultdict, deque
import hashlib
from io import BytesIO
import json
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from PIL import Image

SIDE = 224
SUBJECT_SIDE = 140
MIN_FOREGROUND = 4500
SEED = "dataset-lint-vision-v1"
FOLDS = 5
PER_SPECIES_PER_FOLD = 6
SCENES = ("Residential", "SeaLake")


def seeded_order(names, salt):
    return sorted(names, key=lambda name: hashlib.sha256(
        f"{SEED}/{salt}/{name}".encode()).digest())


def read_image(archive, file):
    with Image.open(BytesIO(archive.read(file))) as image:
        return image.copy()


def cutout(pets, image_id):
    photo_path = f"images/{image_id}.jpg"
    mask_path = f"annotations/trimaps/{image_id}.png"
    try:
        rgb = read_image(pets, photo_path).convert("RGB")
        trimap = np.asarray(read_image(pets, mask_path))
    except (KeyError, OSError):
        return None
    if trimap.ndim != 2 or trimap.shape != (rgb.height, rgb.width):
        return None
    alpha = Image.fromarray(np.where(trimap == 1, 255, 0).astype(np.uint8))
    box = alpha.getbbox()
    if box is None:
        return None
    rgb.putalpha(alpha)
    crop = rgb.crop(box)
    crop.thumbnail((SUBJECT_SIDE, SUBJECT_SIDE), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (SIDE, SIDE))
    canvas.paste(crop, ((SIDE - crop.width) // 2, (SIDE - crop.height) // 2))
    rgba = np.array(canvas)
    visible = rgba[..., 3] >= 128
    if int(visible.sum()) < MIN_FOREGROUND:
        return None
    rgba[~visible] = 0
    rgba[visible, 3] = 255
    return rgba, visible


def subjects(pets, species_code):
    by_breed = defaultdict(list)
    for row in pets.read("annotations/list.txt").decode().splitlines():
        if row and not row.startswith("#"):
            image_id, breed_id, species, _ = row.split()
            if int(species) == species_code:
                by_breed[breed_id].append(image_id)
    order = deque(deque(seeded_order(by_breed[breed], "pet")) for breed in
                  seeded_order(by_breed, f"breeds/{species_code}"))
    used_hashes = set()
    while order:
        breed = order.popleft()
        while breed:
            image_id = breed.popleft()
            result = cutout(pets, image_id)
            if result is None:
                continue
            source = hashlib.sha256(pets.read(f"images/{image_id}.jpg")).hexdigest()
            if source in used_hashes:
                continue
            used_hashes.add(source)
            yield image_id, result, source
            break
        if breed:
            order.append(breed)


def match_color(rgb, visible, tie_order):
    """Assign an identical grayscale multiset outside the pet in both images."""
    flat = rgb.reshape(-1, 3).astype(np.int32)
    luma = flat @ np.array([2126, 7152, 722], dtype=np.int32)
    background = np.flatnonzero(~visible.ravel())
    rank = background[np.lexsort((tie_order[background], luma[background]))]
    palette = np.rint(np.linspace(55, 200, rank.size)).astype(np.uint8)
    matched = np.full((SIDE * SIDE, 3), 127, dtype=np.uint8)
    matched[rank] = palette[:, None]
    return matched.reshape(SIDE, SIDE, 3)


def save_png(root, file, pixels):
    Image.fromarray(pixels).save(root / file, compress_level=6)


def assemble(pet_zip, scene_zip, root):
    (root / "subjects").mkdir(parents=True, exist_ok=True)
    (root / "scenes").mkdir(parents=True, exist_ok=True)
    tie_order = np.random.default_rng(137).permutation(SIDE * SIDE)
    groups = []
    scene_hashes = set()
    pet_hashes = set()
    with ZipFile(pet_zip) as pets, ZipFile(scene_zip) as backgrounds:
        scene_files = {}
        for label in SCENES:
            names = [name for name in backgrounds.namelist()
                     if name.startswith(f"EuroSAT_RGB/{label}/") and name.endswith(".jpg")]
            scene_files[label] = iter(seeded_order(names, label))
        species = {"Cat": subjects(pets, 1), "Dog": subjects(pets, 2)}
        for fold in range(FOLDS):
            for _ in range(PER_SPECIES_PER_FOLD):
                for label, stream in species.items():
                    image_id, (rgba, visible), photo_hash = next(stream)
                    assert photo_hash not in pet_hashes
                    pet_hashes.add(photo_hash)
                    foreground = f"subjects/{image_id}.png"
                    save_png(root, foreground, rgba)
                    scenes = []
                    histograms = []
                    for scene in SCENES:
                        source = next(scene_files[scene])
                        source_hash = hashlib.sha256(backgrounds.read(source)).hexdigest()
                        assert source_hash not in scene_hashes
                        scene_hashes.add(source_hash)
                        rgb = np.asarray(read_image(backgrounds, source).convert("RGB").resize(
                            (SIDE, SIDE), Image.Resampling.BICUBIC))
                        matched = match_color(rgb, visible, tie_order)
                        histograms.append(np.bincount(matched[~visible, 0], minlength=256))
                        base = f"scenes/{Path(source).stem}"
                        save_png(root, base + ".png", rgb)
                        save_png(root, base + "-matched.png", matched)
                        scenes.append({"label": scene, "source": source, "sha256": source_hash,
                                       "natural": base + ".png", "matched": base + "-matched.png"})
                    assert np.array_equal(*histograms), image_id
                    groups.append({"id": image_id, "fold": fold, "species": label, "foreground": foreground,
                                   "source": f"images/{image_id}.jpg", "sha256": photo_hash,
                                   "trimap": f"annotations/trimaps/{image_id}.png", "scenes": scenes})

    manifest = {"seed": SEED, "side": SIDE, "groups": groups}
    (root / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps({
        "subjects": len(pet_hashes), "backgrounds": len(scene_hashes),
        "images_per_scenario": len(groups) * len(SCENES),
        "groups_per_fold": dict(Counter(group["fold"] for group in groups)),
        "subjects_by_species": dict(Counter(group["species"] for group in groups)),
        "pairs_with_exact_visible_256_bin_rgb_histograms": len(groups),
        "manifest_sha256": hashlib.sha256((root / "manifest.json").read_bytes()).hexdigest(),
    }, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("oxford_zip", type=Path)
    parser.add_argument("eurosat_zip", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    assemble(args.oxford_zip, args.eurosat_zip, args.output)
