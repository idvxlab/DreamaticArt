import { bullets } from './markdown.js';
type Kind = 'document' | 'image' | 'video' | 'showcase';
const aliases: Record<string, Kind> = {
  document: 'document', documents: 'document', 'design document': 'document', 文档: 'document', 设计说明: 'document', 设计说明文档: 'document',
  image: 'image', images: 'image', 图片: 'image', 图像: 'image', 效果图: 'image', 设计图: 'image',
  video: 'video', videos: 'video', 视频: 'video', 演示短视频: 'video',
  showcase: 'showcase', 'showcase page': 'showcase', 'showcase页面': 'showcase', 展示页: 'showcase', 展示页面: 'showcase',
};
/** Normalize unambiguous display labels, never guess unknown delivery capabilities. */
export function researchDeliverables(text: string | undefined): Kind[] {
  if (text === undefined) return ['document', 'image', 'showcase'];
  const items = bullets(text);
  if (!items.length) throw new Error('Invalid deliverables: list requested types under ## deliverables, for example - document, - image, - showcase.');
  const kinds: Kind[] = [];
  for (const item of items) {
    const value = item.replace(/[`*]/g, '').trim().toLowerCase();
    const kind = aliases[value] ?? aliases[value.split(/\s*[:：—–(（]\s*/)[0]!.trim()];
    if (!kind) {
      const group = value.split(/[/、，,]/).map(part => aliases[part.trim()]);
      if (group.length > 1 && group.every(Boolean)) { for (const member of group) if (!kinds.includes(member!)) kinds.push(member!); continue; }
    }
    if (!kind) throw new Error(`Invalid deliverables: unsupported item "${item.slice(0, 200)}". Supported types: document, image, video, showcase. Keep descriptions in requirements or summary.`);
    if (!kinds.includes(kind)) kinds.push(kind);
  }
  return kinds;
}
