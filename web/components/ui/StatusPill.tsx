import type { RepoStatus } from "@/lib/api/contract";

const labels: Record<RepoStatus, string> = {
  indexed: "Indexed",
  indexing: "Indexing",
  stale: "Stale",
  failed: "Failed",
};

const dots: Record<RepoStatus, string> = {
  indexed: "bg-ok",
  indexing: "bg-acc",
  stale: "bg-warn",
  failed: "bg-err",
};

export function StatusPill({
  status,
  fileCount,
}: {
  status: RepoStatus;
  fileCount?: number;
}) {
  const files =
    status === "indexed" && fileCount !== undefined
      ? ` · ${fileCount.toLocaleString("en-US")} ${fileCount === 1 ? "file" : "files"}`
      : "";

  return (
    <span
      role="status"
      className="inline-flex h-5.5 shrink-0 items-center gap-1.5 rounded-full border border-line px-2 text-meta whitespace-nowrap text-fg2 tabular-nums"
    >
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full ${dots[status]}`}
      />
      {labels[status]}
      {files}
    </span>
  );
}
