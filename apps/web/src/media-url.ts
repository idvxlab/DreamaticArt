/** Only Dreamatic's authenticated raster endpoints support thumbnail variants. */
export function thumbnailUrl(source: string | undefined, width: 320 | 640 | 960 | 1280, kind?: string): string | undefined {
  if (!source) return source;
  const url = new URL(source, window.location.origin);
  const raster = kind ? /^(png|jpe?g|webp|gif)$/i.test(kind) : /\.(png|jpe?g|webp|gif)$/i.test(url.pathname) || /\.(png|jpe?g|webp|gif)$/i.test(url.searchParams.get('id') ?? '');
  if (!raster || url.origin !== window.location.origin || !/^\/(assets\/runs\/|api\/runs\/)/.test(url.pathname)) return source;
  url.searchParams.set('w', String(width));
  return url.pathname + url.search;
}
