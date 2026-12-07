"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api/client";
import type {
  IngestJob,
  IngestStep,
  IngestStepName,
  Repo,
} from "@/lib/api/contract";
import { Button, buttonClass } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusPill } from "@/components/ui/StatusPill";
import {
  ArrowRightIcon,
  CheckCircleIcon,
  CircleIcon,
  ErrorIcon,
  RepoIcon,
  RetryIcon,
  RunningIcon,
} from "@/components/ui/icons";
import { PlainHeader } from "@/components/workspace/TopBar";

const demoUrl = "https://github.com/spring-projects/spring-petclinic";
const githubUrl = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+?(\.git)?\/?$/;

const labels: Record<IngestStepName, string> = {
  clone: "Cloning",
  filter_redact: "Filtering and redacting",
  chunk_extract: "AST chunking and extraction",
  embed: "Embedding",
  ready: "Ready",
};

const stateWords: Record<IngestStep["state"], string> = {
  pending: "waiting",
  running: "in progress",
  done: "done",
  failed: "failed",
};

const placeholderSteps: IngestStep[] = (
  Object.keys(labels) as IngestStepName[]
).map((name) => ({ name, state: "pending" }));

function workspaceHref(repoId: string) {
  return `/?repo=${encodeURIComponent(repoId)}`;
}

function jobHref(repoId: string, jobId: string) {
  return `/?repo=${encodeURIComponent(repoId)}&job=${encodeURIComponent(jobId)}`;
}

function nextHref(repo: Repo, job: IngestJob) {
  return job.steps.every((step) => step.state === "done")
    ? workspaceHref(repo.id)
    : jobHref(repo.id, job.id);
}

function IndexForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function submit(value: string) {
    const clean = value.trim();
    if (!githubUrl.test(clean)) {
      setError(
        "Enter a public GitHub repository URL, like https://github.com/owner/repo.",
      );
      input.current?.focus();
      return;
    }
    setError(null);
    setPending(true);
    try {
      const { repo, job } = await api.createRepo(clean);
      router.push(nextHref(repo, job));
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Indexing could not start.",
      );
      setPending(false);
      input.current?.focus();
    }
  }

  return (
    <>
      <h1 className="text-title font-semibold text-fg">
        Index a GitHub repository
      </h1>
      <p className="mt-3 text-prose text-fg2">
        CodeAtlas clones a public repository, strips secrets, splits the code
        along syntax boundaries and embeds it. Then you can ask how it works and
        get answers that cite exact files and lines.
      </p>

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit(url);
        }}
        className="mt-8"
      >
        <label htmlFor="repo-url" className="text-control font-medium text-fg2">
          Repository URL
        </label>
        <div className="mt-1.5 flex gap-2 max-[599px]:flex-col">
          <input
            id="repo-url"
            ref={input}
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              if (error) setError(null);
            }}
            placeholder="https://github.com/owner/repo"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "repo-url-error" : "repo-url-hint"}
            className={`h-9 min-w-0 flex-1 rounded-md border bg-pane px-3 font-mono text-ui text-fg transition-colors duration-150 ease-out outline-none focus-visible:border-acc ${
              error ? "border-err" : "border-line2 hover:border-fg3"
            }`}
          />
          <Button type="submit" variant="primary" size="lg" disabled={pending}>
            {pending ? "Starting…" : "Index repository"}
          </Button>
        </div>
        {error ? (
          <p
            id="repo-url-error"
            role="alert"
            className="mt-2 flex items-start gap-1.5 text-control text-err"
          >
            <ErrorIcon size={14} className="mt-px" />
            {error}
          </p>
        ) : (
          <p id="repo-url-hint" className="mt-2 text-control text-fg3">
            Public repositories on github.com only.
          </p>
        )}
      </form>

      <div className="mt-10 border-t border-line pt-6">
        <p className="text-control text-fg2">
          Or start with the demo repository
        </p>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setUrl(demoUrl);
            void submit(demoUrl);
          }}
          className="group mt-2.5 flex w-full cursor-pointer items-center gap-3 rounded-md border border-line bg-pane px-3 py-2.5 text-left transition-colors duration-150 ease-out hover:border-fg3 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RepoIcon className="text-fg3" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-mono text-ui text-fg">
              spring-projects/spring-petclinic
            </span>
            <span className="block text-control text-fg3">
              Spring Boot sample app · Java · Maven
            </span>
          </span>
          <ArrowRightIcon className="text-fg3 transition-colors duration-150 ease-out group-hover:text-fg" />
        </button>
        {api.mode === "mock" && (
          <p className="mt-3 text-control text-fg3">
            Mock mode only knows this repository. Set{" "}
            <code className="font-mono text-fg2">
              NEXT_PUBLIC_API_MODE=live
            </code>{" "}
            to index others through the backend.
          </p>
        )}
      </div>
    </>
  );
}

