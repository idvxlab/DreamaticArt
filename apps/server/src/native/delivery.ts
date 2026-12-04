import type { Artifact, NodeRecord } from './builder.js';
import type { ArtifactNode, Plan } from './contracts.js';
import { hash } from './validation.js';
import { nativeWorkflows } from './workflows.js';

/** Local publishing assembly, deliberately outside Designer's frozen DAG. */
export interface DeliveryPresentation {
  source: 'application-publishing'; version: 1; inputHash: string; artifact: Artifact;
}
export async function assemblePresentation(options: {
  root: string; taskId: string; title: string; plan: Plan;
  records: Record<string, NodeRecord>; previous?: DeliveryPresentation | undefined; signal: AbortSignal;
}): Promise<DeliveryPresentation> {
  options.signal.throwIfAborted();
  if (options.plan.nodes.some(n => n.kind === 'showcase')) throw new Error('Publishing assembly is only for plans without a showcase');
  const inputs: Record<string, Artifact> = Object.create(null);
  for (const node of options.plan.nodes) {
    const record = options.records[node.id];
    if (record?.status !== 'succeeded' || !record.outputs?.file) throw new Error('Publishing input incomplete: ' + node.id);
    inputs[node.id] = record.outputs.file;
  }
  const node: ArtifactNode = {
    id: 'delivery-presentation', kind: 'showcase', requirementIds: [], decisionIds: [],
    required: true, deliverable: true, workflowRef: 'showcase', workflowVersion: '1',
    contentSpec: { title: options.title, content: options.plan.scope }, parameters: {},
    inputs: Object.entries(inputs).map(([name, file]) => ({ name, type: file.type })),
    outputs: [{ name: 'file', type: 'html' }], acceptance: [],
  };
  const workflow = nativeWorkflows(options.root, options.taskId).showcase!;
  const inputHash = hash({ version: 1, node, inputs });
  // Validate input bytes even on retry; they remain the source of the package.
  if (options.previous) {
    if (options.previous.source !== 'application-publishing' || options.previous.version !== 1 || options.previous.inputHash !== inputHash || !await workflow.verify(node, { file: options.previous.artifact })) throw new Error('Publishing assembly changed; inspect saved presentation');
  }
  const outputs = await workflow.execute(node, inputs, options.signal);
  options.signal.throwIfAborted();
  if (!outputs.file || !await workflow.verify(node, outputs)) throw new Error('Publishing showcase verification failed');
  if (options.previous && outputs.file.digest !== options.previous.artifact.digest) throw new Error('Publishing assembly bytes changed');
  return { source: 'application-publishing', version: 1, inputHash, artifact: outputs.file };
}
