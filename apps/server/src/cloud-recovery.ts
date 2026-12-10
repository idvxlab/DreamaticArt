import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { physicalRunFile } from '@dreamatic/project-data';
import { safeCloudPath } from './cloud-policy.js';
import type { Operation } from './cloud-store.js';

/** Counts only: administrator recovery does not grant access to user artwork. */
export async function imageRecovery(workspace: string, operation: Operation) {
  if (operation.kind !== 'session' || !['review', 'waiting'].includes(operation.state)) return undefined;
  try {
    if (!/^[a-zA-Z0-9_-]+$/.test(operation.project)) return undefined;
    const root = join(workspace, 'runs', operation.project);
    await safeCloudPath(workspace, root);
    const read = async (file: string) => JSON.parse(await readFile(await physicalRunFile(root, file), 'utf8'));
    const [state, images] = await Promise.all([read('run-state.json'), read('.image-generation-state.json')]);
    if (state.status !== 'waiting_for_images' || !Array.isArray(images.saved) || !Array.isArray(images.missing) || !images.missing.length || !images.missing.every((id: unknown) => typeof id === 'string')) return undefined;
    return { saved: images.saved.length, missing: images.missing.length };
  } catch { return undefined; }
}
