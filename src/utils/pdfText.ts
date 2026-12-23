/**
 * pdf.js tự phục vụ (xem vite.config.ts — không gọi CDN lúc chạy): CHỈ để đọc lớp chữ của PDF thường và phát hiện
 * PDF scan (isScannedPdf trong fileParser.ts). Ảnh/PDF scan không được đọc chữ trong app — tệp gốc gửi thẳng cho
 * Gemini khi ra đề.
 */

/** Đường dẫn tài nguyên giải mã PDF của pdf.js tự phục vụ — phải khớp OCR_ASSETS trong vite.config.ts. */
const PDF_WASM_PATH = 'ocr/pdfjs-wasm/';

const assetUrl = (rel: string) => new URL(`${import.meta.env.BASE_URL}${rel}`, window.location.href).href;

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
