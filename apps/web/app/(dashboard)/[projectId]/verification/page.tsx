import { VerificationShell } from '@/components/modules/verification-shell';

export default async function VerificationPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <VerificationShell projectId={projectId} />;
}
