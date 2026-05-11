export type SempInputFieldDefinition = {
  key: string;
  label: string;
  kind: 'text' | 'textarea';
  placeholder?: string;
  helpText?: string;
  required?: boolean;
};

export type SempGuidedInputProfileDefinition = {
  slug: string;
  label: string;
  description: string;
  groups: Array<{
    key: string;
    title: string;
    description?: string;
    fields: SempInputFieldDefinition[];
  }>;
};

export const guidedSempInputProfiles: SempGuidedInputProfileDefinition[] = [
  {
    slug: 'front_matter',
    label: 'Front Matter',
    description: 'Document identity, release metadata, and ownership.',
    groups: [
      {
        key: 'document_identity',
        title: 'Document identity',
        fields: [
          { key: 'documentId', label: 'Document ID', kind: 'text', placeholder: 'SEMP-001', required: true },
          { key: 'documentTitle', label: 'Document title', kind: 'text', placeholder: 'Systems Engineering Management Plan', required: true },
          { key: 'versionLabel', label: 'Version / revision', kind: 'text', placeholder: 'Rev A', required: true },
        ],
      },
      {
        key: 'release_control',
        title: 'Release control',
        fields: [
          { key: 'preparedBy', label: 'Prepared by', kind: 'text', placeholder: 'Systems Engineering Office', required: true },
          { key: 'releaseDate', label: 'Release date', kind: 'text', placeholder: '2025-04-23', required: true },
          { key: 'releaseAuthority', label: 'Release authority', kind: 'text', placeholder: 'Chief Engineer', required: true },
        ],
      },
    ],
  },
  {
    slug: 'customer_contract',
    label: 'Customer / Contract',
    description: 'External customer references and contract framing used by the plan.',
    groups: [
      {
        key: 'customer_context',
        title: 'Customer context',
        fields: [
          { key: 'customerName', label: 'Customer name', kind: 'text', placeholder: 'USAF / Program Office', required: true },
          { key: 'endUser', label: 'End user / operator', kind: 'text', placeholder: 'Flight operations team' },
          { key: 'programName', label: 'Program name', kind: 'text', placeholder: 'Mission System Upgrade', required: true },
        ],
      },
      {
        key: 'contract_references',
        title: 'Contract references',
        fields: [
          { key: 'contractNumber', label: 'Contract number', kind: 'text', placeholder: 'FA0000-25-C-0001', required: true },
          { key: 'statementOfWork', label: 'Statement of work / task order reference', kind: 'text', placeholder: 'SOW Section 3.2', required: true },
          { key: 'customerSepReference', label: 'Customer SEP / governing plan reference', kind: 'text', placeholder: 'SEP Rev C' },
        ],
      },
    ],
  },
  {
    slug: 'lifecycle',
    label: 'Lifecycle',
    description: 'Lifecycle model, current phase, and major program milestones.',
    groups: [
      {
        key: 'lifecycle_posture',
        title: 'Lifecycle posture',
        fields: [
          { key: 'lifecycleModel', label: 'Lifecycle model', kind: 'text', placeholder: 'Incremental / spiral', required: true },
          { key: 'currentPhase', label: 'Current phase', kind: 'text', placeholder: 'Preliminary design', required: true },
          { key: 'nextMajorReview', label: 'Next major review', kind: 'text', placeholder: 'PDR in Q3', required: true },
        ],
      },
      {
        key: 'delivery_support',
        title: 'Delivery and support',
        fields: [
          { key: 'deploymentStrategy', label: 'Deployment / fielding strategy', kind: 'textarea', placeholder: 'Phased fielding, operator training, transition support', required: true },
          { key: 'sustainmentApproach', label: 'Sustainment approach', kind: 'textarea', placeholder: 'Organic support, depot handoff, vendor sustainment' },
        ],
      },
    ],
  },
  {
    slug: 'organization_basics',
    label: 'Organization Basics',
    description: 'Core organization, leads, and review rhythm for systems engineering execution.',
    groups: [
      {
        key: 'ownership',
        title: 'Ownership and leadership',
        fields: [
          { key: 'leadOrganization', label: 'Lead organization', kind: 'text', placeholder: 'Systems Engineering Directorate', required: true },
          { key: 'systemsEngineeringLead', label: 'Systems engineering lead', kind: 'text', placeholder: 'Jane Doe', required: true },
          { key: 'chiefEngineer', label: 'Chief engineer / approver', kind: 'text', placeholder: 'John Smith' },
        ],
      },
      {
        key: 'team_structure',
        title: 'Team structure',
        fields: [
          { key: 'ipts', label: 'IPTs / key teams', kind: 'textarea', placeholder: 'Avionics IPT, Safety IPT, Verification IPT', required: true },
          { key: 'reviewCadence', label: 'Review cadence', kind: 'text', placeholder: 'Weekly technical review, monthly PMR', required: true },
        ],
      },
    ],
  },
  {
    slug: 'stakeholders',
    label: 'Stakeholders & Approvals',
    description: 'Approval stakeholders, reviewers, and key stakeholder touchpoints for the SEMP.',
    groups: [
      {
        key: 'approvals',
        title: 'Approval chain',
        fields: [
          { key: 'approvers', label: 'Approvers / signatories', kind: 'textarea', placeholder: 'Chief engineer, program manager, customer representative', required: true },
          { key: 'reviewers', label: 'Reviewers / coordination stakeholders', kind: 'textarea', placeholder: 'Quality, safety, cybersecurity, integration lead', required: true },
        ],
      },
      {
        key: 'stakeholder_touchpoints',
        title: 'Stakeholder touchpoints',
        fields: [
          { key: 'stakeholderConcerns', label: 'Key stakeholder concerns', kind: 'textarea', placeholder: 'What each stakeholder cares about or must see addressed', required: true },
          { key: 'customerCoordination', label: 'Customer coordination approach', kind: 'textarea', placeholder: 'How customer or external stakeholders review and comment' },
        ],
      },
    ],
  },
  {
    slug: 'program_context',
    label: 'Program Context',
    description: 'Mission framing, boundaries, and top-level constraints that anchor the SEMP narrative.',
    groups: [
      {
        key: 'mission_frame',
        title: 'Mission framing',
        fields: [
          { key: 'missionSummary', label: 'Mission / product summary', kind: 'textarea', placeholder: 'What the system delivers and why it exists', required: true },
          { key: 'systemBoundary', label: 'System boundary', kind: 'textarea', placeholder: 'Included subsystems, exclusions, external interfaces', required: true },
          { key: 'operationalContext', label: 'Operational context', kind: 'textarea', placeholder: 'Users, environment, mission scenario, operating assumptions' },
        ],
      },
      {
        key: 'drivers_constraints',
        title: 'Drivers and constraints',
        fields: [
          { key: 'technicalObjectives', label: 'Key technical objectives', kind: 'textarea', placeholder: 'KPPs, MOEs, MOPs, performance drivers', required: true },
          { key: 'constraintsAndAssumptions', label: 'Constraints and assumptions', kind: 'textarea', placeholder: 'Schedule, policy, supplier, safety, interface, or budget constraints', required: true },
        ],
      },
    ],
  },
  {
    slug: 'references',
    label: 'References',
    description: 'Applicable documents, governing references, and glossary seed material.',
    groups: [
      {
        key: 'governing_documents',
        title: 'Governing documents',
        fields: [
          { key: 'applicableDocuments', label: 'Applicable documents', kind: 'textarea', placeholder: 'Specs, contracts, standards, plans, interface documents', required: true },
          { key: 'referenceDocuments', label: 'Reference documents', kind: 'textarea', placeholder: 'Guides, handbooks, prior baselines, supporting plans', required: true },
        ],
      },
      {
        key: 'acronyms_terms',
        title: 'Acronyms and terms',
        fields: [
          { key: 'acronyms', label: 'Acronyms / abbreviations', kind: 'textarea', placeholder: 'SEMP, CCB, TRL, MBSE' },
          { key: 'glossaryTerms', label: 'Glossary seed terms', kind: 'textarea', placeholder: 'System-specific terms worth defining' },
        ],
      },
    ],
  },
  {
    slug: 'organization',
    label: 'Organization & Governance',
    description: 'Team structure, roles, authorities, and governance used to execute systems engineering work.',
    groups: [
      {
        key: 'roles_authority',
        title: 'Roles and authority',
        fields: [
          { key: 'organizationStructure', label: 'Organization structure', kind: 'textarea', placeholder: 'Reporting chain, SE office, prime/sub roles', required: true },
          { key: 'roleAssignments', label: 'Role assignments / RACI summary', kind: 'textarea', placeholder: 'Who owns requirements, architecture, integration, V&V, risk, config', required: true },
        ],
      },
      {
        key: 'governance',
        title: 'Governance',
        fields: [
          { key: 'decisionAuthorities', label: 'Decision authorities', kind: 'textarea', placeholder: 'Chief engineer, PM, review chairs, approval chain', required: true },
          { key: 'teamInterfaces', label: 'Cross-team interfaces', kind: 'textarea', placeholder: 'How SE works with program management, software, hardware, quality, safety' },
        ],
      },
    ],
  },
  {
    slug: 'communications',
    label: 'Communications',
    description: 'Planned communication paths, forums, and escalation mechanisms across technical teams.',
    groups: [
      {
        key: 'forums',
        title: 'Forums and cadence',
        fields: [
          { key: 'technicalForums', label: 'Technical forums', kind: 'textarea', placeholder: 'Working groups, boards, syncs, PMRs, risk boards', required: true },
          { key: 'communicationCadence', label: 'Communication cadence', kind: 'text', placeholder: 'Daily stand-up, weekly technical sync, monthly governance review', required: true },
        ],
      },
      {
        key: 'escalation',
        title: 'Escalation and reporting',
        fields: [
          { key: 'escalationPath', label: 'Issue escalation path', kind: 'textarea', placeholder: 'How technical issues move from IPT to chief engineer / PM', required: true },
          { key: 'statusProducts', label: 'Status products / reports', kind: 'textarea', placeholder: 'Dashboards, meeting packages, metrics packs, review briefs' },
        ],
      },
    ],
  },
  {
    slug: 'technical_baseline',
    label: 'Technical Baseline',
    description: 'Current architecture, requirements posture, and decision baseline the SEMP builds on.',
    groups: [
      {
        key: 'baseline_scope',
        title: 'Baseline scope',
        fields: [
          { key: 'baselineDescription', label: 'Baseline description', kind: 'textarea', placeholder: 'Which requirement, architecture, interface, and verification baselines are in scope', required: true },
          { key: 'keyInterfaces', label: 'Key interfaces / external dependencies', kind: 'textarea', placeholder: 'External systems, suppliers, platform constraints', required: true },
        ],
      },
      {
        key: 'decisions_and_criticals',
        title: 'Decisions and critical elements',
        fields: [
          { key: 'criticalDecisions', label: 'Critical technical decisions / trade studies', kind: 'textarea', placeholder: 'Open or recent decisions shaping the baseline', required: true },
          { key: 'criticalItems', label: 'Critical technologies / high-concern items', kind: 'textarea', placeholder: 'TRL concerns, integration hotspots, mission-critical subsystems' },
        ],
      },
    ],
  },
  {
    slug: 'processes',
    label: 'Technical Processes',
    description: 'How the project tailors and executes core systems engineering processes.',
    groups: [
      {
        key: 'process_implementation',
        title: 'Process implementation',
        fields: [
          { key: 'tailoredProcesses', label: 'Tailored processes', kind: 'textarea', placeholder: 'Requirements, architecture, integration, validation, decision management, etc.', required: true },
          { key: 'tailoringRationale', label: 'Tailoring rationale', kind: 'textarea', placeholder: 'Why each process is tailored for this program', required: true },
        ],
      },
      {
        key: 'entry_exit_controls',
        title: 'Controls and handoffs',
        fields: [
          { key: 'entryExitGates', label: 'Entry / exit gates', kind: 'textarea', placeholder: 'Definition of done, review gates, readiness thresholds' },
          { key: 'processArtifacts', label: 'Expected process artifacts', kind: 'textarea', placeholder: 'What artifacts each process produces and maintains' },
        ],
      },
    ],
  },
  {
    slug: 'reviews',
    label: 'Reviews & Audits',
    description: 'Technical review events, objectives, and readiness/exit expectations.',
    groups: [
      {
        key: 'review_plan',
        title: 'Review plan',
        fields: [
          { key: 'plannedReviews', label: 'Planned reviews / audits', kind: 'textarea', placeholder: 'SRR, PDR, CDR, TRR, FCA/PCA, audits', required: true },
          { key: 'reviewObjectives', label: 'Review objectives', kind: 'textarea', placeholder: 'What each review must prove or decide', required: true },
        ],
      },
      {
        key: 'review_controls',
        title: 'Readiness controls',
        fields: [
          { key: 'entryCriteriaApproach', label: 'Entry criteria approach', kind: 'textarea', placeholder: 'How readiness is assessed before each event', required: true },
          { key: 'exitCriteriaApproach', label: 'Exit criteria approach', kind: 'textarea', placeholder: 'How actions, approvals, and closure are tracked', required: true },
        ],
      },
    ],
  },
  {
    slug: 'cost_and_value',
    label: 'Cost & Value',
    description: 'Affordability posture, cost drivers, and value-engineering expectations.',
    groups: [
      {
        key: 'affordability_targets',
        title: 'Affordability targets',
        fields: [
          { key: 'affordabilityGoals', label: 'Affordability goals', kind: 'textarea', placeholder: 'Cost ceilings, cost effectiveness targets, supportability goals', required: true },
          { key: 'majorCostDrivers', label: 'Major cost drivers', kind: 'textarea', placeholder: 'Subsystems, processes, vendors, schedule drivers', required: true },
        ],
      },
      {
        key: 'value_actions',
        title: 'Value-engineering actions',
        fields: [
          { key: 'valueEngineeringApproach', label: 'Value-engineering approach', kind: 'textarea', placeholder: 'How alternatives are explored and selected', required: true },
          { key: 'costTradeStudyPlan', label: 'Cost trade study plan', kind: 'textarea', placeholder: 'How cost/performance tradeoffs will be tracked and approved' },
        ],
      },
    ],
  },
  {
    slug: 'methods_and_tools',
    label: 'Methods, Tools & Environments',
    description: 'Engineering methods, digital toolchain, environments, and infrastructure baseline.',
    groups: [
      {
        key: 'methods',
        title: 'Methods and practices',
        fields: [
          { key: 'engineeringMethods', label: 'Engineering methods', kind: 'textarea', placeholder: 'MBSE, simulation, analysis workflows, modeling methods', required: true },
          { key: 'digitalThreadApproach', label: 'Digital thread / data exchange approach', kind: 'textarea', placeholder: 'How tools connect and how technical data moves between them' },
        ],
      },
      {
        key: 'tool_environment_baseline',
        title: 'Tool and environment baseline',
        fields: [
          { key: 'toolBaseline', label: 'Tool baseline', kind: 'textarea', placeholder: 'Requirements tools, modeling tools, repos, issue trackers, test tools', required: true },
          { key: 'environmentOwnership', label: 'Environment ownership and support', kind: 'textarea', placeholder: 'Who owns labs, test benches, model environments, CI or integration infrastructure', required: true },
        ],
      },
    ],
  },
  {
    slug: 'configuration_management',
    label: 'Configuration & Technical Data',
    description: 'Baselines, change control, and technical data product management.',
    groups: [
      {
        key: 'baseline_control',
        title: 'Baseline control',
        fields: [
          { key: 'managedBaselines', label: 'Managed baselines', kind: 'textarea', placeholder: 'Functional, allocated, product, interface, verification baselines', required: true },
          { key: 'changeControlBoard', label: 'CCB / change authority approach', kind: 'textarea', placeholder: 'Board structure, thresholds, approval flow', required: true },
        ],
      },
      {
        key: 'technical_data',
        title: 'Technical data products',
        fields: [
          { key: 'technicalDataProducts', label: 'Technical data products', kind: 'textarea', placeholder: 'Drawings, models, ICDs, verification reports, release packages', required: true },
          { key: 'dataRetentionDistribution', label: 'Data retention / distribution rules', kind: 'textarea', placeholder: 'Repositories, access control, release packaging, customer deliveries' },
        ],
      },
    ],
  },
  {
    slug: 'technology_transition',
    label: 'Technology Transition',
    description: 'Critical technology maturation, insertion planning, and transition risk posture.',
    groups: [
      {
        key: 'technology_state',
        title: 'Technology state',
        fields: [
          { key: 'criticalTechnologies', label: 'Critical technologies', kind: 'textarea', placeholder: 'TRL-sensitive items, immature components, major innovations', required: true },
          { key: 'maturationPlan', label: 'Maturation / insertion plan', kind: 'textarea', placeholder: 'How technologies are matured, demonstrated, and inserted', required: true },
        ],
      },
      {
        key: 'transition_controls',
        title: 'Transition controls',
        fields: [
          { key: 'transitionCriteria', label: 'Transition criteria', kind: 'textarea', placeholder: 'What must be true before transition to production or fielding', required: true },
          { key: 'technologyRisks', label: 'Technology risks / fallback paths', kind: 'textarea', placeholder: 'Fallback designs, de-risking activities, decision gates' },
        ],
      },
    ],
  },
  {
    slug: 'verification_and_validation',
    label: 'Verification & Validation',
    description: 'Verification strategy, validation posture, and major evidence products.',
    groups: [
      {
        key: 'strategy',
        title: 'Strategy',
        fields: [
          { key: 'verificationStrategy', label: 'Verification strategy', kind: 'textarea', placeholder: 'Analysis, inspection, test, demonstration, qualification logic', required: true },
          { key: 'validationStrategy', label: 'Validation strategy', kind: 'textarea', placeholder: 'Operational validation, user involvement, mission-level acceptance', required: true },
        ],
      },
      {
        key: 'evidence_management',
        title: 'Evidence management',
        fields: [
          { key: 'verificationArtifacts', label: 'Verification artifacts / records', kind: 'textarea', placeholder: 'Matrices, procedures, reports, discrepancy logs', required: true },
          { key: 'verificationReadinessApproach', label: 'Verification readiness approach', kind: 'textarea', placeholder: 'How readiness is measured across test assets and cases' },
        ],
      },
    ],
  },
  {
    slug: 'problem_resolution',
    label: 'Problem Resolution',
    description: 'How technical problems, discrepancies, and actions are triaged and closed.',
    groups: [
      {
        key: 'workflow',
        title: 'Resolution workflow',
        fields: [
          { key: 'problemWorkflow', label: 'Problem resolution workflow', kind: 'textarea', placeholder: 'Capture, triage, analysis, disposition, closure', required: true },
          { key: 'reviewBoarding', label: 'Review / disposition boards', kind: 'textarea', placeholder: 'Failure review boards, MRBs, cross-functional disposition flow', required: true },
        ],
      },
      {
        key: 'closure_learning',
        title: 'Closure and learning',
        fields: [
          { key: 'closureCriteria', label: 'Closure criteria', kind: 'textarea', placeholder: 'Evidence needed to close problems and confirm effectiveness', required: true },
          { key: 'lessonsIntegration', label: 'Lessons learned integration', kind: 'textarea', placeholder: 'How fixes and recurring issues feed back into the baseline' },
        ],
      },
    ],
  },
  {
    slug: 'risk_and_opportunity',
    label: 'Risk & Opportunity',
    description: 'Risk and opportunity management approach, ownership, and escalation logic.',
    groups: [
      {
        key: 'management_approach',
        title: 'Management approach',
        fields: [
          { key: 'riskMethod', label: 'Risk method', kind: 'textarea', placeholder: 'Identification, scoring, handling, review cadence', required: true },
          { key: 'opportunityMethod', label: 'Opportunity method', kind: 'textarea', placeholder: 'How beneficial options are captured and pursued', required: true },
        ],
      },
      {
        key: 'ownership_thresholds',
        title: 'Ownership and thresholds',
        fields: [
          { key: 'riskOwnership', label: 'Risk ownership model', kind: 'textarea', placeholder: 'Who owns mitigation, decision rights, reporting flow', required: true },
          { key: 'escalationThresholds', label: 'Escalation thresholds', kind: 'textarea', placeholder: 'Criteria that trigger management attention or replanning', required: true },
        ],
      },
    ],
  },
  {
    slug: 'metrics',
    label: 'Metrics & TPMs',
    description: 'Program metrics, technical performance measures, and reporting use.',
    groups: [
      {
        key: 'metric_set',
        title: 'Metric set',
        fields: [
          { key: 'technicalMetrics', label: 'Technical metrics / TPMs', kind: 'textarea', placeholder: 'Maturity, defect, coverage, requirement stability, performance metrics', required: true },
          { key: 'metricThresholds', label: 'Metric thresholds / triggers', kind: 'textarea', placeholder: 'Green/yellow/red logic, alerting, decision thresholds', required: true },
        ],
      },
      {
        key: 'metric_use',
        title: 'Reporting and use',
        fields: [
          { key: 'metricCadence', label: 'Metric cadence', kind: 'text', placeholder: 'Weekly internal, monthly customer, review-event based', required: true },
          { key: 'metricConsumers', label: 'Metric consumers / decisions supported', kind: 'textarea', placeholder: 'Who uses the metrics and what decisions they drive' },
        ],
      },
    ],
  },
  {
    slug: 'deployment_and_support',
    label: 'Deployment & Support',
    description: 'Implementation, deployment, transition, and production/support arrangements.',
    groups: [
      {
        key: 'deployment_plan',
        title: 'Deployment plan',
        fields: [
          { key: 'deploymentPhasing', label: 'Deployment phasing', kind: 'textarea', placeholder: 'Prototype, LRIP, rollout, fielding increments', required: true },
          { key: 'transitionActivities', label: 'Transition activities', kind: 'textarea', placeholder: 'Handoffs, training, readiness packages, operational acceptance', required: true },
        ],
      },
      {
        key: 'production_support',
        title: 'Production / sustainment support',
        fields: [
          { key: 'productionSupportModel', label: 'Production / support model', kind: 'textarea', placeholder: 'Who supports production, post-delivery issue handling, sustainment interface', required: true },
          { key: 'supportConstraints', label: 'Support constraints / dependencies', kind: 'textarea', placeholder: 'Facilities, suppliers, certifications, operator dependencies' },
        ],
      },
    ],
  },
  {
    slug: 'training_and_staffing',
    label: 'Training & Staffing',
    description: 'SE staffing profile, critical skills, and training/support readiness.',
    groups: [
      {
        key: 'staffing_plan',
        title: 'Staffing plan',
        fields: [
          { key: 'staffingProfile', label: 'Staffing profile', kind: 'textarea', placeholder: 'Core roles, monthly profile, surge needs, critical positions', required: true },
          { key: 'criticalSkills', label: 'Critical skills / resource gaps', kind: 'textarea', placeholder: 'Specialized disciplines, hard-to-fill roles, backups', required: true },
        ],
      },
      {
        key: 'training_plan',
        title: 'Training and enablement',
        fields: [
          { key: 'trainingNeeds', label: 'Training needs', kind: 'textarea', placeholder: 'Tools, methods, certification, user/operator preparation', required: true },
          { key: 'resourceSupportPlan', label: 'Resource support plan', kind: 'textarea', placeholder: 'How staffing or training gaps will be addressed' },
        ],
      },
    ],
  },
  {
    slug: 'schedule_and_resources',
    label: 'Schedule & Resources',
    description: 'SE master schedule anchors, dependencies, and major resource commitments.',
    groups: [
      {
        key: 'schedule_frame',
        title: 'Schedule frame',
        fields: [
          { key: 'majorMilestones', label: 'Major milestones', kind: 'textarea', placeholder: 'Baseline reviews, test events, releases, deliveries', required: true },
          { key: 'criticalDependencies', label: 'Critical dependencies', kind: 'textarea', placeholder: 'Supplier, facility, integration, customer, or approval dependencies', required: true },
        ],
      },
      {
        key: 'resource_alignment',
        title: 'Resource alignment',
        fields: [
          { key: 'resourceAllocation', label: 'Resource allocation summary', kind: 'textarea', placeholder: 'Budget/WBS/resource framing for SE execution', required: true },
          { key: 'scheduleRiskAreas', label: 'Schedule / resource risk areas', kind: 'textarea', placeholder: 'Likely bottlenecks, path drivers, reserve assumptions' },
        ],
      },
    ],
  },
  {
    slug: 'compliance',
    label: 'Compliance References',
    description: 'Compliance obligations, tailoring references, and matrix source inputs.',
    groups: [
      {
        key: 'compliance_sources',
        title: 'Compliance sources',
        fields: [
          { key: 'governingStandards', label: 'Governing standards / obligations', kind: 'textarea', placeholder: 'ISO/IEC/IEEE 24748-4, customer SEP clauses, internal policy', required: true },
          { key: 'tailoringReferences', label: 'Tailoring references / rationale', kind: 'textarea', placeholder: 'Approved tailoring sources, waiver references, rationale', required: true },
        ],
      },
      {
        key: 'matrix_inputs',
        title: 'Matrix inputs',
        fields: [
          { key: 'complianceMethod', label: 'Compliance method', kind: 'textarea', placeholder: 'How compliance is shown: narrative, matrix, evidence package', required: true },
          { key: 'complianceOwners', label: 'Compliance owners / reviewers', kind: 'textarea', placeholder: 'Who maintains and approves compliance matrices', required: true },
        ],
      },
    ],
  },
];

const guidedSempInputProfileMap = new Map(guidedSempInputProfiles.map((profile) => [profile.slug, profile]));

export function getGuidedSempInputProfileDefinition(slug: string) {
  return guidedSempInputProfileMap.get(slug) ?? null;
}

export function getGuidedSempInputProfileFields(slug: string) {
  return getGuidedSempInputProfileDefinition(slug)?.groups.flatMap((group) => group.fields) ?? [];
}
