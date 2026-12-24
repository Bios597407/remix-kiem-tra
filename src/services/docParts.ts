/* Gửi tài liệu cho Gemini. PDF và ảnh gửi theo từng trang có nhãn, để AI đọc được cả SGK quét ảnh và chỉ đúng số trang. */
import type { UploadedDocItem } from '../types/exam';
import { getCachedFileAsBase64 } from '../utils/memoryManager';
import { canReadPages, pageCount, renderPage } from './sgkFigures';

export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
const MAX_PAGES = 40;            // quá số này thì gửi nguyên tệp để không vượt dung lượng một lượt gọi

export const jpegPart = (canvas: HTMLCanvasElement): Part =>
  ({ inlineData: { mimeType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.8).split(',')[1] } });

export async function docParts(docs: UploadedDocItem[] = []): Promise<Part[]> {
  const parts: Part[] = [];
  const counts = await Promise.all(docs.map((d) => (canReadPages(d) ? pageCount(d.id).catch(() => 0) : 0)));
  const total = counts.reduce((a, b) => a + b, 0);
  for (const [i, doc] of docs.entries()) {
    const title = `TÀI LIỆU ${i + 1} ("${doc.name}")`;
    if (!canReadPages(doc)) { parts.push({ text: `=== ${title} ===\n${doc.content || ''}` }); continue; }
    if (counts[i] && total <= MAX_PAGES) {
      parts.push({ text: `=== ${title}: ${counts[i]} trang, mỗi ảnh có nhãn đứng ngay trước ===` });
      for (let page = 1; page <= counts[i]; page++) {
        parts.push({ text: `TÀI LIỆU ${i + 1}, TRANG ${page}` }, jpegPart(await renderPage(doc.id, page, total <= 20 ? 1400 : 1100)));
      }
      continue;
    }
    const file = await getCachedFileAsBase64(doc.id);
    if (!file && !doc.content) throw new Error(`Tệp "${doc.name}" không còn trong phiên làm việc. Hãy tải lại tệp.`);
    parts.push({ text: `=== ${title}: số trang tính theo thứ tự trang trong tệp, trang đầu là 1 ===${file ? '' : `\n${doc.content}`}` });
    if (file) parts.push({ inlineData: { mimeType: file.mimeType, data: file.base64 } });
  }
  return parts;
}
