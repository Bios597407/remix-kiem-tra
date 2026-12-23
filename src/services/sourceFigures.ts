/**
 * TỰ LẤY HÌNH SGK TỪ TỆP ĐÃ TẢI (PDF/ảnh, kể cả scan):
 *  1. Dựng từng trang thành ảnh (pdf.js tự phục vụ), gửi Gemini MỘT lượt để lập danh mục hình có số hiệu
 *     (Hình X.Y: trang, khung box_2d 0–1000 gồm cả chú thích, chú thích, mô tả).
 *  2. Cắt đúng vùng hình trên trang dựng ở tỉ lệ đủ nét (cạnh ngắn ≥ 300 px) → ảnh SGK thật gắn vào câu.
 * Danh mục được nhớ theo tệp trong phiên (không gọi lại khi tạo đề lần nữa).
 */
import type { MaterialImage, UploadedDocItem } from '../types/exam';
import { getCachedFile } from '../utils/memoryManager';
import { extractTextFromGeminiResponse, fetchGeminiWithFallback, safeJsonParse } from '../utils/geminiModels';
import { loadPdf } from '../utils/pdfText';
import { boxToPixels, cropRenderScale, fitLongEdge, parseSourceInventory, SentPage, SourceFigure, SourceInventory } from '../utils/figureAuto';

const INVENTORY_PAGE_LONG_EDGE = 1280;
const MAX_PAGES_PER_DOC = 40;
const inventoryCache = new Map<string, SourceInventory>();

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isImage = (f: File) => f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name);

/** Tài liệu có tệp gốc còn trong phiên và là PDF/ảnh (nơi có thể có hình SGK). */
export function figureSourceDocs(docs: UploadedDocItem[] = []): UploadedDocItem[] {
  return docs.filter((d) => {
    const f = d.id ? getCachedFile(d.id) : undefined;
    return !!f && (isPdf(f) || isImage(f));
  });
}

