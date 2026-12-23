/**
 * Đọc chữ SGK từ ảnh chụp/PDF scan: CHỈ bằng "AI đọc trang" (Gemini chép nguyên văn từng trang, kể cả chữ trong
 * sơ đồ, bảng — src/services/aiPageReader.ts). Không có khóa Gemini → không đọc (tệp không tính là đọc được).
 * Trang AI lỗi → để trống, ghi lí do; giáo viên đọc lại bằng AI, tự dán chữ rồi soát, hoặc bỏ trang.
 * Mọi trang BẮT BUỘC giáo viên soát với ảnh gốc trước khi tài liệu được dùng tạo đề.
 * pdf.js (dựng ảnh trang, đọc lớp chữ PDF thường) và tài nguyên giải mã của nó do chính ứng dụng phục vụ
 * (xem vite.config.ts) — không gọi CDN lúc chạy.
 */
import type { OcrInfo, OcrPage } from '../types/exam';
import {
  AI_PAGE_IMAGE_WIDTH, PageReadCancelled, aiErrorPage, aiReadPage, describeAiPageError, readPageImageWithAi, readPagesWithAi,
  type PageImage,
} from '../services/aiPageReader';

/** Số trang tối đa AI đọc cho một tệp (tránh gửi cả cuốn sách). */
export const OCR_MAX_PAGES = 30;

/** Đường dẫn tài nguyên giải mã PDF của pdf.js tự phục vụ — phải khớp OCR_ASSETS trong vite.config.ts. */
const PDF_WASM_PATH = 'ocr/pdfjs-wasm/';

const assetUrl = (rel: string) => new URL(`${import.meta.env.BASE_URL}${rel}`, window.location.href).href;

export interface OcrProgress {
  fileName: string;
  /** Trang đang đọc (= số trang đã xong + 1). */
  page: number;
  /** Số trang sẽ đọc. */
  totalPages: number;
  /** Tiến độ của trang hiện tại 0–1. */
  pageProgress: number;
  status: string;
}

export interface AiReadOptions {
  apiKey: string;
  onProgress?: (p: OcrProgress) => void;
  signal?: AbortSignal;
  maxPages?: number;
}

export class OcrCancelledError extends Error {
  constructor() {
    super('Đã hủy AI đọc trang.');
    this.name = 'OcrCancelledError';
  }
}

/** Lỗi hủy giữa chừng nhưng đã có trang đọc xong: mang theo kết quả một phần. */
export class OcrPartialError extends OcrCancelledError {
  constructor(public info: OcrInfo) {
    super();
  }
}

// ---------------- pdf.js (tự phục vụ, tải lười) ----------------

type PdfjsModule = typeof import('pdfjs-dist');
let pdfjsPromise: Promise<PdfjsModule> | null = null;

async function getPdfjs(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [pdfjs, worker] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    })().catch((e) => {
      pdfjsPromise = null;
      throw e;
    });
  }
  return pdfjsPromise;
}

export async function loadPdf(data: ArrayBuffer) {
  const pdfjs = await getPdfjs();
  return pdfjs.getDocument({ data: new Uint8Array(data), wasmUrl: assetUrl(PDF_WASM_PATH) }).promise;
}

export type LoadedPdf = Awaited<ReturnType<typeof loadPdf>>;

/** Lớp chữ của từng trang PDF (rỗng với trang scan). */
export async function pdfTextPages(pdf: LoadedPdf): Promise<string[]> {
  const out: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const tc = await page.getTextContent();
    out.push(tc.items.map((it) => ('str' in it ? it.str : '')).filter(Boolean).join(' '));
    page.cleanup();
  }
  return out;
}

// ---------------- Dựng ảnh trang ----------------

async function loadImage(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(file);
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

/** Vẽ một trang PDF ra canvas (rộng ~targetWidth px). */
async function renderPdfPage(pdf: LoadedPdf, pageNo: number, targetWidth = AI_PAGE_IMAGE_WIDTH): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNo);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(3, Math.max(1, targetWidth / base.width));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  page.cleanup();
  return canvas;
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.85): PageImage {
  const url = canvas.toDataURL('image/jpeg', quality);
  return { base64: url.slice(url.indexOf(',') + 1), mimeType: 'image/jpeg' };
}

