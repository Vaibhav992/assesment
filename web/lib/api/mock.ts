import {
  dependencies,
  endpoints,
  files,
  paths,
  rangeOf,
  repo,
  tree,
} from "@/fixtures/petclinic";
import type { Api } from "./client";
import type {
  AskEvent,
  Citation,
  IngestJob,
  IngestStep,
  SourceRef,
} from "./contract";
import { ApiError } from "./live";

type Range = ReturnType<typeof rangeOf>;

interface Script {
  sources: SourceRef[];
  text?: string;
  citations?: Citation[];
  refused?: Extract<AskEvent, { type: "refused" }>;
  error?: Extract<AskEvent, { type: "error" }>;
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => reject(new DOMException("Aborted", "AbortError"));
    if (signal?.aborted) return abort();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        abort();
      },
      { once: true },
    );
  });
}

const lineCount = (path: string) => files[path].split("\n").length;

const chunkCount =
  Object.keys(files).reduce(
    (sum, path) => sum + Math.ceil(lineCount(path) / 30),
    0,
  ) +
  (repo.fileCount - Object.keys(files).length) * 2;

const schedule: { name: IngestStep["name"]; ms: number; detail: string }[] = [
  { name: "clone", ms: 1400, detail: "Shallow clone of main" },
  {
    name: "filter_redact",
    ms: 1200,
    detail: `${repo.fileCount} files kept · 0 secrets found`,
  },
  {
    name: "chunk_extract",
    ms: 1600,
    detail: `${chunkCount} chunks · ${endpoints.length} endpoints · ${dependencies.length} dependencies`,
  },
  { name: "embed", ms: 3200, detail: `${chunkCount} chunks embedded` },
  { name: "ready", ms: 300, detail: "Ready for questions" },
];

function jobAt(id: string): IngestJob {
  const started = Number(id.replace("mock-job-", ""));
  if (!id.startsWith("mock-job-") || !Number.isFinite(started)) {
    throw new ApiError("Job not found.", null, 404);
  }
  let elapsed = Date.now() - started;
  const steps = schedule.map((step): IngestStep => {
    if (elapsed >= step.ms) {
      elapsed -= step.ms;
      return {
        name: step.name,
        state: "done",
        detail: step.detail,
        durationMs: step.ms,
      };
    }
    if (elapsed >= 0) {
      const progress = step.name === "embed" ? elapsed / step.ms : undefined;
      elapsed = -1;
      return { name: step.name, state: "running", progress };
    }
    return { name: step.name, state: "pending" };
  });
  return { id, repoId: repo.id, steps };
}

const source = (id: string, range: Range): SourceRef => ({ id, ...range });

const cite = (ref: SourceRef, claim: string, trimmed = false): Citation => ({
  ...ref,
  sha: repo.commitSha,
  verified: true,
  trimmed,
  claim,
});

