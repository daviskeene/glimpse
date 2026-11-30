"""Normalise user source before it is written into a sandbox.

LLM-generated snippets arrive with byte-order marks, Windows line endings, Java classes
that are not called ``Main`` and Go files that are not ``package main``. Every backend
calls :func:`prepare` so the fixes apply identically to Docker, Lambda and local runs.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass

from .languages import Language

_JAVA_PUBLIC_TYPE = re.compile(
    r"^[ \t]*(?:@[\w.]+(?:\([^)]*\))?[ \t]+)*"
    r"public\s+(?:(?:final|abstract|static|sealed|non-sealed|strictfp)\s+)*"
    r"(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)",
    re.MULTILINE,
)
_JAVA_PACKAGE = re.compile(r"^[ \t]*package[ \t]+[\w.]+[ \t]*;")
_LINE_COMMENT = re.compile(r"//[^\n]*")
_BLOCK_COMMENT = re.compile(r"/\*.*?\*/", re.DOTALL)
_TEXT_BLOCK = re.compile(r'""".*?"""', re.DOTALL)
_STRING = re.compile(r'"(?:\\.|[^"\\\n])*"')
_GO_PACKAGE_LINE = re.compile(r"^[ \t]*package[ \t]+(\w+)")


@dataclass(frozen=True, slots=True)
class PreparedSource:
    filename: str
    code: str
    stem: str


class SourceFileError(ValueError):
    """An extra file cannot be placed in the sandbox (bad path or a name the run needs)."""


MAX_FILE_PATH_CHARS = 255
MAX_FILE_PATH_DEPTH = 8
# No leading dot or dash: that rules out `.`, `..`, hidden files (the runners keep their
# scratch space in `.tmp`) and names a tool could mistake for an option.
_PATH_SEGMENT = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9._-]*$")
# The Docker runner stores the program's standard input next to the source.
_RESERVED_NAMES = frozenset({"stdin"})


def check_file_path(path: str) -> None:
    """Raise :class:`SourceFileError` unless ``path`` is plain and relative (``pkg/util.py``)."""
    if not path or len(path) > MAX_FILE_PATH_CHARS:
        raise SourceFileError(f"file path must be 1-{MAX_FILE_PATH_CHARS} characters: {path!r}")
    segments = path.split("/")
    if len(segments) > MAX_FILE_PATH_DEPTH:
        raise SourceFileError(f"file path is nested deeper than {MAX_FILE_PATH_DEPTH}: {path!r}")
    for segment in segments:
        if not _PATH_SEGMENT.match(segment):
            raise SourceFileError(
                f"file path must be relative, use `/` and contain only letters, digits, "
                f"`.`, `_` and `-` (no leading `.` or `-`): {path!r}"
            )


def prepare_files(
    language: Language, prepared: PreparedSource, files: Mapping[str, str] | None
) -> dict[str, str]:
    """Validate the extra files that are written next to the program.

    They may not replace the program itself, the compiled artifact or the runner's own
    files, and one path may not be both a file and a directory of another.
    """
    if not files:
        return {}
    taken = {prepared.filename, language.artifact or "main"} | _RESERVED_NAMES
    result: dict[str, str] = {}
    for path, content in files.items():
        check_file_path(path)
        # The first segment is compared, so a file cannot turn one of those names into a
        # directory (`main.py/x`) either.
        if path.split("/", 1)[0] in taken:
            raise SourceFileError(f"file path is reserved for the run itself: {path!r}")
        result[path] = content
    for path in result:
        parts = path.split("/")
        for depth in range(1, len(parts)):
            if "/".join(parts[:depth]) in result:
                raise SourceFileError(f"{path!r} is nested under another file")
    return result


def normalize(code: str) -> str:
    """Drop a leading BOM, unify line endings and end with a newline."""
    if code.startswith("﻿"):
        code = code[1:]
    code = code.replace("\r\n", "\n").replace("\r", "\n")
    if code and not code.endswith("\n"):
        code += "\n"
    return code


def _strip_c_style(code: str) -> str:
    """Blank out strings and comments (keeping newlines) for declaration scanning."""
    code = _TEXT_BLOCK.sub(lambda m: re.sub(r"[^\n]", '"', m.group(0)), code)
    code = _STRING.sub(lambda m: '"' * len(m.group(0)), code)
    code = _BLOCK_COMMENT.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)), code)
    return _LINE_COMMENT.sub("", code)


def java_public_type(code: str) -> str | None:
    """Name of the first public top-level type, e.g. ``Solution`` for ``public class Solution``."""
    match = _JAVA_PUBLIC_TYPE.search(_strip_c_style(code))
    return match.group(1) if match else None


def java_strip_package(code: str) -> str:
    """Remove a ``package com.foo;`` declaration.

    Snippets run as a single file: ``javac -d {work}`` would put the class into a package
    subdirectory while the runner invokes the bare type name, so packaged-but-valid LLM
    output would fail with ClassNotFoundException.
    """
    stripped = _strip_c_style(code)
    lines = code.split("\n")
    for index, line in enumerate(stripped.split("\n")):
        match = _JAVA_PACKAGE.match(line)
        if match:
            # Comment/string blanking preserves offsets up to the match, so the span
            # is valid in the original line too.
            lines[index] = lines[index][: match.start()] + lines[index][match.end() :]
            return "\n".join(lines)
    return code


def go_set_package_main(code: str) -> str:
    """Rewrite the package clause to ``main`` (Go requires it to be the first declaration)."""
    stripped = _strip_c_style(code)
    lines = code.split("\n")
    for index, line in enumerate(stripped.split("\n")):
        match = _GO_PACKAGE_LINE.match(line)
        if match:
            if match.group(1) != "main":
                start, end = match.span(1)
                lines[index] = lines[index][:start] + "main" + lines[index][end:]
                return "\n".join(lines)
            return code
    return code


def prepare(language: Language, code: str) -> PreparedSource:
    code = normalize(code)
    filename = language.filename
    if language.id == "java":
        code = java_strip_package(code)
        name = java_public_type(code)
        if name:
            filename = f"{name}.java"
    elif language.id == "go":
        code = go_set_package_main(code)
    stem = filename.rsplit(".", 1)[0]
    return PreparedSource(filename=filename, code=code, stem=stem)
