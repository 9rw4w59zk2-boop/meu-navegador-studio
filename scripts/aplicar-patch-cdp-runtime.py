"""Apply the Privacy160 CDP Runtime.enable mask to a Chromium 160 source tree.

Does NOT early-return inside addBindings (that triggers -Wunreachable-code
under Chromium -Werror). Masks via messageAdded + enabled() only.

Usage:
  python aplicar-patch-cdp-runtime.py CHROMIUM_SRC [--dry-run]
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

CC_REL = Path("v8/src/inspector/v8-runtime-agent-impl.cc")
H_REL = Path("v8/src/inspector/v8-runtime-agent-impl.h")

# Remove the old broken early-return block if a previous run inserted it.
OLD_EARLY_RETURN = re.compile(
    r"[ \t]*// Privacy160 / Meu Navegador Studio: Runtime\.enable bindings are a CDP\n"
    r"[ \t]*// detection vector \(console getter / hasCDP\)\. Keep the original body below\.\n"
    r"[ \t]*return;\n",
)

MESSAGE_ADDED_LIVE = re.compile(
    r"(void V8RuntimeAgentImpl::messageAdded\(V8ConsoleMessage\* message\) \{\n)"
    r"(\s*)if \(m_enabled\) reportMessage\(message, true\);",
    re.M,
)
ENABLED_GETTER = re.compile(r"bool enabled\(\) const \{ return m_enabled; \}")


def die(msg: str) -> None:
    print(msg, file=sys.stderr)
    raise SystemExit(1)


def patch_cc(text: str) -> str:
    # Repair previous bad patch (unreachable return in addBindings).
    text = OLD_EARLY_RETURN.sub("", text)

    if "Privacy160 CDP mask: do not serialize console" in text:
        return text

    if not MESSAGE_ADDED_LIVE.search(text):
        if "Privacy160 CDP mask: do not serialize console" in text:
            return text
        die("messageAdded() nao encontrado / ja em formato inesperado.")

    text = MESSAGE_ADDED_LIVE.sub(
        r"\1\2// Privacy160 CDP mask: do not serialize console via Runtime.enable.\n"
        r"\2// if (m_enabled) reportMessage(message, true);",
        text,
        count=1,
    )
    return text


def patch_h(text: str) -> str:
    if "bool enabled() const { return false; }" in text and not ENABLED_GETTER.search(text):
        return text
    if not ENABLED_GETTER.search(text):
        die("enabled() getter nao encontrado em v8-runtime-agent-impl.h")
    return ENABLED_GETTER.sub("bool enabled() const { return false; }", text, count=1)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("chromium_src", type=Path)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    src = args.chromium_src.resolve()
    if not (src / "v8").is_dir():
        die(f"Nao parece Chromium src: {src}")

    cc = src / CC_REL
    hh = src / H_REL
    if not cc.is_file() or not hh.is_file():
        die("Arquivos V8 inspector ausentes")

    new_cc = patch_cc(cc.read_text(encoding="utf-8"))
    new_h = patch_h(hh.read_text(encoding="utf-8"))
    if args.dry_run:
        print("dry-run cc mudaria:", new_cc != cc.read_text(encoding="utf-8"))
        print("dry-run h  mudaria:", new_h != hh.read_text(encoding="utf-8"))
        return

    cc.write_text(new_cc, encoding="utf-8", newline="\n")
    hh.write_text(new_h, encoding="utf-8", newline="\n")
    print("OK:", cc)
    print("OK:", hh)
    print("Patch seguro aplicado (sem return morto em addBindings).")


if __name__ == "__main__":
    main()
