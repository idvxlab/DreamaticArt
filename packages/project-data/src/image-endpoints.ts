/** Pure image configuration rules shared by Settings and server consumers. */
export type ImageEndpointValues = Record<string, string | undefined>;
const baseKey = 'DREAMATIC_IMAGE_BASE_URL';
const endpointPaths = {
  DREAMATIC_IMAGE_GENERATION_ENDPOINT: 'images/generations',
  DREAMATIC_IMAGE_EDIT_ENDPOINT: 'images/edits',
} as const;
const clean = (value: string) => value.trim().replace(/\/+$/, '');
const normalized = (value: string) => { try { return clean(new URL(value).href); } catch { return clean(value); } };
export function imageEndpoints(values: ImageEndpointValues) {
  const base = clean(values[baseKey] || 'https://api.openai.com/v1');
  const resolve = (key: keyof typeof endpointPaths) => {
    const override = values[key]?.trim() || '';
    const url = override || `${base}/${endpointPaths[key]}`;
    let crossOrigin = false;
    try { crossOrigin = new URL(url).origin !== new URL(base).origin; } catch { /* The save validator reports invalid URLs. */ }
    return { url, custom: Boolean(override), crossOrigin };
  };
  return { generation: resolve('DREAMATIC_IMAGE_GENERATION_ENDPOINT'), edit: resolve('DREAMATIC_IMAGE_EDIT_ENDPOINT') };
}
/** Reset only inherited standard endpoints. Explicit updates and custom paths survive. */
export function imageEndpointUpdates(previous: ImageEndpointValues, updates: Record<string,string>): Record<string,string> {
  const result = {...updates};
  if (!Object.hasOwn(updates,baseKey)) return result;
  const oldBase = clean(previous[baseKey] || 'https://api.openai.com/v1');
  if (normalized(oldBase) === normalized(updates[baseKey]!)) return result;
  for (const [key,path] of Object.entries(endpointPaths)) {
    if (!Object.hasOwn(updates,key) && previous[key]?.trim() && normalized(previous[key]!) === normalized(`${oldBase}/${path}`)) result[key] = '';
  }
  return result;
}
