from __future__ import annotations

import json
import re
import tomllib
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Any

XML_COMMENT = re.compile(r"<!--.*?-->", re.S)
MAVEN_DEPENDENCY = re.compile(r"<dependency>(.*?)</dependency>", re.S)
GRADLE_DEPENDENCY = re.compile(
    r"""^\s*(\w+)\s*\(?\s*['"]([^'":\s]+):([^'":\s]+)(?::([^'"\s]+))?['"]""", re.M
)
REQUIREMENT = re.compile(r"^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*([^;#]*)")
NPM_SECTIONS = (
    ("dependencies", "runtime"),
    ("devDependencies", "dev"),
    ("peerDependencies", "peer"),
    ("optionalDependencies", "optional"),
)


@dataclass(frozen=True)
class Dependency:
    ecosystem: str
    name: str
    version: str | None
    scope: str | None
    file: str


def extract_dependencies(path: str, text: str) -> list[Dependency]:
    name = PurePosixPath(path).name
    try:
        if name == "pom.xml":
            return _maven(path, text)
        if name in ("build.gradle", "build.gradle.kts"):
            return _gradle(path, text)
        if name == "package.json":
            return _npm(path, text)
        if name == "pyproject.toml":
            return _pyproject(path, text)
        if name.startswith("requirements") and name.endswith(".txt"):
            return _requirements(path, text)
        if name == "go.mod":
            return _go(path, text)
    except (ValueError, TypeError, AttributeError):
        return []
    return []


def _maven(path: str, text: str) -> list[Dependency]:
    deps = []
    for block in MAVEN_DEPENDENCY.findall(XML_COMMENT.sub("", text)):
        group, artifact = _tag(block, "groupId"), _tag(block, "artifactId")
        if group and artifact:
            version, scope = _tag(block, "version"), _tag(block, "scope")
            deps.append(Dependency("maven", f"{group}:{artifact}", version, scope, path))
    return deps


def _tag(block: str, tag: str) -> str | None:
    match = re.search(rf"<{tag}>\s*([^<]*?)\s*</{tag}>", block)
    return match.group(1) if match else None


def _gradle(path: str, text: str) -> list[Dependency]:
    return [
        Dependency("maven", f"{group}:{artifact}", version or None, scope, path)
        for scope, group, artifact, version in GRADLE_DEPENDENCY.findall(text)
    ]


def _npm(path: str, text: str) -> list[Dependency]:
    data = json.loads(text)
    deps = []
    for key, scope in NPM_SECTIONS:
        section = data.get(key) if isinstance(data, dict) else None
        if isinstance(section, dict):
            deps += [Dependency("npm", n, str(v), scope, path) for n, v in section.items()]
    return deps


def _requirement(spec: str, scope: str | None, path: str) -> Dependency | None:
    match = REQUIREMENT.match(spec)
    if not match:
        return None
    return Dependency("pypi", match.group(1), match.group(2).strip() or None, scope, path)


def _requirements(path: str, text: str) -> list[Dependency]:
    deps = []
    for line in text.splitlines():
        if line.strip().startswith(("#", "-")):
            continue
        dep = _requirement(line, None, path)
        if dep:
            deps.append(dep)
    return deps


def _pyproject(path: str, text: str) -> list[Dependency]:
    data: dict[str, Any] = tomllib.loads(text)
    project = data.get("project", {})
    specs = [(spec, "runtime") for spec in project.get("dependencies", [])]
    for group, items in {
        **project.get("optional-dependencies", {}),
        **data.get("dependency-groups", {}),
    }.items():
        specs += [(spec, group) for spec in items if isinstance(spec, str)]
    deps = [dep for spec, scope in specs if (dep := _requirement(spec, scope, path))]
    poetry = data.get("tool", {}).get("poetry", {}).get("dependencies", {})
    deps += [
        Dependency("pypi", name, version if isinstance(version, str) else None, "runtime", path)
        for name, version in poetry.items()
        if name != "python"
    ]
    return deps


def _go(path: str, text: str) -> list[Dependency]:
    deps = []
    in_block = False
    for raw in text.splitlines():
        line = raw.strip()
        if line.startswith("require ("):
            in_block = True
            continue
        if in_block and line.startswith(")"):
            in_block = False
            continue
        if line.startswith("require "):
            line = line.removeprefix("require ").strip()
        elif not in_block:
            continue
        parts = line.split()
        if len(parts) >= 2:
            scope = "indirect" if "// indirect" in line else None
            deps.append(Dependency("go", parts[0], parts[1], scope, path))
    return deps
