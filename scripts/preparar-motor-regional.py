"""Derive a side-by-side QA package from the verified 160 bundle and rebuilt content.dll."""
import hashlib
import json
import shutil
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

original, component, output = map(Path, sys.argv[1:])
catalog = Path(__file__).resolve().parents[1] / "resources/engine-packages"
releases = json.loads((catalog / "privacy160-releases.json").read_text())
baseline = next(row for row in releases if row["file"] == original.name)
if digest(original) != baseline["sha"]:
    raise ValueError("SHA-256 do pacote de origem incorreto")
output.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(dir=output) as work:
    temp = Path(work) / "engine.zip"
    with ZipFile(original) as old, ZipFile(temp, "w") as new:
        if set(old.namelist()) != set(baseline["files"]):
            raise ValueError("Índice de arquivos divergente")
        for info in old.infolist():
            with (component.open("rb") if info.filename == "content.dll" else old.open(info)) as source:
                with new.open(info, "w") as dest:
                    shutil.copyfileobj(source, dest, 1024*1024)
    sha = digest(temp)
    key = "privacy160-" + baseline["version"] + "-" + sha[:16]
    filename = key + ".zip"
    target = output / filename
    if target.exists():
        if digest(target) != sha:
            raise ValueError("Pacote de destino divergente")
    else:
        temp.rename(target)
files = {**baseline["files"], "content.dll": digest(component)}
release = {**baseline, "id": key, "ipPosition": True, "name":"Chromium 160 · localização por IP", "file": filename, "bytes": target.stat().st_size, "sha": sha, "files": files}
distribution = json.loads((catalog / "distribution.json").read_text())
distribution["releases"] = [{k:release[k] for k in ("id","version","file","bytes","sha")}] + [r for r in distribution["releases"] if r["id"] != key]
for name, data in [("privacy160-releases.json", [release]+[r for r in releases if r["id"] != key]), ("distribution.json",distribution), ("bundled.json",[key])]:
    (catalog / name).write_bytes((json.dumps(data,ensure_ascii=False,indent=2)+"\n").encode())
print(target)
