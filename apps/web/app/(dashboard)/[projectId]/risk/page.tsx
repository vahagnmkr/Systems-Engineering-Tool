import { RiskShell } from '@/components/modules/risk-shell';

export default async function RiskPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <RiskShell projectId={projectId} />;
}