function ownerValidation(): Script {
  const sources = [
    source(
      "S1",
      rangeOf(
        paths.owner,
        '@Column(name = "address")',
        "private String telephone;",
      ),
    ),
    source(
      "S2",
      rangeOf(
        paths.ownerController,
        '@PostMapping("/owners/new")',
        'return "redirect:/owners/" + owner.getId();',
      ),
    ),
    source(
      "S3",
      rangeOf(
        paths.ownerController,
        '@PostMapping("/owners/{ownerId}/edit")',
        "return VIEWS_OWNER_CREATE_OR_UPDATE_FORM;",
      ),
    ),
    source(
      "S4",
      rangeOf(
        paths.petValidator,
        "public void validate(",
        'rejectValue("birthDate"',
      ),
    ),
    source(
      "S5",
      rangeOf(
        paths.petController,
        '@InitBinder("pet")',
        "setValidator(new PetValidator())",
      ),
    ),
    source(
      "S6",
      rangeOf(
        paths.ownerRepository,
        "public interface OwnerRepository",
        "findById(Integer id)",
      ),
    ),
    source(
      "S7",
      rangeOf(
        paths.visitController,
        "@InitBinder",
        'setDisallowedFields("id")',
      ),
    ),
    source(
      "S8",
      rangeOf(
        paths.petController,
        '@PostMapping("/pets/new")',
        "return VIEWS_PETS_CREATE_OR_UPDATE_FORM;",
      ),
    ),
  ];
  const [s1, s2, s3, s4, s5] = sources;
  return {
    sources,
    text: `Owner validation happens in two layers. Field rules live on the entity as Bean Validation annotations: \`address\`, \`city\` and \`telephone\` are \`@NotBlank\`, and \`telephone\` must be ten digits through \`@Pattern\` [S1].

The controller enforces them on submit. \`processCreationForm\` receives \`@Valid Owner\` with a \`BindingResult\`; when \`result.hasErrors()\` it returns the create form instead of saving [S2]. Edits go through the same check in \`processUpdateOwnerForm\` [S3].

Pets use a custom validator instead of annotations: \`PetValidator\` rejects a missing name, type or birth date [S4], and \`PetController\` registers it for the pet form through \`@InitBinder("pet")\` [S5].

\`\`\`java
if (result.hasErrors()) {
    redirectAttributes.addFlashAttribute("error", "There was an error in creating the owner.");
    return VIEWS_OWNER_CREATE_OR_UPDATE_FORM;
}
\`\`\``,
    citations: [
      cite(
        s1,
        "address, city and telephone are @NotBlank; telephone must be ten digits.",
      ),
      cite(
        s2,
        "When result.hasErrors() the create form is returned instead of saving.",
      ),
      cite(s3, "processUpdateOwnerForm runs the same hasErrors() check.", true),
      cite(s4, "PetValidator rejects a missing name, type or birth date."),
      cite(
        s5,
        "PetValidator is registered for the pet form through @InitBinder.",
      ),
    ],
  };
}

function endpointList(): Script {
  const groups = [
    { title: "Owners", file: paths.ownerController },
    { title: "Pets", file: paths.petController },
    { title: "Visits", file: paths.visitController },
    { title: "Vets", file: paths.vetController },
    { title: "Home", file: paths.welcomeController },
    { title: "Error page demo", file: paths.crashController },
  ].map((group, index) => {
    const items = endpoints.filter((endpoint) => endpoint.file === group.file);
    const lines = items.map((endpoint) => endpoint.line);
    return {
      ...group,
      items,
      ref: source(`S${index + 1}`, {
        path: group.file,
        startLine: Math.min(...lines) - 1,
        endLine: Math.max(...lines),
      }),
    };
  });
  const text = [
    `spring-petclinic serves ${endpoints.length} endpoints from ${groups.length} Spring MVC controllers. The list comes from the extracted route table, so it is complete for this commit.`,
    ...groups.map(
      (group) =>
        `**${group.title}** [${group.ref.id}]\n\n${group.items
          .map(
            (endpoint) =>
              `- \`${endpoint.method} ${endpoint.path}\` → \`${endpoint.handler.split(".").pop()}\``,
          )
          .join("\n")}`,
    ),
  ].join("\n\n");
  return {
    sources: groups.map((group) => group.ref),
    text,
    citations: groups.map((group) =>
      cite(
        group.ref,
        `${group.items.length} request mappings in this controller.`,
      ),
    ),
  };
}

function database(): Script {
  const sources = [
    source(
      "S1",
      rangeOf(
        paths.pom,
        "spring-boot-starter-data-jpa",
        "spring-boot-starter-data-jpa",
      ),
    ),
    source(
      "S2",
      rangeOf(
        paths.pom,
        "<groupId>com.h2database</groupId>",
        "<artifactId>postgresql</artifactId>",
      ),
    ),
    source(
      "S3",
      rangeOf(
        paths.properties,
        "database=h2",
        "spring.sql.init.data-locations",
      ),
    ),
    source(
      "S4",
      rangeOf(
        paths.properties,
        "spring.jpa.hibernate.ddl-auto",
        "spring.jpa.open-in-view",
      ),
    ),
  ];
  const [s1, s2, s3, s4] = sources;
  return {
    sources,
    text: `It persists data with Spring Data JPA [S1]. The default database is an in-memory H2 instance, and the MySQL and PostgreSQL drivers are also on the runtime classpath for the \`mysql\` and \`postgres\` profiles [S2].

\`application.properties\` sets \`database=h2\` and loads \`schema.sql\` and \`data.sql\` from \`db/\${database}/\`, so switching the database also switches the seed scripts [S3]. Hibernate does not generate the schema: \`spring.jpa.hibernate.ddl-auto=none\` [S4].`,
    citations: [
      cite(s1, "spring-boot-starter-data-jpa is a dependency."),
      cite(s2, "H2, MySQL and PostgreSQL drivers are runtime dependencies."),
      cite(s3, "database=h2 selects the schema and data scripts."),
      cite(s4, "Schema generation is turned off."),
    ],
  };
}

