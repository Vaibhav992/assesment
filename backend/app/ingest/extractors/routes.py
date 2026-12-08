from __future__ import annotations

import re
from dataclasses import dataclass, field, replace
from pathlib import PurePosixPath

from tree_sitter import Node, Tree

from app.ingest.syntax import nodes_of_type, text_of

SPRING_MAPPINGS: dict[str, str | None] = {
    "GetMapping": "GET",
    "PostMapping": "POST",
    "PutMapping": "PUT",
    "DeleteMapping": "DELETE",
    "PatchMapping": "PATCH",
    "RequestMapping": None,
}
HTTP_VERBS = ("get", "post", "put", "delete", "patch")
SPRING_METHOD = re.compile(r"\b(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b")
EXPRESS_OBJECT = re.compile(r"(?:app|server|\w*[Rr]outer)")
PREFIX_KEYWORDS = ("prefix", "url_prefix")
MOUNT_METHODS = ("include_router", "register_blueprint")


@dataclass(frozen=True)
class Route:
    method: str
    path: str
    handler: str
    file: str
    line: int
    owner: str = field(default="", compare=False)


@dataclass(frozen=True)
class Mount:
    module: str
    owner: str
    prefix: str


def extract_routes(path: str, language: str | None, tree: Tree | None) -> list[Route]:
    if tree is None:
        return []
    if language == "java":
        return _spring(path, tree.root_node)
    if language == "python":
        return _python(path, tree.root_node)
    if language in ("javascript", "typescript"):
        return _express(path, tree.root_node)
    return []


def _spring(path: str, root: Node) -> list[Route]:
    routes: list[Route] = []
    for cls in nodes_of_type(root, {"class_declaration"}):
        class_name = text_of(cls.child_by_field_name("name"))
        prefixes = [""]
        for annotation in _annotations(cls):
            mapping = _spring_mapping(annotation)
            if mapping:
                prefixes = mapping[1]
        body = cls.child_by_field_name("body")
        for method in body.named_children if body else []:
            if method.type != "method_declaration":
                continue
            handler = f"{class_name}.{text_of(method.child_by_field_name('name'))}"
            for annotation in _annotations(method):
                mapping = _spring_mapping(annotation)
                if mapping is None:
                    continue
                verbs, paths = mapping
                line = annotation.start_point.row + 1
                routes.extend(
                    Route(verb, _join(prefix, route), handler, path, line)
                    for verb in verbs
                    for prefix in prefixes
                    for route in paths
                )
    return routes


def _annotations(node: Node) -> list[Node]:
    modifiers = next((c for c in node.children if c.type == "modifiers"), None)
    if modifiers is None:
        return []
    return [c for c in modifiers.children if c.type in ("annotation", "marker_annotation")]


def _spring_mapping(annotation: Node) -> tuple[list[str], list[str]] | None:
    name = text_of(annotation.child_by_field_name("name")).rsplit(".", 1)[-1]
    if name not in SPRING_MAPPINGS:
        return None
    verb = SPRING_MAPPINGS[name]
    verbs = [verb] if verb else []
    paths: list[str] = []
    arguments = annotation.child_by_field_name("arguments")
    for argument in arguments.named_children if arguments else []:
        if argument.type == "element_value_pair":
            key = text_of(argument.child_by_field_name("key"))
            value = argument.child_by_field_name("value")
            if key in ("value", "path"):
                paths += _java_strings(value)
            elif key == "method":
                verbs += SPRING_METHOD.findall(text_of(value))
        else:
            paths += _java_strings(argument)
    return verbs or ["ANY"], paths or [""]


def _java_strings(node: Node | None) -> list[str]:
    if node is None:
        return []
    return [text_of(s)[1:-1] for s in nodes_of_type(node, {"string_literal"})]


