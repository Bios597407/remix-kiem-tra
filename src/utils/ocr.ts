/**
 * Đọc chữ SGK từ ảnh chụp/PDF scan NGAY TRÊN MÁY bằng tesseract.js (OCR cục bộ, không dùng AI).
 * - Không dùng Gemini để đọc chữ: AI có thể "đọc" ra câu không có trong sách, phá luật chống bịa trích dẫn.
 * - Mọi tài nguyên (worker, lõi wasm, dữ liệu tiếng Việt, pdf.js) do chính ứng dụng phục vụ (xem vite.config.ts),
 *   chỉ tải khi cần OCR — không gọi CDN lúc chạy.
 */
import type { OcrInfo, OcrPage } from '../types/exam';

/** Số trang tối đa đọc chữ cho một tệp (tránh treo máy với cả cuốn sách). */
export const OCR_MAX_PAGES = 30;
export const OCR_LANG = 'vie';

/** Đường dẫn tài nguyên tự phục vụ — phải khớp OCR_ASSETS trong vite.config.ts. */
const OCR_ASSET_PATHS = {
  worker: 'ocr/tesseract/worker.min.js',
  coreSimd: 'ocr/tesseract/tesseract-core-simd-lstm.wasm.js',
  core: 'ocr/tesseract/tesseract-core-lstm.wasm.js',
  lang: 'ocr/lang',
  pdfWasm: 'ocr/pdfjs-wasm/',
};

const assetUrl = (rel: string) => new URL(`${import.meta.env.BASE_URL}${rel}`, window.location.href).href;

export interface OcrProgress {
  fileName: string;
  /** Trang đang đọc (1-based). */
  page: number;
  /** Số trang sẽ đọc. */
  totalPages: number;
  /** Tiến độ của trang hiện tại 0–1. */
  pageProgress: number;
  status: string;
}

export interface OcrOptions {
  onProgress?: (p: OcrProgress) => void;
  signal?: AbortSignal;
  maxPages?: number;
}

export class OcrCancelledError extends Error {
  constructor() {
    super('Đã hủy đọc chữ từ ảnh.');
    this.name = 'OcrCancelledError';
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
  return pdfjs.getDocument({ data: new Uint8Array(data), wasmUrl: assetUrl(OCR_ASSET_PATHS.pdfWasm) }).promise;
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

// ---------------- tesseract.js (tự phục vụ, tải lười) ----------------

type TesseractWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>;
let workerPromise: Promise<TesseractWorker> | null = null;
let currentLogger: ((m: { status: string; progress: number }) => void) | null = null;

/** Trình duyệt có WebAssembly SIMD không (chọn lõi nhanh hơn). Cùng phép thử với wasm-feature-detect. */
function wasmSimdSupported(): boolean {
  try {
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch {
    return false;
  }
}

async function getWorker(): Promise<TesseractWorker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, OEM } = await import('tesseract.js');
      return createWorker(OCR_LANG, OEM.LSTM_ONLY, {
        workerPath: assetUrl(OCR_ASSET_PATHS.worker),
        corePath: assetUrl(wasmSimdSupported() ? OCR_ASSET_PATHS.coreSimd : OCR_ASSET_PATHS.core),
        langPath: assetUrl(OCR_ASSET_PATHS.lang),
        gzip: true,
        logger: (m: { status: string; progress: number }) => currentLogger?.(m),
      });
    })().catch((e) => {
      workerPromise = null;
      throw e;
    });
  }
  return workerPromise;
}

/** Dừng hẳn worker (dùng khi hủy: lần OCR sau tạo worker mới). */
async function killWorker(): Promise<void> {
  const p = workerPromise;
  workerPromise = null;
  if (!p) return;
  try {
    (await p).terminate();
  } catch {
    /* bỏ qua */
  }
}

const STATUS_VI: Record<string, string> = {
  'loading tesseract core': 'Đang nạp bộ đọc chữ',
  'initializing tesseract': 'Đang khởi động bộ đọc chữ',
  'loading language traineddata': 'Đang nạp dữ liệu tiếng Việt',
  'loading language traineddata (from cache)': 'Đang nạp dữ liệu tiếng Việt',
  'initializing api': 'Đang khởi động bộ đọc chữ',
  'recognizing text': 'Đang đọc chữ',
};