function canvasOf(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

interface OpenedDoc {
  numPages: number;
  /** Dựng trang `page` (từ 1) thành canvas; scale tính theo kích thước gốc của trang. */
  render(page: number, scaleFor: (pw: number, ph: number) => number): Promise<HTMLCanvasElement>;
  close(): void;
}

async function openDoc(file: File): Promise<OpenedDoc> {
  if (isPdf(file)) {
    const pdf = await loadPdf(await file.arrayBuffer());
    return {
      numPages: pdf.numPages,
      async render(page, scaleFor) {
        const p = await pdf.getPage(page);
        const base = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({ scale: scaleFor(base.width, base.height) });
        const canvas = canvasOf(viewport.width, viewport.height);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await p.render({ canvasContext: ctx, viewport, canvas } as any).promise;
        p.cleanup();
        return canvas;
      },
      close: () => { void pdf.destroy(); },
    };
  }
  const bmp = await createImageBitmap(file);
  return {
    numPages: 1,
    async render(_page, scaleFor) {
      const s = scaleFor(bmp.width, bmp.height);
      const canvas = canvasOf(bmp.width * s, bmp.height * s);
      canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      return canvas;
    },
    close: () => bmp.close(),
  };
}

const jpegBase64 = (c: HTMLCanvasElement, q = 0.82) => c.toDataURL('image/jpeg', q).split(',')[1];

export function buildInventoryPrompt(pageCount: number): string {
  return `Đây là ${pageCount} ảnh trang sách giáo khoa (theo thứ tự TRANG 1 … TRANG ${pageCount}, mỗi ảnh có nhãn đứng trước).
Nhiệm vụ 1: LIỆT KÊ ĐỦ mọi hình/sơ đồ CÓ SỐ HIỆU in trong sách (dạng "Hình 11.2", "Hình 12.6"…). Không bỏ sót, không bịa hình không có số hiệu.
Với mỗi hình trả về:
- "so_hieu": số hiệu đúng như in, vd "Hình 11.2";
- "trang": số TRANG (1…${pageCount}) chứa hình;
- "box_2d": [ymin, xmin, ymax, xmax] thang 0–1000 trên ảnh trang đó, bao TRỌN hình và dòng chú thích "Hình …" bên dưới/bên cạnh, không lấn sang đoạn chữ khác;
- "chu_thich": chú thích in kèm hình (nguyên văn);
- "mo_ta": mô tả ngắn nội dung hình (các bộ phận, nhãn chữ, mũi tên/quy trình) để người ra đề biết hình dùng hỏi được gì.
Đồng thời LIỆT KÊ mọi BẢNG SỐ LIỆU/bảng có số hiệu in trong sách (dạng "Bảng 12.1"): chép NGUYÊN VĂN tiêu đề, hàng tiêu đề cột và từng dòng (không tự thêm, không làm tròn số). Sách không có bảng nào thì để "bang": [].
Trả về DUY NHẤT một đối tượng JSON:
{"hinh": [{"so_hieu": "...", "trang": 1, "box_2d": [0, 0, 0, 0], "chu_thich": "...", "mo_ta": "..."}],
 "bang": [{"so_hieu": "Bảng ...", "trang": 1, "tieu_de": "...", "headers": ["...", "..."], "rows": [["...", "..."]]}]}`;
}

const cacheKeyOf = (docs: UploadedDocItem[]) => figureSourceDocs(docs).map((d) => d.id).join('|');
/** Khóa bộ tệp SGK dùng để lập danh mục hình/bảng (rỗng nếu không có tệp nào). */
export const sourceDocsKey = (docs: UploadedDocItem[] = []) => cacheKeyOf(docs);

/** Danh mục đã lập trong phiên (không gọi AI) — để gắn/cắt lại hình sau mỗi lần đề đổi. */
export function cachedSourceInventory(docs: UploadedDocItem[] = []): SourceInventory | undefined {
  return inventoryCache.get(cacheKeyOf(docs));
}

/** Danh mục hình + bảng có số hiệu trong các tệp (một lượt Gemini cho mọi trang). Lỗi → ném lỗi (người gọi quyết định). */
export async function findSourceInventory(docs: UploadedDocItem[], apiKey: string): Promise<SourceInventory> {
  const list = figureSourceDocs(docs);
  if (!list.length) return { figures: [], tables: [] };
  const cacheKey = list.map((d) => d.id).join('|');
  const cached = inventoryCache.get(cacheKey);
  if (cached) return cached;
  const pages: SentPage[] = [];
  const parts: any[] = [];
  for (const d of list) {
    const doc = await openDoc(getCachedFile(d.id)!);
    try {
      const n = Math.min(MAX_PAGES_PER_DOC, doc.numPages);
      for (let k = 1; k <= n; k++) {
        const canvas = await doc.render(k, (pw, ph) => INVENTORY_PAGE_LONG_EDGE / Math.max(pw, ph));
        pages.push({ docId: d.id, docName: d.name, page: k });
        parts.push({ text: `TRANG ${pages.length} (${d.name}, trang ${k}):` }, { inlineData: { mimeType: 'image/jpeg', data: jpegBase64(canvas) } });
      }
    } finally {
      doc.close();
    }
  }
  const { data } = await fetchGeminiWithFallback(
    { contents: [{ parts: [{ text: buildInventoryPrompt(pages.length) }, ...parts] }] },
    apiKey,
    { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 16384 },
  );
  const raw = extractTextFromGeminiResponse(data);
  const inventory = parseSourceInventory(safeJsonParse(raw), pages);
  inventoryCache.set(cacheKey, inventory);
  return inventory;
}

/** Cắt hình từ trang gốc, dựng ở tỉ lệ đủ nét; trả ảnh JPEG để gắn vào câu. */
const cropCache = new Map<string, MaterialImage>();

export async function cropSourceFigure(fig: SourceFigure): Promise<MaterialImage> {
  const ck = `${fig.docId}|${fig.number}|${fig.box.join(',')}`;
  const hit = cropCache.get(ck);
  if (hit) return hit;
  const file = getCachedFile(fig.docId);
  if (!file) throw new Error(`Tệp "${fig.docName}" không còn trong phiên — tải lại tệp để cắt ${fig.label}.`);
  const doc = await openDoc(file);
  let page: HTMLCanvasElement;
  try {
    page = await doc.render(fig.page, (pw, ph) => cropRenderScale(fig.box, pw, ph));
  } finally {
    doc.close();
  }
  const { sx, sy, sw, sh } = boxToPixels(fig.box, page.width, page.height);
  const size = fitLongEdge(sw, sh);
  const out = canvasOf(size.width, size.height);
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(page, sx, sy, sw, sh, 0, 0, out.width, out.height);
  const image = { dataUrl: out.toDataURL('image/jpeg', 0.9), width: out.width, height: out.height };
  cropCache.set(ck, image);
  return image;
}
