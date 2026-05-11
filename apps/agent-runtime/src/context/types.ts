export type RequirementProjectContext = {
  projectId: string;
  requirementId: string;
  project: {
    goals: string | null;
    objectives: string | null;
  };
  traceability: {
    linkedArchitectureCount: number;
    linkedRiskCount: number;
    linkedTestCaseCount: number;
  };
  setSignals: {
    duplicateCandidateIds: string[];
    contradictionCandidateIds: string[];
    scopeAlert: boolean;
    allocationAlert: boolean;
    verificationGap: boolean;
  } | null;
  recentEvents: Array<{
    eventType: string;
    summary: string;
    createdAt: string;
  }>;
};

export type ProjectContext = {
  projectId: string;
  project: {
    id: string;
    name: string;
    status: string;
    goals: string | null;
    objectives: string | null;
  };
  requirements: {
    total: number;
    analyzedCount: number;
    lowScoreCount: number;
    readyForReviewCount: number;
    recent: Array<{
      id: string;
      text: string;
      score: number | null;
      lifecycleState: string;
      category: string | null;
      traceability: {
        architectureCount: number;
        riskCount: number;
        testCaseCount: number;
      };
    }>;
  };
  artifacts: {
    architectureCount: number;
    testCaseCount: number;
    riskCount: number;
    documentCount: number;
    recentDocumentChunks: Array<{
      id: string;
      documentId: string;
      contentPreview: string;
    }>;
  };
  recentEvents: Array<{
    eventType: string;
    summary: string;
    createdAt: string;
  }>;
  runtimeState: {
    currentObjective: string | null;
    blockers: string[];
    nextMoves: string[];
  } | null;
  compactionSummary: {
    pendingWork: string[];
    blockers: string[];
    keyEntities: string[];
  } | null;
  setAnalysis: {
    duplicateSignalCount: number;
    contradictionSignalCount: number;
    verificationGapCount: number;
  } | null;
};
