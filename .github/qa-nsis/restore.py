import hashlib
import json
from pathlib import Path
import shutil
import sys

stage = Path(sys.argv[1])
fixtures = Path(__file__).parent
old = stage / "Meu-Navegador-Studio-Setup-0.4.9.exe"
candidate = stage / "Meu-Navegador-Studio-Setup-0.4.10-rc.1.exe"
def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

assert digest(old) == "5cb5404d68025d85c441781d7ca6d83920a7acaa6f9b3f06a8402b260e9d0254"
with old.open("rb") as prior, (fixtures / "changed.bin").open("rb") as delta, candidate.open("xb") as out:
    for source, offset, length in json.loads((fixtures / "ranges.json").read_text()):
        stream = (prior, delta)[source]
        stream.seek(offset)
        while length:
            chunk = stream.read(min(length, 1048576))
            assert chunk
            out.write(chunk)
            length -= len(chunk)
assert digest(candidate) == "eebb2ddbcbc83d0b84edba7ccfd7444ac59d5fd9bff7f0aec1c766396be795e1"
for file in (fixtures / "latest.yml", fixtures / (candidate.name + ".blockmap")):
    shutil.copyfile(file, stage / file.name)
print("Hashes dos EXEs 0.4.9 e RC conferidos. Nenhuma recompilação.")