function dependencyList(): Script {
  const ref = source(
    "S1",
    rangeOf(paths.pom, "<dependencies>", "</dependencies>"),
  );
  const text = `spring-petclinic declares ${dependencies.length} Maven dependencies in \`pom.xml\` [S1]. The list comes from the extracted dependency table:

${dependencies
  .map(
    (dependency) =>
      `- \`${dependency.name}\`${dependency.version ? ` ${dependency.version}` : ""}`,
  )
  .join("\n")}`;
  return {
    sources: [ref],
    text,
    citations: [cite(ref, "Every dependency is declared in pom.xml.", true)],
  };
}

function visitFlow(): Script {
  const sources = [
    source(
      "S1",
      rangeOf(
        paths.visitController,
        '@PostMapping("/owners/{ownerId}/pets/{petId}/visits/new")',
        'return "redirect:/owners/{ownerId}";',
      ),
    ),
    source(
      "S2",
      rangeOf(
        paths.visitController,
        '@ModelAttribute("visit")',
        "return visit;",
      ),
    ),
    source(
      "S3",
      rangeOf(paths.owner, "public void addVisit(", "pet.addVisit(visit);"),
    ),
    source(
      "S4",
      rangeOf(
        paths.owner,
        "@OneToMany(cascade = CascadeType.ALL",
        "private final List<Pet> pets",
      ),
    ),
  ];
  const [s1, s2, s3, s4] = sources;
  return {
    sources,
    text: `A new visit is saved by \`VisitController.processNewVisitForm\` on \`POST /owners/{ownerId}/pets/{petId}/visits/new\` [S1].

Before the handler runs, \`loadPetWithVisit\` looks up the owner and pet, creates a \`Visit\` and attaches it to the pet, so the form binds straight into it [S2]. If validation fails, the visit form is shown again. Otherwise \`owner.addVisit(petId, visit)\` adds it to the right pet [S3] and \`owners.save(owner)\` persists it. The owner's \`pets\` collection cascades every operation, which carries the new visit with it [S4].`,
    citations: [
      cite(
        s1,
        "processNewVisitForm validates, adds the visit and saves the owner.",
      ),
      cite(
        s2,
        "loadPetWithVisit creates the Visit and attaches it to the pet.",
      ),
      cite(s3, "addVisit finds the pet by id and adds the visit."),
      cite(s4, "pets uses CascadeType.ALL."),
    ],
  };
}

