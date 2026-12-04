/** Application-owned design contracts. No provider or agent framework types. */
export type Phase = 'researching' | 'needs_input' | 'planning' | 'plan_ready' | 'building' | 'needs_review' | 'delivered' | 'interrupted' | 'cancelled' | 'failed' | 'budget_exhausted' | 'no_progress' | 'blocked';
export type Dimension = 'breadth' | 'depth' | 'detail';
export interface Port { name: string; type: string }
export interface ArtifactNode {
  id: string; kind: 'document' | 'image' | 'video' | 'showcase';
  requirementIds: string[]; decisionIds: string[]; deliverable: boolean; required: boolean;
  workflowRef: string; workflowVersion: string; contentSpec: Record<string, unknown>;
  parameters: Record<string, unknown>; inputs: Port[]; outputs: Port[];
  acceptance: Array<{ id: string; mode: 'automatic' | 'human'; parameters: Record<string, unknown> }>;
}
export interface Plan {
  schemaVersion: 1; requirementVersion: string; contractVersion: string; scope: string;
  requirements: string[];
  decisions: Array<{ id: string; rationale: string }>;
  nodes: ArtifactNode[];
  edges: Array<{ from: string; output: string; to: string; input: string }>;
}
export interface Review {
  planHash: string; dimension: Dimension;
  items: Array<{ id: string; score: 0 | 0.5 | 1; evidence: string }>;
}
export interface Contract {
  version: string; requirementVersion: string; requiredDeliverables: string[];
  checks: Record<Dimension, Array<{ id: string; weight: number; minimum: number }>>;
  thresholds: Record<Dimension, number>;
}
export interface TaskSnapshot {
  timing?: import('./timing.js').RunTiming;
  schemaVersion: 1; engine: 'dreamatic-native'; taskId: string; projectId: string;
  research?: import('./researcher.js').ResearchState;
  contract?: Contract;
  build?: Record<string, import('./builder.js').NodeRecord>;
  executionSpecHash?: string;
  deliveryVersion?: string;
  presentation?: import('./delivery.js').DeliveryPresentation;
  frozenPlanHash?: string;
  summary?: import('@dreamatic/project-data').NativeRunSummary;
  design?: import('./designer.js').DesignProgress;
  lastSeq: number; fencingToken: number; phase: Phase;
  planRevision: number; planHash?: string; plan?: Plan; reviews: Partial<Record<Dimension, Review>>;
}
export interface Commit {
  schemaVersion: 1; commandId: string; seq: number; fencingToken: number;
  previousHash: string; stateHash: string; state: TaskSnapshot;
}
