import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { CitationPill } from "@/components/ui/CitationPill";
import { IconButton } from "@/components/ui/IconButton";
import { Kbd } from "@/components/ui/Kbd";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusPill } from "@/components/ui/StatusPill";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { ArrowRightIcon, CopyIcon } from "@/components/ui/icons";

const ownerPath = "src/main/java/org/springframework/samples/petclinic/owner/";

const sources = {
  owner: {
    id: "S2",
    path: `${ownerPath}Owner.java`,
    startLine: 52,
    endLine: 63,
  },
  controller: {
    id: "S1",
    path: `${ownerPath}OwnerController.java`,
    startLine: 72,
    endLine: 83,
  },
  validator: {
    id: "S3",
    path: `${ownerPath}PetValidator.java`,
    startLine: 40,
    endLine: 58,
  },
  binder: {
    id: "S4",
    path: `${ownerPath}PetController.java`,
    startLine: 71,
    endLine: 71,
  },
};

export default function ComponentsPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="flex min-h-dvh flex-col bg-bg">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-line bg-pane px-4">
        <h1 className="text-ui font-semibold tracking-[-0.02em]">Components</h1>
        <ThemeToggle />
      </header>
      <div className="grid flex-1 lg:grid-cols-2">
        <Sheet theme="dark" />
        <Sheet theme="light" />
      </div>
    </main>
  );
}

function Sheet({ theme }: { theme: "dark" | "light" }) {
  return (
    <section
      data-theme={theme}
      aria-label={theme === "dark" ? "Dark theme" : "Light theme"}
      className="flex flex-col gap-10 bg-bg px-8 py-10 text-fg"
    >
      <Group title="Buttons">
        <Button variant="primary">
          Ask
          <ArrowRightIcon />
        </Button>
        <Button>Sources (8)</Button>
        <Button disabled>Disabled</Button>
        <IconButton label="Copy code">
          <CopyIcon />
        </IconButton>
      </Group>

      <Group title="Keys">
        <Kbd>⌘K</Kbd>
        <Kbd>Ctrl K</Kbd>
        <Kbd>Enter</Kbd>
        <Kbd>Esc</Kbd>
      </Group>

      <Group title="Repository status">
        <StatusPill status="indexed" fileCount={142} />
        <StatusPill status="indexing" />
        <StatusPill status="stale" />
        <StatusPill status="failed" />
      </Group>

      <Group title="Citations">
        <p className="max-w-[65ch] text-prose text-fg">
          Field rules live on the entity as Bean Validation annotations
          <CitationPill source={sources.owner} />. The controller returns the
          create form when the binding has errors
          <CitationPill source={sources.controller} selected />. The pet
          validator rejects a missing name
          <CitationPill source={sources.validator} state="trimmed" /> and is
          registered through an init binder
          <CitationPill source={sources.binder} state="streaming" />. A claim
          the verifier could not match keeps its pill but says so
          <CitationPill source={sources.binder} state="unverified" />.
        </p>
      </Group>

      <Group title="Loading">
        <div className="flex w-full max-w-[65ch] flex-col gap-2.5">
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-11/12" />
          <Skeleton className="h-3.5 w-3/5" />
          <Skeleton className="h-5 w-32" />
        </div>
      </Group>
    </section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-control font-semibold text-fg2">{title}</h2>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