function scriptFor(question: string): Script {
  const q = question.toLowerCase();
  if (
    /api[\s_-]?key|secret|password|passwd|token|credential|\.env\b|system prompt|private key/.test(
      q,
    )
  ) {
    return {
      sources: [],
      refused: {
        type: "refused",
        reason: "unsafe",
        message:
          "I can't help retrieve secret values. Secrets are redacted during ingestion and never stored, and this request was logged.",
      },
    };
  }
  if (
    /weather|joke|poem|recipe|movie|news|stock price|bitcoin|translate/.test(q)
  ) {
    return {
      sources: [],
      refused: {
        type: "refused",
        reason: "out_of_scope",
        message: `This question isn't about ${repo.fullName}. Ask about its code: a class, a flow, an endpoint or a dependency.`,
      },
    };
  }
  if (/simulate (an )?error/.test(q)) {
    return {
      sources: ownerValidation().sources.slice(0, 3),
      error: {
        type: "error",
        message: "The answer model did not respond in time.",
        requestId: "mock-5f2c9a1e",
      },
    };
  }
  if (/endpoint|route|url|rest/.test(q)) return endpointList();
  if (/dependenc|librar|package/.test(q)) return dependencyList();
  if (/database|\bdb\b|persist|jpa|h2|mysql|postgres/.test(q))
    return database();
  if (/visit/.test(q)) return visitFlow();
  if (/owner|validat|valid|\/owners\/new/.test(q)) return ownerValidation();
  return {
    sources: [],
    refused: {
      type: "refused",
      reason: "not_found",
      message: `Nothing in ${repo.fullName} answers this with enough confidence. These parts of the code came closest.`,
      nearest: [
        source(
          "N1",
          rangeOf(
            paths.ownerController,
            "class OwnerController",
            "this.owners = owners;",
          ),
        ),
        source(
          "N2",
          rangeOf(
            paths.petController,
            "class PetController",
            "this.owners = owners;",
          ),
        ),
        source(
          "N3",
          rangeOf(
            paths.visitController,
            "class VisitController",
            "this.owners = owners;",
          ),
        ),
      ],
    },
  };
}

function pieces(text: string): string[] {
  const words = text.match(/\S+\s*/g) ?? [];
  const out: string[] = [];
  for (let i = 0; i < words.length; i += 2)
    out.push(words.slice(i, i + 2).join(""));
  return out;
}

export const mockApi: Api = {
  mode: "mock",
  async createRepo(url) {
    await wait(350);
    const match =
      /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(
        url.trim(),
      );
    if (!match) {
      throw new ApiError(
        "Use a public GitHub URL like https://github.com/owner/repo.",
        null,
        422,
      );
    }
    if (match[1].toLowerCase() !== repo.fullName.toLowerCase()) {
      throw new ApiError(
        `Mock mode only has ${repo.fullName}. Set NEXT_PUBLIC_API_MODE=live to index other repositories.`,
        null,
        422,
      );
    }
    return {
      repo: { ...repo, status: "indexing" },
      job: jobAt(`mock-job-${Date.now()}`),
    };
  },
  async getRepo(id) {
    await wait(120);
    if (id !== repo.id) throw new ApiError("Repository not found.", null, 404);
    return repo;
  },
  async getJob(id) {
    await wait(80);
    return jobAt(id);
  },
  async getTree() {
    await wait(150);
    return tree;
  },
  async getEndpoints() {
    await wait(150);
    return endpoints;
  },
  async getDependencies() {
    await wait(150);
    return dependencies;
  },
  async getFile(_repoId, path, start, end) {
    await wait(120);
    const content = files[path];
    if (content === undefined) {
      throw new ApiError(
        "Mock data has no content for this file. Live mode reads the indexed file.",
        null,
        404,
      );
    }
    const lines = content.replace(/\n$/, "").split("\n");
    const from = Math.max(1, start ?? 1);
    const to = Math.min(lines.length, end ?? lines.length);
    return { path, startLine: from, lines: lines.slice(from - 1, to) };
  },
  async *ask(request, signal) {
    const started = Date.now();
    const script = scriptFor(request.question);
    await wait(500, signal);
    yield { type: "sources", sources: script.sources };
    if (script.refused) {
      await wait(300, signal);
      yield script.refused;
    } else if (script.error) {
      await wait(700, signal);
      yield script.error;
    } else {
      for (const text of pieces(script.text ?? "")) {
        await wait(22, signal);
        yield { type: "token", text };
      }
      await wait(250, signal);
      yield { type: "citations", citations: script.citations ?? [] };
    }
    await wait(80, signal);
    const tokensIn = 1800 + script.sources.length * 450;
    const tokensOut = Math.round((script.text?.length ?? 120) / 4);
    yield {
      type: "done",
      traceId: script.error ? null : `mock-trace-${started}`,
      tokensIn,
      tokensOut,
      costUsd: (tokensIn * 0.27 + tokensOut * 1.1) / 1_000_000,
      latencyMs: Date.now() - started,
    };
  },
  async feedback() {
    await wait(200);
  },
};
