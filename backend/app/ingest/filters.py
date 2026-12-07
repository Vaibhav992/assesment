from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path, PurePosixPath

from app.config import settings
from app.ingest.clone import git

SYMLINK_MODE = "120000"
SUBMODULE_MODE = "160000"
MAX_LINE_CHARS = 5000

SKIP_DIRS = frozenset(
    {
        "node_modules",
        "bower_components",
        "jspm_packages",
        "vendor",
        "third_party",
        "dist",
        "build",
        "target",
        "coverage",
        "__pycache__",
        ".venv",
        "venv",
        ".tox",
        ".next",
        ".nuxt",
        ".svelte-kit",
        ".gradle",
        ".mvn",
        ".idea",
        ".terraform",
        "Pods",
        "Carthage",
        "site-packages",
    }
)

LOCKFILES = frozenset(
    {
        "package-lock.json",
        "npm-shrinkwrap.json",
        "yarn.lock",
        "pnpm-lock.yaml",
        "bun.lockb",
        "poetry.lock",
        "pipfile.lock",
        "uv.lock",
        "pdm.lock",
        "cargo.lock",
        "composer.lock",
        "gemfile.lock",
        "go.sum",
        "gradle.lockfile",
        "mix.lock",
        "pubspec.lock",
        "packages.lock.json",
    }
)

MINIFIED_SUFFIXES = (".min.js", ".min.mjs", ".min.css", ".map")

BINARY_EXTENSIONS = frozenset(
    {
        ".png",
        ".jpg",
        ".jpeg",
        ".gif",
        ".bmp",
        ".ico",
        ".webp",
        ".tiff",
        ".psd",
        ".svgz",
        ".pdf",
        ".doc",
        ".docx",
        ".xls",
        ".xlsx",
        ".ppt",
        ".pptx",
        ".zip",
        ".tar",
        ".gz",
        ".tgz",
        ".bz2",
        ".xz",
        ".7z",
        ".rar",
        ".jar",
        ".war",
        ".ear",
        ".class",
        ".pyc",
        ".pyo",
        ".so",
        ".dll",
        ".dylib",
        ".exe",
        ".bin",
        ".o",
        ".a",
        ".lib",
        ".wasm",
        ".woff",
        ".woff2",
        ".ttf",
        ".otf",
        ".eot",
        ".mp3",
        ".mp4",
        ".wav",
        ".ogg",
        ".mov",
        ".avi",
        ".webm",
        ".db",
        ".sqlite",
        ".sqlite3",
        ".parquet",
        ".pkl",
        ".npy",
        ".onnx",
        ".pt",
        ".h5",
    }
)

LANGUAGES = {
    ".py": "python",
    ".java": "java",
    ".kt": "kotlin",
    ".kts": "kotlin",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".go": "go",
    ".rb": "ruby",
    ".rs": "rust",
    ".php": "php",
    ".cs": "csharp",
    ".c": "c",
    ".h": "c",
    ".cpp": "cpp",
    ".hpp": "cpp",
    ".swift": "swift",
    ".scala": "scala",
    ".sql": "sql",
    ".sh": "shell",
    ".html": "html",
    ".css": "css",
    ".scss": "css",
    ".md": "markdown",
    ".json": "json",
    ".yml": "yaml",
    ".yaml": "yaml",
    ".xml": "xml",
    ".toml": "toml",
    ".properties": "properties",
    ".gradle": "gradle",
}


class SkipFile(Exception):
    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class TrackedFile:
    path: str
    mode: str
    blob_sha: str


def tracked_files(root: Path) -> list[TrackedFile]:
    files: list[TrackedFile] = []
    for entry in git("ls-files", "--stage", "-z", cwd=root).split("\0"):
        if not entry:
            continue
        meta, path = entry.split("\t", 1)
        mode, blob_sha, _stage = meta.split(" ")
        files.append(TrackedFile(path=path, mode=mode, blob_sha=blob_sha))
    return files


def skip_reason(path: str, mode: str = "100644") -> str | None:
    if mode == SYMLINK_MODE:
        return "symlink"
    if mode == SUBMODULE_MODE:
        return "submodule"
    parts = PurePosixPath(path).parts
    if any(part in SKIP_DIRS for part in parts[:-1]):
        return "vendored_or_build"
    name = parts[-1].lower()
    if name in LOCKFILES:
        return "lockfile"
    if name.endswith(MINIFIED_SUFFIXES):
        return "minified"
    if PurePosixPath(name).suffix in BINARY_EXTENSIONS:
        return "binary"
    return None


def read_source(root: Path, path: str) -> str:
    full = root / path
    if full.is_symlink():
        raise SkipFile("symlink")
    if not full.resolve().is_relative_to(root.resolve()):
        raise SkipFile("outside_repo")
    if not full.is_file():
        raise SkipFile("missing")
    if full.stat().st_size > settings.max_file_bytes:
        raise SkipFile("too_large")
    data = full.read_bytes()
    if b"\0" in data[:8192]:
        raise SkipFile("binary")
    text = data.decode("utf-8", errors="replace")
    if any(len(line) > MAX_LINE_CHARS for line in text.splitlines()):
        raise SkipFile("minified")
    return text


def language_of(path: str) -> str | None:
    name = PurePosixPath(path)
    if name.name == "Dockerfile":
        return "dockerfile"
    return LANGUAGES.get(name.suffix.lower())
