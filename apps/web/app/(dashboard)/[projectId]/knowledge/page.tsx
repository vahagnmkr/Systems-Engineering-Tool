import { KnowledgeShell } from '@/components/modules/knowledge-shell';

export default async function KnowledgePage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <KnowledgeShell projectId={projectId} />;
}