def _python(path: str, root: Node) -> list[Route]:
    routes: list[Route] = []
    prefixes = _router_prefixes(root)
    for decorated in nodes_of_type(root, {"decorated_definition"}):
        definition = decorated.child_by_field_name("definition")
        handler = text_of(definition.child_by_field_name("name")) if definition else ""
        for decorator in decorated.named_children:
            call = decorator.named_children[0] if decorator.type == "decorator" else None
            if call is None or call.type != "call":
                continue
            function = call.child_by_field_name("function")
            arguments = call.child_by_field_name("arguments")
            if function is None or function.type != "attribute" or arguments is None:
                continue
            attribute = text_of(function.child_by_field_name("attribute"))
            if attribute in HTTP_VERBS:
                verbs = [attribute.upper()]
            elif attribute in ("route", "api_route"):
                verbs = [m.upper() for m in _keyword_strings(arguments, "methods")] or ["GET"]
            else:
                continue
            first = arguments.named_children[0] if arguments.named_children else None
            route = _python_string(first)
            if route.startswith("/"):
                line = decorator.start_point.row + 1
                owner = text_of(function.child_by_field_name("object"))
                route = prefixes.get(owner, "") + route
                routes.extend(Route(verb, route, handler, path, line, owner) for verb in verbs)
    return routes


def _router_prefixes(root: Node) -> dict[str, str]:
    prefixes: dict[str, str] = {}
    for assignment in nodes_of_type(root, {"assignment"}):
        left = assignment.child_by_field_name("left")
        right = assignment.child_by_field_name("right")
        arguments = right.child_by_field_name("arguments") if right is not None else None
        if left is not None and arguments is not None:
            prefix = _prefix_argument(arguments)
            if prefix:
                prefixes[text_of(left)] = prefix
    return prefixes


def _prefix_argument(arguments: Node) -> str:
    for keyword in PREFIX_KEYWORDS:
        values = _keyword_strings(arguments, keyword)
        if values and values[0].startswith("/"):
            return values[0].rstrip("/")
    return ""


def extract_mounts(language: str | None, tree: Tree | None) -> list[Mount]:
    if tree is None or language != "python":
        return []
    mounts: list[Mount] = []
    for call in nodes_of_type(tree.root_node, {"call"}):
        function = call.child_by_field_name("function")
        arguments = call.child_by_field_name("arguments")
        if function is None or function.type != "attribute" or arguments is None:
            continue
        if text_of(function.child_by_field_name("attribute")) not in MOUNT_METHODS:
            continue
        target = arguments.named_children[0] if arguments.named_children else None
        prefix = _prefix_argument(arguments)
        if target is None or target.type != "attribute" or not prefix:
            continue
        module = text_of(target.child_by_field_name("object")).rsplit(".", 1)[-1]
        mounts.append(Mount(module, text_of(target.child_by_field_name("attribute")), prefix))
    return mounts


def apply_mounts(routes: list[Route], mounts: list[Mount]) -> list[Route]:
    prefixes = {(m.module, m.owner): m.prefix for m in mounts}
    return [
        replace(r, path=prefix + r.path)
        if (prefix := prefixes.get((PurePosixPath(r.file).stem, r.owner)))
        else r
        for r in routes
    ]


def _python_string(node: Node | None) -> str:
    if node is None or node.type != "string":
        return ""
    return "".join(text_of(c) for c in node.named_children if c.type == "string_content")


def _keyword_strings(arguments: Node, keyword: str) -> list[str]:
    for argument in arguments.named_children:
        if (
            argument.type == "keyword_argument"
            and text_of(argument.child_by_field_name("name")) == keyword
        ):
            value = argument.child_by_field_name("value")
            return [_python_string(s) for s in nodes_of_type(value, {"string"})] if value else []
    return []


def _express(path: str, root: Node) -> list[Route]:
    routes: list[Route] = []
    for call in nodes_of_type(root, {"call_expression"}):
        function = call.child_by_field_name("function")
        arguments = call.child_by_field_name("arguments")
        if function is None or function.type != "member_expression" or arguments is None:
            continue
        verb = text_of(function.child_by_field_name("property"))
        target = text_of(function.child_by_field_name("object"))
        if verb not in (*HTTP_VERBS, "all") or not EXPRESS_OBJECT.fullmatch(target):
            continue
        args = arguments.named_children
        if not args or args[0].type not in ("string", "template_string"):
            continue
        route = text_of(args[0])[1:-1]
        if not route.startswith("/"):
            continue
        named = len(args) > 1 and args[-1].type in ("identifier", "member_expression")
        handler = text_of(args[-1]) if named else "anonymous"
        method = "ANY" if verb == "all" else verb.upper()
        routes.append(Route(method, route, handler, path, call.start_point.row + 1))
    return routes


def _join(prefix: str, route: str) -> str:
    parts = [part.strip("/") for part in (prefix, route) if part.strip("/")]
    return "/" + "/".join(parts)
