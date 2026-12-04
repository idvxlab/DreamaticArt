/** Display/export data only; execution and measurement belong to the server. */
export interface CompletionDeliverable { kind: 'image' | 'video' | 'page' | 'document'; path: string; label: string }
export interface CompletionStage {
  stage: 'orchestrator' | 'researcher' | 'designer' | 'builder';
  durationMs: number;
  tokens: number;
  attempts: number;
  unreportedCalls: number;
}
export interface CompletionSummary {
  schemaVersion: 1;
  runId: string;
  startedAt: string;
  completedAt: string;
  elapsedMs: number;
  executionMs: number;
  pausedMs: number;
  timingIncomplete: boolean;
  tokens: number;
  unreportedCalls: number;
  unreportedImageCalls: number;
  deliverables: CompletionDeliverable[];
  stages: CompletionStage[];
}

/** Native projection; missing measurements are explicit rather than invented zeroes. */
export interface NativeRunSummary {
  schemaVersion: 2;
  engine: 'dreamatic-native';
  taskId: string;
  outcome: string;
  modelCalls: { researcher: number; designer: number };
  reportedTokens: number | null;
  unreportedModelCalls: number;
  imageCalls: number;
  imageUsage: 'not_collected' | 'collected';
  mediaUsage?: { executions: number; reconciliations: number; reportedTokens: number | null; unreportedAttempts: number; legacyAttempts: number };
  durationMs: number | null;
  timingIncomplete?: boolean;
  deliverables: CompletionDeliverable[];
}
