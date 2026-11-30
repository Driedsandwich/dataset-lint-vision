"""Compare the bundled subject IDs against Oxford's direct annotation archive."""

from hashlib import sha256
import json
from pathlib import Path
import sys
from tarfile import open as open_tar
from zipfile import ZipFile

official_tar, mirror_zip, manifest_path = map(Path, sys.argv[1:])
groups = json.loads(manifest_path.read_text())["groups"]
with open_tar(official_tar, "r:gz") as official, ZipFile(mirror_zip) as mirror:
    annotations = {
        row.split()[0]: row.split()[2]
        for row in official.extractfile("annotations/list.txt").read().decode().splitlines()
        if row and not row.startswith("#")
    }
    for group in groups:
        mask = group["trimap"]
        assert group["species"] == {"1": "Cat", "2": "Dog"}[annotations[group["id"]]]
        assert sha256(official.extractfile(mask).read()).digest() == sha256(mirror.read(mask)).digest()

print(json.dumps({"official_species_labels_matching": len(groups),
                  "official_trimaps_byte_matching": len(groups)}, indent=2))
