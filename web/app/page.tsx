import { IngestPanel } from "@/components/ingest/IngestPanel";
import { Workspace } from "@/components/workspace/Workspace";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const single = (value: string | string[] | undefined) =>
  typeof value === "string" && value ? value : undefined;

export default async function Home({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const repo = single(params.repo);
  const job = single(params.job);
  if (repo && !job) return <Workspace key={repo} repoId={repo} />;
  return <IngestPanel key={job ?? "new"} jobId={job} repoId={repo} />;
}
