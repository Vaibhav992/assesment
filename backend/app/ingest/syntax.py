from __future__ import annotations

from collections.abc import Callable, Iterator
from functools import cache
from pathlib import PurePosixPath

import tree_sitter_java
import tree_sitter_javascript
import tree_sitter_python
import tree_sitter_typescript
from tree_sitter import Language, Node, Parser, Tree

GRAMMARS: dict[str, Callable[[], object]] = {
    "java": tree_sitter_java.language,
    "python": tree_sitter_python.language,
    "javascript": tree_sitter_javascript.language,
    "typescript": tree_sitter_typescript.language_typescript,
    "tsx": tree_sitter_typescript.language_tsx,
}


@cache
def _parser(grammar: str) -> Parser:
    return Parser(Language(GRAMMARS[grammar]()))


def parse(path: str, language: str | None, text: str) -> Tree | None:
    grammar = "tsx" if PurePosixPath(path).suffix.lower() == ".tsx" else language
    if grammar not in GRAMMARS:
        return None
    return _parser(grammar).parse(text.encode("utf-8"))


def text_of(node: Node | None) -> str:
    if node is None or node.text is None:
        return ""
    return node.text.decode("utf-8", errors="replace")


def nodes_of_type(root: Node, types: set[str]) -> Iterator[Node]:
    stack = [root]
    while stack:
        node = stack.pop()
        if node.type in types:
            yield node
        stack.extend(reversed(node.named_children))
