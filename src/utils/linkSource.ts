/* Nạp tài liệu bằng đường dẫn. Dùng chung cho app và hàm máy chủ /api/tai-tep. */
export const MAX_LINK_BYTES = 300 * 1024 * 1024;

const TYPES: Array<[RegExp, string]> = [
  [/^application\/pdf/i, '.pdf'], [/^image\/png/i, '.png'], [/^image\/jpe?g/i, '.jpg'], [/^image\/webp/i, '.webp'],
  [/^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document/i, '.docx'],
];
const EXTENSION = /\.(pdf|png|jpe?g|webp|docx)$/i;

/** Đường dẫn tải thẳng. Đường dẫn xem của Google Drive, Google Docs được đổi sang đường dẫn tải. Không dùng được thì báo lý do. */
export function directLink(raw: string): URL {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { throw new Error('Đường dẫn chưa đúng. Hãy chép đủ cả phần https://'); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw new Error('Chỉ nạp được đường dẫn bắt đầu bằng https://');
  const host = url.hostname.toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+$/.test(host) || /(^|\.)(localhost|local|internal|localdomain|home|lan|arpa)$/.test(host)) throw new Error('Không nạp được từ địa chỉ này.');
  if (host === 'drive.google.com') {
    const id = /\/file\/d\/([\w-]{10,})/.exec(url.pathname)?.[1] ?? url.searchParams.get('id');
    if (!id || !/^[\w-]{10,}$/.test(id)) throw new Error('Đường dẫn Google Drive này không phải của một tệp. Mở tệp rồi chép đường dẫn chia sẻ.');
    return new URL(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`);
  }
  if (host === 'docs.google.com') {
    const id = /\/document\/d\/([\w-]{10,})/.exec(url.pathname)?.[1];
    if (id) return new URL(`https://docs.google.com/document/d/${id}/export?format=docx`);
  }
  return url;
}

/** Tên tệp có đuôi đúng loại; loại không dùng được thì undefined. */
export function fileNameOf(type: string, disposition: string, url: string): string | undefined {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1], plain = /filename="?([^";]+)"?/i.exec(disposition)?.[1];
  let name = '';
  try { name = decodeURIComponent(star ?? plain ?? new URL(url).pathname.split('/').pop() ?? ''); } catch { name = plain ?? ''; }
  name = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  const known = TYPES.find(([t]) => t.test(type))?.[1];
  if (known) return EXTENSION.test(name) ? name : `${name || 'tai-lieu'}${known}`;
  return /^(application\/(octet-stream|x-download|force-download)|binary\/octet-stream)/i.test(type) && EXTENSION.test(name) ? name : undefined;
}

/** Khoảng trang "57-72" hoặc "57"; để trống là lấy cả tệp. */
export function pageRange(text: string): { from: number; to: number } | undefined {
  if (!text.trim()) return undefined;
  const m = /^\s*(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?\s*$/.exec(text), from = Number(m?.[1]), to = Number(m?.[2] ?? m?.[1]);
  if (!m || from < 1 || to < from) throw new Error('Khoảng trang ghi như 57-72.');
  return { from, to };
}

/** Lấy riêng các trang cần dùng của một tệp PDF. */
export async function cutPages(file: File, range: { from: number; to: number }): Promise<File> {
  const { PDFDocument } = await import('pdf-lib');
  const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const total = source.getPageCount();
  if (range.from > total) throw new Error(`Tệp chỉ có ${total} trang.`);
  const to = Math.min(range.to, total), out = await PDFDocument.create();
  (await out.copyPages(source, Array.from({ length: to - range.from + 1 }, (_, i) => range.from - 1 + i))).forEach((p) => out.addPage(p));
  return new File([await out.save() as BlobPart], file.name.replace(/\.pdf$/i, '') + ` (trang ${range.from}-${to}).pdf`, { type: 'application/pdf' });
}

export async function fileFromLink(raw: string, pages = ''): Promise<File> {
  directLink(raw);
  const range = pageRange(pages);
  const answer = await fetch(`/api/tai-tep?url=${encodeURIComponent(raw.trim())}`).catch(() => { throw new Error('Mất kết nối trong lúc tải. Hãy thử lại.'); });
  if (!answer.ok || !answer.headers.get('x-ten-tep')) {
    const said = await answer.json().catch(() => undefined) as { loi?: string } | undefined;
    throw new Error(said?.loi ?? 'Chưa tải được tệp từ đường dẫn này.');
  }
  const name = decodeURIComponent(answer.headers.get('x-ten-tep')!);
  const blob = await answer.blob().catch(() => { throw new Error('Tệp quá lớn hoặc kết nối bị ngắt giữa chừng.'); });
  const file = new File([blob], name, { type: blob.type });
  if (!range) return file;
  if (!/\.pdf$/i.test(name)) throw new Error('Chỉ chọn khoảng trang được với tệp PDF. Hãy để trống ô Trang.');
  return cutPages(file, range);
}