/** Thang xám + phóng ~2x khi ảnh nhỏ (đo trên dữ liệu thử: giảm lỗi ký tự với ảnh ~900px). */
function preprocess(source: CanvasImageSource, width: number, height: number, scale: number): HTMLCanvasElement {
  const maxSide = 4200;
  const s = Math.min(scale, maxSide / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * s));
  canvas.height = Math.max(1, Math.round(height * s));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const y = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = y;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new OcrCancelledError();
}

async function recognizeCanvas(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<{ text: string; confidence: number }> {
  throwIfAborted(signal);
  const worker = await getWorker();
  throwIfAborted(signal);
  // Hủy: dừng hẳn worker và trả lỗi ngay (không chờ worker trả lời)
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      void killWorker();
      reject(new OcrCancelledError());
    };
  });
  aborted.catch(() => {});
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const { data } = await Promise.race([worker.recognize(canvas), aborted]);
    throwIfAborted(signal);
    return { text: (data.text || '').replace(/[ \t]+\n/g, '\n').trim(), confidence: Math.round(data.confidence || 0) };
  } catch (e) {
    if (signal?.aborted) throw new OcrCancelledError();
    throw e;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

function makeInfo(pages: OcrPage[], totalPages: number, extra: Partial<OcrInfo> = {}): OcrInfo {
  return { engine: 'tesseract.js', lang: OCR_LANG, pages, totalPages, at: Date.now(), ...extra };
}

/** Lỗi hủy giữa chừng nhưng đã có trang đọc xong: mang theo kết quả một phần. */
export class OcrPartialError extends OcrCancelledError {
  constructor(public info: OcrInfo) {
    super();
  }
}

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

/** Đọc chữ một ảnh (png/jpg/webp). */
export async function ocrImageFile(file: File, opts: OcrOptions = {}): Promise<OcrInfo> {
  const report = (pageProgress: number, status: string) =>
    opts.onProgress?.({ fileName: file.name, page: 1, totalPages: 1, pageProgress, status });
  currentLogger = (m) => report(m.status === 'recognizing text' ? m.progress : 0, STATUS_VI[m.status] ?? m.status);
  try {
    report(0, 'Đang chuẩn bị ảnh');
    const img = await loadImage(file);
    const canvas = preprocess(img.source, img.width, img.height, img.width < 1400 ? 2 : 1);
    img.close();
    const r = await recognizeCanvas(canvas, opts.signal);
    return makeInfo([{ page: 1, text: r.text, rawText: r.text, confidence: r.confidence }], 1);
  } finally {
    currentLogger = null;
  }
}

/** Vẽ một trang PDF ra canvas (rộng ~2000px, đủ nét cho OCR). */
async function renderPdfPage(pdf: LoadedPdf, pageNo: number, targetWidth = 2000): Promise<HTMLCanvasElement> {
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

/** Đọc chữ từng trang của PDF scan (tối đa OCR_MAX_PAGES trang). */
export async function ocrPdf(pdf: LoadedPdf, fileName: string, opts: OcrOptions = {}): Promise<OcrInfo> {
  const maxPages = opts.maxPages ?? OCR_MAX_PAGES;
  const total = Math.min(pdf.numPages, maxPages);
  const pages: OcrPage[] = [];
  let pageNo = 1;
  const report = (pageProgress: number, status: string) =>
    opts.onProgress?.({ fileName, page: pageNo, totalPages: total, pageProgress, status });
  currentLogger = (m) => report(m.status === 'recognizing text' ? m.progress : 0, STATUS_VI[m.status] ?? m.status);
  try {
    for (pageNo = 1; pageNo <= total; pageNo++) {
      throwIfAborted(opts.signal);
      report(0, 'Đang dựng ảnh trang');
      const rendered = await renderPdfPage(pdf, pageNo);
      const canvas = preprocess(rendered, rendered.width, rendered.height, 1);
      rendered.width = rendered.height = 0;
      const r = await recognizeCanvas(canvas, opts.signal);
      canvas.width = canvas.height = 0;
      pages.push({ page: pageNo, text: r.text, rawText: r.text, confidence: r.confidence });
    }
  } catch (e) {
    if (e instanceof OcrCancelledError && pages.length) {
      throw new OcrPartialError(makeInfo(pages, pdf.numPages, { cancelled: true, truncated: pdf.numPages > pages.length }));
    }
    throw e;
  } finally {
    currentLogger = null;
  }
  return makeInfo(pages, pdf.numPages, pdf.numPages > total ? { truncated: true } : {});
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
