from __future__ import annotations

import pytest

from app.ingest.extractors.dependencies import extract_dependencies
from app.ingest.extractors.routes import extract_routes
from app.ingest.filters import language_of
from app.ingest.syntax import parse

SPRING = """
@Controller
@RequestMapping("/owners/{ownerId}")
class PetController {
    @GetMapping("/pets/new")
    public String initCreationForm(Owner owner) { return VIEW; }

    @PostMapping(value = "/pets/new", produces = "text/html")
    public String processCreationForm(Owner owner) { return VIEW; }

    @RequestMapping(path = "/pets/{petId}", method = RequestMethod.DELETE)
    public void deletePet() {}

    private void helper() {}
}
"""

PYTHON = """
@router.get("/items/{item_id}")
async def read_item(item_id: int): ...

@app.route("/login", methods=["GET", "POST"])
def login(): ...

@mock.patch("app.client")
def test_client(client): ...
"""

EXPRESS = """
router.get('/users', auth, listUsers);
app.post(`/login`, (req, res) => res.send(1));
axios.get('/api/users');
"""


@pytest.mark.parametrize(
    ("path", "source", "expected"),
    [
        (
            "src/PetController.java",
            SPRING,
            {
                ("GET", "/owners/{ownerId}/pets/new", "PetController.initCreationForm", 5),
                ("POST", "/owners/{ownerId}/pets/new", "PetController.processCreationForm", 8),
                ("DELETE", "/owners/{ownerId}/pets/{petId}", "PetController.deletePet", 11),
            },
        ),
        (
            "app/api.py",
            PYTHON,
            {
                ("GET", "/items/{item_id}", "read_item", 2),
                ("GET", "/login", "login", 5),
                ("POST", "/login", "login", 5),
            },
        ),
        (
            "src/server.js",
            EXPRESS,
            {("GET", "/users", "listUsers", 2), ("POST", "/login", "anonymous", 3)},
        ),
    ],
)
def test_extracts_routes(path: str, source: str, expected: set[tuple[str, str, str, int]]) -> None:
    language = language_of(path)
    routes = extract_routes(path, language, parse(path, language, source))
    assert {(r.method, r.path, r.handler, r.line) for r in routes} == expected
    assert {r.file for r in routes} == {path}


@pytest.mark.parametrize(
    ("path", "source", "expected"),
    [
        (
            "pom.xml",
            "<dependencies><dependency><groupId>org.springframework.boot</groupId>"
            "<artifactId>spring-boot-starter-web</artifactId></dependency>"
            "<!-- <dependency><groupId>x</groupId><artifactId>old</artifactId></dependency> -->"
            "<dependency><groupId>com.h2database</groupId><artifactId>h2</artifactId>"
            "<version>2.2.224</version><scope>runtime</scope></dependency></dependencies>",
            {
                ("org.springframework.boot:spring-boot-starter-web", None, None),
                ("com.h2database:h2", "2.2.224", "runtime"),
            },
        ),
        (
            "build.gradle",
            "dependencies {\n  implementation 'org.springframework.boot:spring-boot-starter'\n"
            '  testImplementation("org.junit.jupiter:junit-jupiter:5.11.0")\n}\n',
            {
                ("org.springframework.boot:spring-boot-starter", None, "implementation"),
                ("org.junit.jupiter:junit-jupiter", "5.11.0", "testImplementation"),
            },
        ),
        (
            "web/package.json",
            '{"dependencies": {"express": "^4.19.0"}, "devDependencies": {"jest": "29.7.0"}}',
            {("express", "^4.19.0", "runtime"), ("jest", "29.7.0", "dev")},
        ),
        (
            "requirements.txt",
            "# web\nfastapi>=0.115\nuvicorn[standard]==0.30.1 ; python_version>'3.8'\n-r dev.txt\n",
            {("fastapi", ">=0.115", None), ("uvicorn", "==0.30.1", None)},
        ),
        (
            "pyproject.toml",
            '[project]\ndependencies = ["httpx>=0.27"]\n[dependency-groups]\ndev = ["pytest"]\n',
            {("httpx", ">=0.27", "runtime"), ("pytest", None, "dev")},
        ),
        (
            "go.mod",
            "module example.com/app\n\ngo 1.22\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.10.0\n"
            "\tgolang.org/x/net v0.25.0 // indirect\n)\n",
            {
                ("github.com/gin-gonic/gin", "v1.10.0", None),
                ("golang.org/x/net", "v0.25.0", "indirect"),
            },
        ),
        ("package.json", "{not json", set()),
    ],
)
def test_extracts_dependencies(
    path: str, source: str, expected: set[tuple[str, str | None, str | None]]
) -> None:
    found = extract_dependencies(path, source)
    assert {(d.name, d.version, d.scope) for d in found} == expected
