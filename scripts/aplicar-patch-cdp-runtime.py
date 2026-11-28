"""Apply the Privacy160 CDP Runtime.enable mask to a Chromium 160 source tree.

This is NOT the content.dll geo incremental path. CDP detection lives in V8
inspector C++. After applying, rebuild the V8/chrome targets that ship
v8-runtime-agent-impl (see docs/recompilar-cdp-runtime.md).

Usage:
  python aplicar-patch-cdp-runtime.py CHROMIUM_SRC [--dry-run] [--force-git-apply]

Default mode edits the two files by stable function markers (safer across
minor 160 line drift). Pass --force-git-apply to use the .patch instead.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
PATCH = REPO / "resources" / "native" / "chromium160-cdp-runtime-enable.patch"
CC_REL = Path("v8/src/inspector/v8-runtime-agent-impl.cc")
H_REL = Path("v8/src/inspector/v8-runtime-agent-impl.h")

ADD_BINDINGS_MARKER = "void V8RuntimeAgentImpl::addBindings(InspectedContext* context)"
MESSAGE_ADDED = re.compile(
    r"(void V8RuntimeAgentImpl::messageAdded\(V8ConsoleMessage\* message\) \{\n)"
    r"(\s*)if \(m_enabled\) reportMessage\(message, true\);",
    re.M,
)
ENABLED_GETTER = re.compile(
    r"bool enabled\(\) const \{ return m_enabled; \}",
)


def die(msg: str) -> None:
    print(msg, file=sys.stderr)
    raise SystemExit(1)


def patch_cc(text: str) -> str:
    if "Privacy160 / Meu Navegador Studio: Runtime.enable" in text:
        return text
    idx = text.find(ADD_BINDINGS_MARKER)
    if idx < 0:
        die("addBindings() não encontrado em v8-runtime-agent-impl.cc — revise a árvore Chromium 160.")
    brace = text.find("{", idx)
    if brace < 0:
        die("corpo de addBindings() inválido")
    # Insert early return right after the opening brace / first local if present.
    after = text[brace + 1 :]
    # Prefer inserting after the humanReadableName line when present.
    name_line = re.search(
        r"\n(\s*const String16 contextName = context->humanReadableName\(\);\n)",
        after,
    )
    insert = (
        "  // Privacy160 / Meu Navegador Studio: Runtime.enable bindings are a CDP\n"
        "  // detection vector (console getter / hasCDP). Keep the original body below.\n"
        "  return;\n"
    )
    if name_line:
        pos = brace + 1 + name_line.end()
        text = text[:pos] + insert + text[pos:]
    else:
        text = text[: brace + 1] + "\n" + insert + text[brace + 1 :]

    if not MESSAGE_ADDED.search(text):
        die("messageAdded() com reportMessage(m_enabled) não encontrado — ajuste manual necessário.")
    text = MESSAGE_ADDED.sub(
        r"\1\2// Privacy160 CDP mask: do not serialize console via Runtime.enable.\n"
        r"\2// if (m_enabled) reportMessage(message, true);",
        text,
        count=1,
    )
    return text


def patch_h(text: str) -> str:
    if "bool enabled() const { return false; }" in text and "m_enabled" not in (
        ENABLED_GETTER.search(text).group(0) if ENABLED_GETTER.search(text) else ""
    ):
        # Already patched (getter returns false).
        if "return false;" in text and not ENABLED_GETTER.search(text):
            return text
    if not ENABLED_GETTER.search(text):
        if "bool enabled() const { return false; }" in text:
            return text
        die("enabled() getter não encontrado em v8-runtime-agent-impl.h")
    return ENABLED_GETTER.sub("bool enabled() const { return false; }", text, count=1)


def apply_markers(src: Path, dry: bool) -> None:
    cc = src / CC_REL
    hh = src / H_REL
    if not cc.is_file() or not hh.is_file():
        die(f"Arquivos V8 inspector ausentes sob {src}")
    new_cc = patch_cc(cc.read_text(encoding="utf-8", errors="strict"))
    new_h = patch_h(hh.read_text(encoding="utf-8", errors="strict"))
    if dry:
        print("[dry-run] alteraria:", cc)
        print("[dry-run] alteraria:", hh)
        print("[dry-run] cc mudou:", new_cc != cc.read_text(encoding="utf-8"))
        print("[dry-run] h  mudou:", new_h != hh.read_text(encoding="utf-8"))
        return
    cc.write_text(new_cc, encoding="utf-8", newline="\n")
    hh.write_text(new_h, encoding="utf-8", newline="\n")
    print("OK:", cc)
    print("OK:", hh)


def apply_git_patch(src: Path, dry: bool) -> None:
    if not PATCH.is_file():
        die(f"Patch ausente: {PATCH}")
    cmd = ["git", "apply", "--check", "--", str(PATCH)] if dry else ["git", "apply", "--", str(PATCH)]
    subprocess.run(cmd, cwd=src, check=True)
    print("OK git apply" + (" (check)" if dry else "") + ":", PATCH.name)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("chromium_src", type=Path, help="Raiz do source Chromium 160 (com pasta v8/)")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument(
        "--force-git-apply",
        action="store_true",
        help="Usa o .patch por linha (pode falhar se o 160 divergir do contexto).",
    )
    args = parser.parse_args()
    src = args.chromium_src.resolve()
    if not (src / "v8").is_dir():
        die(f"Não parece Chromium src: {src}")
    if args.force_git_apply:
        apply_git_patch(src, args.dry_run)
    else:
        apply_markers(src, args.dry_run)
    print(
        "\nPróximo passo: recompilar o alvo que embute o V8 inspector "
        "(v8 / chrome / Privacy160). Ver docs/recompilar-cdp-runtime.md"
    )


if __name__ == "__main__":
    main()
