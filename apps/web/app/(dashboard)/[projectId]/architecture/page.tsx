import { ArchitectureShell } from '@/components/modules/architecture-shell';

export const dynamic = 'force-dynamic';

export default async function ArchitecturePage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ architectureId?: string | string[] }>;
}) {
  const { projectId } = await params;
  const resolvedSearchParams = await searchParams;
  const initialArchitectureId = Array.isArray(resolvedSearchParams.architectureId)
    ? resolvedSearchParams.architectureId[0] ?? null
    : resolvedSearchParams.architectureId ?? null;

  return <ArchitectureShell projectId={projectId} initialArchitectureId={initialArchitectureId} />;
}
