from __future__ import annotations

from app.ingest.chunker import MAX_CHARS, Chunk, chunk_file
from app.ingest.syntax import parse
from app.ingest.tokenize import search_terms


def big_java_class() -> str:
    methods = "".join(
        f"\n    /** Finds owners, variant {i}. */\n"
        f"    public String find{i}(String lastName) {{\n"
        + "".join(f'        String v{j} = lastName.trim() + "{i}-{j}";\n' for j in range(8))
        + "        return lastName;\n    }\n"
        for i in range(8)
    )
    header = "package app;\n\nimport java.util.List;\n\npublic class OwnerService {\n"
    return header + methods + "}\n"


def assert_exact_and_complete(text: str, chunks: list[Chunk]) -> None:
    lines = text.rstrip("\n").split("\n")
    covered: list[int] = []
    for chunk in chunks:
        assert chunk.content == "\n".join(lines[chunk.start_line - 1 : chunk.end_line])
        covered += range(chunk.start_line, chunk.end_line + 1)
    assert covered == sorted(set(covered))
    assert {n for n, line in enumerate(lines, 1) if line.strip()} <= set(covered)


def test_java_is_split_by_method_with_exact_lines() -> None:
    text = big_java_class()
    chunks = chunk_file("src/OwnerService.java", text, parse("x.java", "java", text))

    assert len(chunks) > 1
    assert_exact_and_complete(text, chunks)
    assert all(len(c.content) <= MAX_CHARS for c in chunks)
    find3 = next(c for c in chunks if "find3(" in c.content)
    assert find3.header.startswith("src/OwnerService.java · OwnerService · ")
    assert find3.header.endswith(f"L{find3.start_line}-{find3.end_line}")
    assert "/** Finds owners, variant 3. */" in find3.content


def test_other_files_use_line_windows_with_exact_lines() -> None:
    text = "".join(f"line {i} of the readme with some words\n" for i in range(200))
    chunks = chunk_file("README.md", text, None)

    assert len(chunks) > 1
    assert_exact_and_complete(text, chunks)
    assert {c.kind for c in chunks} == {"lines"}


def test_search_terms_split_identifiers_and_keep_originals() -> None:
    terms = search_terms("OwnerController.findByLastName(HTTPServer, parse_json)").split()
    for term in ("ownercontroller", "owner", "controller", "findbylastname", "last", "name"):
        assert term in terms
    for term in ("httpserver", "http", "server", "parse_json", "parse", "json"):
        assert term in terms
