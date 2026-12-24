/*
 * Hình SGK: đọc trang (PDF, ảnh, Word), nhờ Gemini tìm khung hình, cắt hình từ trang gốc.
 * Giáo viên duyệt từng hình; chỉ hình đã duyệt mới được đưa vào đề.
 */
import JSZip from 'jszip';
import type { SgkFigure, UploadedDocItem } from '../types/exam';
import { getCachedFile } from '../utils/memoryManager';
import { extractTextFromGeminiResponse, fetchGeminiWithFallback, safeJsonParse } from '../utils/geminiModels';

export type Box = [number, number, number, number];      // [trên, trái, dưới, phải] thang 0–1000 của trang

const isPdf = (name: string) => /\.pdf$/i.test(name);
const isImage = (name: string) => /\.(png|jpe?g|webp)$/i.test(name);
const isWord = (name: string) => /\.docx$/i.test(name);
export const canReadPages = (doc: UploadedDocItem) => isPdf(doc.name) || isImage(doc.name);
export const figureDocs = (docs: UploadedDocItem[] = []) => docs.filter((d) => canReadPages(d) || isWord(d.name));

interface OpenedDoc { pages: number; render(page: number, scaleFor: (w: number, h: number) => number): Promise<HTMLCanvasElement> }
const opened = new Map<string, Promise<OpenedDoc>>();

function canvasOf(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) });
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return [canvas, ctx];
}

function fileOf(docId: string): File {
  const file = getCachedFile(docId);
  if (!file) throw new Error('Tệp SGK không còn trong phiên làm việc. Hãy tải lại tệp.');
  return file;
}

async function open(docId: string): Promise<OpenedDoc> {
  const file = fileOf(docId);
  if (isPdf(file.name)) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lib = window.pdfjsLib as any;
    if (!lib) throw new Error('Chưa tải được bộ đọc PDF. Kiểm tra mạng rồi tải lại trang.');
    lib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    return {
      pages: pdf.numPages,
      async render(page, scaleFor) {
        const p = await pdf.getPage(page);
        const base = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({ scale: scaleFor(base.width, base.height) });
        const [canvas, canvasContext] = canvasOf(viewport.width, viewport.height);
        await p.render({ canvasContext, viewport }).promise;
        p.cleanup();
        return canvas;
      },
    };
  }
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  return {
    pages: 1,
    async render(_page, scaleFor) {
      const s = Math.min(1, scaleFor(bitmap.width, bitmap.height));
      const [canvas, ctx] = canvasOf(bitmap.width * s, bitmap.height * s);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas;
    },
  };
}

function openDoc(docId: string): Promise<OpenedDoc> {
  let doc = opened.get(docId);
  if (!doc) {
    doc = open(docId);
    opened.set(docId, doc);
    doc.catch(() => opened.delete(docId));
  }
  return doc;
}

export const pageCount = async (docId: string) => (await openDoc(docId)).pages;
export const renderPage = async (docId: string, page: number, longEdge = 1300) =>
  (await openDoc(docId)).render(page, (w, h) => longEdge / Math.max(w, h));

/** Khung hợp lệ, đã kẹp trong trang; undefined nếu thiếu số, ngược chiều hoặc quá nhỏ. */
export function validBox(raw: unknown): Box | undefined {
  if (!Array.isArray(raw) || raw.length !== 4) return undefined;
  const [y0, x0, y1, x1] = raw.map((v) => Math.max(0, Math.min(1000, Number(v))));
  return [y0, x0, y1, x1].every(Number.isFinite) && y1 - y0 >= 15 && x1 - x0 >= 15 ? [y0, x0, y1, x1] : undefined;
}

/**
 * Chỉnh mép khung (điểm ảnh): mép đang cắt ngang nét vẽ thì nới ra tới dòng trắng gần nhất (tối đa 4% trang),
 * mép đang thừa khoảng trắng thì thu vào. Trang nền màu hoặc không thấy dòng trắng thì giữ khung cũ.
 */
