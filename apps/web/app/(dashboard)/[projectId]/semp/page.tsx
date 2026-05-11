import { SempShell } from '@/components/modules/semp-shell';

export const dynamic = 'force-dynamic';

export default async function SempPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;

  return <SempShell projectId={projectId} />;
}
