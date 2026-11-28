"""Reconstruct the approved regional engine from the verified public 0.4.9 bundle."""
from pathlib import Path
import hashlib
import json
import sys
import zipfile

fixtures = Path(__file__).resolve().parent
catalog = fixtures.parents[2] / "resources/engine-packages"
base_dir, dest = map(Path, sys.argv[1:])
releases = json.loads((catalog / "privacy160-releases.json").read_bytes())
target_id, = json.loads((catalog / "bundled.json").read_bytes())
target = next(r for r in releases if r["id"] == target_id)
base = next(r for r in releases if r["id"] == "privacy160-160.0.8176.0-a5532b662e20d86e")
dest.mkdir(exist_ok=True, parents=True)
with (base_dir / base["file"]).open("rb") as prior, (fixtures / "regional.bin").open("rb") as delta:
    assert hashlib.file_digest(prior, "sha256").hexdigest() == base["sha"]
    out = dest / target["file"]
    with out.open("xb") as result:
        for index, offset, length in json.loads((fixtures / "ranges.json").read_bytes()):
            stream = (prior, delta)[index]
            stream.seek(offset)
            while length:
                block = stream.read(min(length, 1048576))
                assert block
                result.write(block)
                length -= len(block)
with out.open("rb") as stream:
    assert hashlib.file_digest(stream, "sha256").hexdigest() == target["sha"]
with zipfile.ZipFile(out) as archive, archive.open("content.dll") as dll:
    assert hashlib.file_digest(dll, "sha256").hexdigest() == target["files"]["content.dll"]
print("Pacote regional e content.dll conferidos:", target["sha"])