export function snapBox(ink: (x: number, y: number) => boolean, w: number, h: number, r: { x0: number; y0: number; x1: number; y1: number }) {
  const box = { ...r };
  const row = (y: number) => { let n = 0; for (let x = box.x0; x < box.x1; x++) if (ink(x, y)) n++; return n > (box.x1 - box.x0) * 0.002; };
  const col = (x: number) => { let n = 0; for (let y = box.y0; y < box.y1; y++) if (ink(x, y)) n++; return n > (box.y1 - box.y0) * 0.002; };
  const edge = (at: number, step: 1 | -1, limit: number, dirty: (v: number) => boolean, room: number) => {
    // step: hướng đi ra ngoài
    if (dirty(at)) {
      for (let k = 1; k <= room; k++) {
        const v = at + step * k;
        if (v < 0 || v >= limit) return Math.max(0, Math.min(limit - 1, v));
        if (!dirty(v)) return v;
      }
      return at;
    }
    let v = at;
    for (let k = 0; k < limit * 0.3 && !dirty(v - step); k++) v -= step;
    return v;
  };
  box.y0 = edge(box.y0, -1, h, row, Math.round(h * 0.04));
  box.y1 = edge(box.y1 - 1, 1, h, row, Math.round(h * 0.04)) + 1;
  box.x0 = edge(box.x0, -1, w, col, Math.round(w * 0.04));
  box.x1 = edge(box.x1 - 1, 1, w, col, Math.round(w * 0.04)) + 1;
  return box.x1 - box.x0 > 20 && box.y1 - box.y0 > 20 ? box : r;
}

/** Cắt hình ở độ nét đủ in. `snap` chỉ dùng cho khung do AI đề xuất; khung giáo viên vẽ được giữ nguyên. */
export async function cropFigure(docId: string, page: number, box: Box, snap: boolean): Promise<Pick<SgkFigure, 'dataUrl' | 'width' | 'height' | 'box'>> {
  const doc = await openDoc(docId);
  const canvas = await doc.render(page, (w, h) => {
    const short = Math.min(((box[3] - box[1]) / 1000) * w, ((box[2] - box[0]) / 1000) * h);
    return Math.min(6, 4200 / Math.max(w, h), Math.max(2, 700 / short));
  });
  const { width: w, height: h } = canvas;
  let r = { x0: Math.floor((box[1] / 1000) * w), y0: Math.floor((box[0] / 1000) * h), x1: Math.ceil((box[3] / 1000) * w), y1: Math.ceil((box[2] / 1000) * h) };
  if (snap) {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, w, h);
    // Xét kênh màu tối nhất để ô màu nhạt (cam, vàng, xanh) vẫn được tính là hình
    r = snapBox((x, y) => { const i = (y * w + x) * 4; return Math.min(data[i], data[i + 1], data[i + 2]) < 185; }, w, h, r);
  }
  const k = Math.min(1, 1400 / Math.max(r.x1 - r.x0, r.y1 - r.y0));
  const pad = 12;                      // viền trắng để nét ngoài cùng không chạm mép
  const [out, ctx] = canvasOf((r.x1 - r.x0) * k + pad * 2, (r.y1 - r.y0) * k + pad * 2);
  ctx.drawImage(canvas, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0, pad, pad, out.width - pad * 2, out.height - pad * 2);
  return {
    dataUrl: out.toDataURL('image/jpeg', 0.9), width: out.width, height: out.height,
    box: [(r.y0 / h) * 1000, (r.x0 / w) * 1000, (r.y1 / h) * 1000, (r.x1 / w) * 1000],
  };
}

const newId = (() => { let n = 0; return () => `H${++n}`; })();

export async function addFigure(doc: UploadedDocItem, page: number, box: Box, label = '', caption = '', snap = false): Promise<SgkFigure> {
  return { id: newId(), docId: doc.id, docName: doc.name, page, label, caption, approved: false, ...(await cropFigure(doc.id, page, box, snap)) };
}