function StepIcon({ state }: { state: IngestStep["state"] }) {
  if (state === "done")
    return <CheckCircleIcon size={16} className="text-ok" />;
  if (state === "running")
    return <RunningIcon size={16} className="text-acc" />;
  if (state === "failed") return <ErrorIcon size={16} className="text-err" />;
  return <CircleIcon size={16} className="text-line2" />;
}

function StepRow({ step }: { step: IngestStep }) {
  const percent =
    step.progress === undefined
      ? null
      : Math.round(Math.min(1, step.progress) * 100);
  return (
    <li
      aria-current={step.state === "running" ? "step" : undefined}
      className="flex gap-3 border-b border-line py-3 last:border-b-0"
    >
      <span className="mt-0.5">
        <StepIcon state={step.state} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p
            className={`text-ui font-medium ${step.state === "pending" ? "text-fg3" : "text-fg"}`}
          >
            {labels[step.name]}
            <span className="sr-only">, {stateWords[step.state]}</span>
          </p>
          {step.durationMs !== undefined && (
            <span className="font-mono text-meta text-fg3 tabular-nums">
              {(step.durationMs / 1000).toFixed(1)} s
            </span>
          )}
          {step.state === "running" && percent !== null && (
            <span className="font-mono text-meta text-fg2 tabular-nums">
              {percent}%
            </span>
          )}
        </div>
        {step.detail && (
          <p className="mt-0.5 text-control text-fg2">{step.detail}</p>
        )}
        {step.state === "running" && percent !== null && (
          <div
            role="progressbar"
            aria-label={`${labels[step.name]} progress`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="mt-2 h-1 overflow-hidden rounded-full bg-raised"
          >
            <div
              className="h-full rounded-full bg-acc transition-[width] duration-200 ease-out"
              style={{ width: `${percent}%` }}
            />
          </div>
        )}
      </div>
    </li>
  );
}

function Progress({ jobId, repoId }: { jobId: string; repoId?: string }) {
  const router = useRouter();
  const [job, setJob] = useState<IngestJob | null>(null);
  const [repo, setRepo] = useState<Repo | null>(null);
  const [counts, setCounts] = useState<{
    endpoints: number | null;
    dependencies: number | null;
  } | null>(null);
  const [lost, setLost] = useState(false);
  const [gone, setGone] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const openLink = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (!repoId) return;
    let live = true;
    api.getRepo(repoId).then(
      (value) => live && setRepo(value),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [repoId]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const interval = api.mode === "mock" ? 400 : 1500;
    const poll = async () => {
      try {
        const next = await api.getJob(jobId);
        if (!live) return;
        setJob(next);
        setLost(false);
        const finished = next.steps.every((step) => step.state === "done");
        const failed =
          next.error || next.steps.some((step) => step.state === "failed");
        if (!finished && !failed) timer = setTimeout(poll, interval);
      } catch (failure) {
        if (!live) return;
        if (failure instanceof ApiError && failure.status === 404) {
          setGone("This indexing job no longer exists. Start a new one.");
          return;
        }
        setLost(true);
        timer = setTimeout(poll, interval * 2);
      }
    };
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [jobId]);

  const steps = job?.steps ?? placeholderSteps;
  const finished = Boolean(job) && steps.every((step) => step.state === "done");
  const failedStep = steps.find((step) => step.state === "failed");
  const failed = Boolean(job?.error || failedStep);
  const readyRepoId = finished ? job?.repoId : undefined;
  const running = steps.find((step) => step.state === "running");

  useEffect(() => {
    if (!readyRepoId) return;
    let live = true;
    Promise.all([
      api.getRepo(readyRepoId).catch(() => null),
      api.getEndpoints(readyRepoId).catch(() => null),
      api.getDependencies(readyRepoId).catch(() => null),
    ]).then(([nextRepo, endpoints, dependencies]) => {
      if (!live) return;
      if (nextRepo) setRepo(nextRepo);
      setCounts({
        endpoints: endpoints?.length ?? null,
        dependencies: dependencies?.length ?? null,
      });
      openLink.current?.focus();
    });
    return () => {
      live = false;
    };
  }, [readyRepoId]);

  async function retry() {
    if (!repo) return;
    setRetrying(true);
    setRetryError(null);
    try {
      const { repo: nextRepo, job: nextJob } = await api.createRepo(repo.url);
      router.replace(nextHref(nextRepo, nextJob));
    } catch (failure) {
      setRetryError(
        failure instanceof Error
          ? failure.message
          : "Indexing could not restart.",
      );
      setRetrying(false);
    }
  }

  if (gone) {
    return (
      <>
        <h1 className="text-title font-semibold text-fg">
          Indexing job not found
        </h1>
        <p className="mt-3 text-prose text-fg2">{gone}</p>
        <Link href="/" className={buttonClass("primary", "lg", "mt-6")}>
          Index a repository
        </Link>
      </>
    );
  }

  const name = repo?.fullName ?? job?.repoId ?? repoId ?? "repository";
  const facts = [
    { label: "Files", value: finished && repo ? repo.fileCount : null },
    { label: "Endpoints", value: counts?.endpoints ?? null },
    { label: "Dependencies", value: counts?.dependencies ?? null },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="min-w-0 text-title font-semibold break-words text-fg">
          {finished ? "Indexed " : failed ? "Couldn't index " : "Indexing "}
          <span className="font-mono text-[0.85em] font-medium">{name}</span>
        </h1>
        <StatusPill
          status={finished ? "indexed" : failed ? "failed" : "indexing"}
          fileCount={finished ? repo?.fileCount : undefined}
        />
      </div>
      <p className="mt-3 text-prose text-fg2">
        {finished
          ? "Every step finished. The workspace is ready for questions."
          : failed
            ? "One of the indexing steps failed, so the repository can't be queried yet."
            : "This usually takes under a minute for a small repository. You can keep this page open; it updates by itself."}
      </p>

      <ol aria-label="Indexing steps" className="mt-8 border-y border-line">
        {steps.map((step) => (
          <StepRow key={step.name} step={step} />
        ))}
      </ol>
      <p className="sr-only" aria-live="polite">
        {finished
          ? "Indexing finished"
          : failed
            ? "Indexing failed"
            : running
              ? `${labels[running.name]}`
              : ""}
      </p>
      {lost && (
        <p role="status" className="mt-3 text-control text-warn">
          Lost contact with the API. Retrying…
        </p>
      )}

      {failed ? (
        <div
          role="alert"
          className="mt-6 flex gap-3 rounded-md border border-line bg-pane p-4"
        >
          <ErrorIcon className="mt-0.5 text-err" />
          <div className="min-w-0 flex-1">
            <p className="text-ui font-medium text-fg">
              Indexing failed
              {failedStep
                ? ` while ${labels[failedStep.name].toLowerCase()}`
                : ""}
            </p>
            <p className="mt-1 text-prose text-fg2">
              {job?.error ??
                failedStep?.detail ??
                "The job stopped without a reason."}
            </p>
            <p className="mt-2 text-control text-fg3">
              Check that the repository is public and not too large, then try
              again.
            </p>
            {retryError && (
              <p className="mt-2 text-control text-err">{retryError}</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {repo && (
                <Button onClick={() => void retry()} disabled={retrying}>
                  <RetryIcon />
                  {retrying ? "Restarting…" : "Try again"}
                </Button>
              )}
              <Link href="/" className={buttonClass()}>
                Use another repository
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <>
          <section aria-label="Repository overview" className="mt-8">
            <dl className="flex flex-wrap gap-x-10 gap-y-3">
              {facts.map((fact) => (
                <div key={fact.label}>
                  <dt className="text-meta text-fg3">{fact.label}</dt>
                  <dd className="mt-0.5 font-mono text-ui text-fg tabular-nums">
                    {fact.value === null ? (
                      finished && counts ? (
                        "—"
                      ) : (
                        <Skeleton className="mt-1.5 h-3.5 w-12" />
                      )
                    ) : (
                      fact.value.toLocaleString("en-US")
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          {finished && job && (
            <Link
              ref={openLink}
              href={workspaceHref(job.repoId)}
              className={buttonClass("primary", "lg", "mt-8")}
            >
              Open workspace
              <ArrowRightIcon />
            </Link>
          )}
        </>
      )}
    </>
  );
}

export function IngestPanel({
  jobId,
  repoId,
}: {
  jobId?: string;
  repoId?: string;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PlainHeader />
      <main className="mx-auto w-full max-w-[640px] px-6 pt-[12vh] pb-16 max-[599px]:px-4 max-[599px]:pt-10">
        {jobId ? <Progress jobId={jobId} repoId={repoId} /> : <IndexForm />}
      </main>
    </div>
  );
}
