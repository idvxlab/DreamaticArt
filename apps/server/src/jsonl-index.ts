import { publicWorkflowData } from './workflow-data.js';
import { open, stat } from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';
interface JsonlIndex { source: string; rows: Record<string, unknown>[]; size: number; mtimeMs: number; ino: number; tail: string; decoder: StringDecoder }
const indexes = new Map<string, JsonlIndex>();
// Bound retained source bytes as well as entry count. Parsed objects add heap overhead;
// oversized histories are still returned in full, but are not retained between reads.
const sourceBudget = 16 * 1024 * 1024;
const weights = new Map<string, number>();
let retainedBytes = 0;
function forget(path: string) {
  retainedBytes -= weights.get(path) ?? 0;
  weights.delete(path); indexes.delete(path);
}
function retain(path: string, index: JsonlIndex) {
  // A hot hit only updates LRU order; do not recount a large unchanged source.
  const unchanged = indexes.get(path) === index && weights.has(path);
  const weight = unchanged ? weights.get(path)! : Buffer.byteLength(index.source) + Buffer.byteLength(index.tail);
  forget(path);
  if (weight <= sourceBudget) { indexes.set(path, index); weights.set(path, weight); retainedBytes += weight; }
  while (indexes.size > 256 || retainedBytes > sourceBudget) forget(indexes.keys().next().value!);
}
const pending = new Map<string, Promise<JsonlIndex>>();
function parseRow(line: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(line);
    if (value && typeof value === 'object' && !Array.isArray(value)) return publicWorkflowData(value as Record<string, unknown>);
  } catch { /* Malformed or incomplete records are never exposed as public data. */ }
  return undefined;
}
function view(index: JsonlIndex): JsonlIndex {
  const last = parseRow(index.tail);
  return { ...index, source: index.source + (last ? JSON.stringify(last) : ''), rows: last ? [...index.rows, last] : index.rows };
}
/** Offset-based parsing, reset on replacement/truncation. Partial UTF-8 and JSON lines wait for the next append. */
export async function indexedJsonl(path: string): Promise<JsonlIndex> {
  const inFlight = pending.get(path);
  if (inFlight) return inFlight;
  const operation = (async () => {
    const info = await stat(path);
    let index = indexes.get(path);
    if (index?.size === info.size && index.mtimeMs === info.mtimeMs && index.ino === info.ino) { retain(path, index); return view(index); }
    if (!index || index.ino !== info.ino || info.size <= index.size) index = { source: '', rows: [], size: 0, mtimeMs: 0, ino: info.ino, tail: '', decoder: new StringDecoder('utf8') };
    forget(path); // The retained index may grow; account its new size after parsing.
    const handle = await open(path, 'r');
    try {
      while (index.size < info.size) {
        const buffer = Buffer.alloc(Math.min(64 * 1024, info.size - index.size));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, index.size);
        if (!bytesRead) break;
        index.size += bytesRead;
        const text = index.decoder.write(buffer.subarray(0, bytesRead));
        const lines = (index.tail + text).split(/\r?\n/u);
        index.tail = lines.pop() ?? '';
        for (const line of lines) {
          const row = parseRow(line);
          if (row) { index.source += JSON.stringify(row) + '\n'; index.rows.push(row); }
        }
      }
    } finally { await handle.close(); }
    index.mtimeMs = info.mtimeMs;
    retain(path, index);
    return view(index);
  })();
  pending.set(path, operation);
  try { return await operation; } finally { pending.delete(path); }
}