export function figurePrompt(pages: number): string {
  return `Đây là ${pages} ảnh trang sách giáo khoa, mỗi ảnh có nhãn "TRANG k" đứng ngay trước.
Hãy tìm MỌI hình minh hoạ, sơ đồ, bản vẽ, đồ thị, bảng số liệu trong các trang (kể cả hình không có số hiệu). Bỏ qua hoa văn trang trí, biểu tượng nhỏ, số trang.
Mỗi hình trả về:
- "trang": k của ảnh chứa hình;
- "box_2d": [ymin, xmin, ymax, xmax] thang 0–1000 trên ảnh đó, ôm sát TRỌN phần hình và các nhãn chữ, mũi tên thuộc hình. KHÔNG lấy dòng chú thích "Hình x.y …" và đoạn văn xung quanh;
- "so_hieu": số hiệu in trong sách như "Hình 3.2", "Bảng 1.1"; không có thì "";
- "chu_thich": chú thích in kèm, đúng nguyên văn; không có thì "".
Hình gồm nhiều ô a), b), c) chung một số hiệu thì lấy một khung bao trọn.
Chỉ trả về một mảng JSON: [{"trang": 1, "box_2d": [0, 0, 0, 0], "so_hieu": "", "chu_thich": ""}]. Không có hình nào thì trả [].`;
}

const PAGES_PER_CALL = 8;

/** Nhờ Gemini tìm hình trong các trang [from, to] rồi cắt. Báo từng nhóm trang bị lỗi thay vì bỏ cả lượt. */
export async function findFigures(
  doc: UploadedDocItem, from: number, to: number, apiKey: string, onProgress: (message: string) => void,
): Promise<{ figures: SgkFigure[]; errors: string[] }> {
  const figures: SgkFigure[] = [];
  const errors: string[] = [];
  for (let start = from; start <= to; start += PAGES_PER_CALL) {
    const end = Math.min(to, start + PAGES_PER_CALL - 1);
    onProgress(`Đang tìm hình ở trang ${start}–${end} / ${to}...`);
    try {
      const parts: Array<Record<string, unknown>> = [{ text: figurePrompt(end - start + 1) }];
      for (let page = start; page <= end; page++) {
        const canvas = await renderPage(doc.id, page);
        parts.push({ text: `TRANG ${page - start + 1}` }, { inlineData: { mimeType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] } });
      }
      const { data } = await fetchGeminiWithFallback({ contents: [{ parts }] }, apiKey, { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 16384 });
      const text = extractTextFromGeminiResponse(data);
      const parsed = safeJsonParse(text);
      const list = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? ('box_2d' in parsed ? [parsed] : Object.values(parsed).find(Array.isArray)) : undefined;
      if (!list) throw new Error('AI không trả về danh sách hình');
      for (const item of list as Array<Record<string, unknown>>) {
        const page = start - 1 + Math.round(Number(item?.trang));
        const box = validBox(item?.box_2d);
        if (!box || !(page >= start && page <= end)) continue;
        figures.push(await addFigure(doc, page, box, String(item.so_hieu ?? '').trim(), String(item.chu_thich ?? '').trim(), true));
      }
    } catch (error) {
      errors.push(`trang ${start}–${end}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { figures, errors };
}

/** Hình nhúng sẵn trong file Word (bỏ hình quá nhỏ và định dạng trình duyệt không đọc được). */
export async function wordFigures(doc: UploadedDocItem): Promise<SgkFigure[]> {
  const zip = await JSZip.loadAsync(await fileOf(doc.id).arrayBuffer());
  const figures: SgkFigure[] = [];
  for (const entry of Object.values(zip.files).filter((f) => /^word\/media\/.+\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name))) {
    const bitmap = await createImageBitmap(await entry.async('blob')).catch(() => undefined);
    if (!bitmap || Math.min(bitmap.width, bitmap.height) < 80) continue;
    const k = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    const [canvas, ctx] = canvasOf(bitmap.width * k, bitmap.height * k);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    figures.push({ id: newId(), docId: doc.id, docName: doc.name, page: 0, label: '', caption: '', approved: false, box: [0, 0, 1000, 1000], dataUrl: canvas.toDataURL('image/jpeg', 0.9), width: canvas.width, height: canvas.height });
  }
  return figures;
}