/** Ảnh trang PDF (JPEG ~1800px) để gửi AI đọc. */
export async function renderPdfPageImage(pdf: LoadedPdf, pageNo: number, targetWidth = AI_PAGE_IMAGE_WIDTH): Promise<PageImage> {
  const canvas = await renderPdfPage(pdf, pageNo, targetWidth);
  try {
    return canvasToJpeg(canvas);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** Ảnh chụp → JPEG (cạnh dài tối đa ~2000px) để gửi AI đọc. */
async function imageFileToJpeg(file: File, maxSide = 2000): Promise<PageImage> {
  const img = await loadImage(file);
  try {
    const s = Math.min(1, maxSide / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * s));
    canvas.height = Math.max(1, Math.round(img.height * s));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
    const out = canvasToJpeg(canvas);
    canvas.width = canvas.height = 0;
    return out;
  } finally {
    img.close();
  }
}

// ---------------- AI đọc trang (Gemini) ----------------

type ScanSource = { kind: 'pdf'; pdf: LoadedPdf } | { kind: 'image'; file: File };

/**
 * AI đọc từng trang (Gemini, tối đa 3 trang cùng lúc, thử lại lỗi tạm thời); trang lỗi để trống kèm lí do.
 * Mọi trang có reviewed=false: giáo viên phải soát trước khi tài liệu được dùng tạo đề.
 */
export async function readScanWithAi(source: ScanSource, fileName: string, opts: AiReadOptions): Promise<OcrInfo> {
  const totalInFile = source.kind === 'pdf' ? source.pdf.numPages : 1;
  const total = Math.min(totalInFile, opts.maxPages ?? OCR_MAX_PAGES);
  const info = (pages: OcrPage[], aiModel: string | undefined, extra: Partial<OcrInfo> = {}): OcrInfo =>
    ({ engine: 'gemini', lang: 'vie', pages, totalPages: totalInFile, at: Date.now(), ...(aiModel ? { aiModel } : {}), ...extra });
  try {
    const r = await readPagesWithAi({
      fileName,
      totalPages: total,
      signal: opts.signal,
      onProgress: opts.onProgress,
      renderPage: (n) => (source.kind === 'pdf' ? renderPdfPageImage(source.pdf, n) : imageFileToJpeg(source.file)),
      aiRead: (image, n, signal) => readPageImageWithAi(image, { pageNo: n, totalPages: total, fileName }, opts.apiKey, signal),
    });
    return info(r.pages, r.aiModel, totalInFile > total ? { truncated: true } : {});
  } catch (e) {
    if (e instanceof PageReadCancelled) {
      if (e.pages.length) throw new OcrPartialError(info(e.pages, e.aiModel, { cancelled: true, truncated: totalInFile > e.pages.length }));
      throw new OcrCancelledError();
    }
    throw e;
  }
}

/**
 * "Đọc lại trang này bằng AI" (khung Xem & soát chữ): trả trang mới CHƯA soát. AI lỗi → trang lỗi (chữ trống, có lí do).
 * Hủy (đóng khung) → ném lỗi hủy.
 */
export async function rereadPageWithAi(file: File, pageNo: number, apiKey: string, signal?: AbortSignal): Promise<OcrPage> {
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
  try {
    if (isImage) {
      const r = await readPageImageWithAi(await imageFileToJpeg(file), { pageNo: 1, totalPages: 1, fileName: file.name }, apiKey, signal);
      return aiReadPage(pageNo, r.text);
    }
    const pdf = await loadPdf(await file.arrayBuffer());
    try {
      const image = await renderPdfPageImage(pdf, pageNo);
      const r = await readPageImageWithAi(image, { pageNo, totalPages: pdf.numPages, fileName: file.name }, apiKey, signal);
      return aiReadPage(pageNo, r.text);
    } finally {
      void pdf.destroy();
    }
  } catch (e) {
    if (signal?.aborted) throw e;
    return aiErrorPage(pageNo, describeAiPageError(e));
  }
}

/** Ảnh xem trước một trang của tệp gốc (chỉ khi tệp còn trong bộ nhớ phiên làm việc). */
export async function pagePreviewUrl(file: File, pageNo: number): Promise<string> {
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name)) return URL.createObjectURL(file);
  const pdf = await loadPdf(await file.arrayBuffer());
  try {
    const canvas = await renderPdfPage(pdf, pageNo, 1100);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    void pdf.destroy();
  }
}
