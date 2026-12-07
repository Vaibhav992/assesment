from __future__ import annotations

import hashlib
from dataclasses import dataclass

from tree_sitter import Node, Tree

from app.ingest.syntax import text_of

CHUNKER_VERSION = "1"
MAX_CHARS = 2000

DEFINITION_KINDS = {
    "class_declaration": "class",
    "abstract_class_declaration": "class",
    "interface_declaration": "class",
    "enum_declaration": "class",
    "record_declaration": "class",
    "class_definition": "class",
    "method_declaration": "method",
    "constructor_declaration": "method",
    "method_definition": "method",
    "function_definition": "function",
    "function_declaration": "function",
    "generator_function_declaration": "function",
}
WRAPPER_FIELDS = {"decorated_definition": "definition", "export_statement": "declaration"}
COMMENT_TYPES = frozenset({"comment", "line_comment", "block_comment"})


@dataclass(frozen=True)
class Piece:
    end: int
    kind: str | None
    symbol: str | None
    parent: str | None


@dataclass(frozen=True)
class Chunk:
    path: str
    kind: str
    symbol: str | None
    start_line: int
    end_line: int
    header: str
    content: str

    @property
    def content_hash(self) -> str:
        return hashlib.sha256(self.content.encode("utf-8")).hexdigest()


def chunk_file(path: str, text: str, tree: Tree | None) -> list[Chunk]:
    lines = text.split("\n")
    if text.endswith("\n"):
        lines.pop()
    if not lines:
        return []
    if tree is None:
        pieces = [Piece(row, None, None, None) for row in range(len(lines))]
    else:
        pieces = _pieces(tree.root_node, len(lines), None, None)

    offsets = [0]
    for line in lines:
        offsets.append(offsets[-1] + len(line) + 1)

    chunks: list[Chunk] = []
    start = 0
    group: list[Piece] = []
    for piece in pieces:
        if piece.end < start:
            continue
        if group and offsets[piece.end + 1] - offsets[start] > MAX_CHARS:
            end = max(p.end for p in group)
            chunks.extend(_chunk(path, lines, start, end, group, tree is None))
            start, group = end + 1, []
        group.append(piece)
    if start < len(lines):
        chunks.extend(_chunk(path, lines, start, len(lines) - 1, group, tree is None))
    return chunks


def _pieces(node: Node, line_count: int, parent: str | None, owner: Piece | None) -> list[Piece]:
    pieces: list[Piece] = []
    for child in node.named_children:
        if child.type in COMMENT_TYPES:
            continue
        kind, symbol = _definition(child)
        end = _last_row(child, line_count)
        if child.end_byte - child.start_byte <= MAX_CHARS:
            if kind is None and owner is not None:
                kind, symbol = owner.kind, owner.symbol
            pieces.append(Piece(end, kind, symbol, parent))
        elif child.named_child_count:
            inner_parent = symbol if kind == "class" else parent
            inner_owner = Piece(end, kind, symbol, parent) if kind not in (None, "class") else owner
            pieces.extend(_pieces(child, line_count, inner_parent, inner_owner))
        else:
            first = child.start_point.row
            pieces.extend(Piece(row, None, None, parent) for row in range(first, end + 1))
    return pieces


def _definition(node: Node) -> tuple[str | None, str | None]:
    field = WRAPPER_FIELDS.get(node.type)
    if field is not None:
        inner = node.child_by_field_name(field)
        return _definition(inner) if inner is not None else (None, None)
    kind = DEFINITION_KINDS.get(node.type)
    name = text_of(node.child_by_field_name("name"))
    return (kind, name) if kind and name else (None, None)


def _last_row(node: Node, line_count: int) -> int:
    row, column = node.end_point
    if column == 0 and row > node.start_point.row:
        row -= 1
    return min(row, line_count - 1)


def _chunk(
    path: str, lines: list[str], start: int, end: int, group: list[Piece], plain: bool
) -> list[Chunk]:
    content = "\n".join(lines[start : end + 1])
    if not content.strip():
        return []
    named = next((p for p in group if p.symbol), None)
    parent = named.parent if named else (group[0].parent if group else None)
    symbol = named.symbol if named else None
    kind = named.kind if named and named.kind else ("lines" if plain else "code")
    location = f"L{start + 1}-{end + 1}"
    header = " · ".join(part for part in (path, parent, symbol, location) if part)
    return [Chunk(path, kind, symbol, start + 1, end + 1, header, content)]
