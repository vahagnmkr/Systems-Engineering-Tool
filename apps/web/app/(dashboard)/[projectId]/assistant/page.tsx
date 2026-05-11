import { AssistantShell } from '@/components/modules/assistant-shell';

export default async function AssistantPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <AssistantShell projectId={projectId} />;
}
