"""Incremental Windows build using the approved Chromium 160 GN link graph.

Usage: python compilar-posicao-regional.py CHROMIUM_SRC GN_OUT APPROVED_STAGE
Writes a fresh sibling of GN_OUT. Neither GN_OUT nor the installed engine is edited.
"""
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

source, out, baseline = (Path(arg).resolve() for arg in sys.argv[1:])
with (baseline / "content.dll").open("rb") as stream:
    if hashlib.file_digest(stream, "sha256").hexdigest() != "209cec00cc77dc2bda7e10c37d996e3f573ed24cb822afc3e48cd6847871409a":
        raise ValueError("O grafo GN deve corresponder à DLL homologada")
repo = Path(__file__).resolve().parents[1]
stage = Path(tempfile.mkdtemp(prefix="studio-geo-",dir=out.parent))
relative = os.path.relpath(stage,out).replace("\\","/")
if re.search(r"[\s:$]",relative):
    raise ValueError("O caminho relativo da área de compilação precisa ser compatível com Ninja")
file = Path("content/browser/web_contents/web_contents_impl.cc")
(stage/file.parent).mkdir(parents=True)
shutil.copyfile(source/file,stage/file)
subprocess.run(["git","init","--quiet"],cwd=stage,check=True)
subprocess.run(["git","apply","--",str(repo/"resources/native/chromium160-ip-position.patch")],cwd=stage,check=True)
(stage/"browser").mkdir()
rules = (baseline/"readback.ninja").read_text().split("subninja ")[0]
rules = re.sub(r"^builddir = .*$","builddir = "+relative,rules,count=1,flags=re.M)
flags = (baseline/"browser.ninja").read_text().split("build ")[0]
obj = relative+"/browser/web_contents_impl.obj"
compile_edge = f"build {obj}: cxx {relative}/{file.as_posix()}\n  source_file_part = web_contents_impl.cc\n  source_name_part = web_contents_impl\n  target_out_dir = {relative}\n"
link = (baseline/"content.ninja").read_text()
old = link.split("build ")[1].split("/content.dll")[0]
original = " obj/content/browser/browser/web_contents_impl.obj "
if link.count(original) != 1:
    raise ValueError("Objeto de geolocalização ausente ou ambíguo")
link = link.replace(original," "+obj+" ").replace(old+"/content.dll",relative+"/content.dll").replace("output_dir = "+old,"output_dir = "+relative)
(stage/"compile.ninja").write_text(flags+compile_edge)
(stage/"link.ninja").write_text(link)
(stage/"build.ninja").write_text(rules+f"subninja {relative}/compile.ninja\nsubninja {relative}/link.ninja\n")
subprocess.run([str(source/"third_party/ninja/ninja.exe"),"-f",str(stage/"build.ninja"),relative+"/content.dll"],cwd=out,check=True)
print(stage/"content.dll")
