/**
 * "AI đọc trang": Gemini CHÉP NGUYÊN VĂN chữ in trên từng trang SGK scan (kể cả chữ trong sơ đồ, bảng).
 * - Cách DUY NHẤT để đọc ảnh/PDF scan (đã gỡ máy đọc chữ cục bộ). Không có khóa Gemini → không đọc.
 * - Trang AI lỗi (sau khi thử lại), bị chặn, từ chối chép (RECITATION) → trang để TRỐNG, ghi lí do; giáo viên
 *   đọc lại bằng AI, tự gõ/dán chữ rồi soát, hoặc bấm "Bỏ trang này".
 * - CHỐNG BỊA: mọi trang phải được giáo viên so với ảnh gốc và bấm "Tôi đã soát trang này"; chưa soát thì
 *   tài liệu chưa được coi là có chữ đọc được (sourceMatcher.readableDocs / sourceGateError). Luật dò trích dẫn không đổi.
 * Phần điều phối nhận hàm dựng ảnh/gọi AI từ ngoài vào (để kiểm thử không gọi mạng).
 */
import type { OcrPage } from '../types/exam';
import type { OcrProgress } from '../utils/ocr';
import { extractTextFromGeminiResponse, fetchGeminiWithFallback } from '../utils/geminiModels';

/** Số trang gọi AI cùng lúc. */
export const AI_PAGE_CONCURRENCY = 3;
/** Số lần thử lại khi lỗi tạm thời (quá tải, mạng chập chờn). */
export const AI_PAGE_RETRIES = 1;
/** Bề rộng ảnh trang gửi AI (px) — đủ nét để đọc chữ nhỏ trong sơ đồ, chú thích. */
export const AI_PAGE_IMAGE_WIDTH = 1800;

/** Lời nhắc chép nguyên văn một trang (in nguyên văn trong báo cáo / kiểm thử). */
export const AI_PAGE_READ_PROMPT = `Bạn là máy CHÉP NGUYÊN VĂN trang sách giáo khoa tiếng Việt từ ảnh scan. Nhiệm vụ duy nhất: chép lại MỌI CHỮ IN trên trang, đúng từng chữ, từng dấu.

QUY TẮC:
1. Chép theo thứ tự đọc: nội dung cột chính trước (từ trên xuống dưới); sau đó mới đến các khung bên/hộp hoạt động, mỗi khung bắt đầu bằng dòng nhãn trong ngoặc vuông đúng tên in trên khung, ví dụ "[Khám phá]", "[Kết nối năng lực]", "[Luyện tập]", "[Vận dụng]", "[Thông tin bổ sung]", "[Em có biết]".
2. Giữ nguyên tiêu đề, số mục (I, II, 1., 2., a), b)...), gạch đầu dòng, xuống dòng theo đoạn.
3. SƠ ĐỒ: chép chữ trong các ô thành dòng "[Sơ đồ – Hình x.y] Ô 1 → Ô 2 → Ô 3 → ..." theo đúng chiều mũi tên; chữ trong ô chép đủ, kể cả phần trong ngoặc. Nhánh rẽ ghi rõ, ví dụ: "Kiểm tra: Đạt → Lắp ráp; Chưa đạt → quay lại Gia công tạo hình sản phẩm". Không rõ số hình thì ghi "[Sơ đồ]".
4. BẢNG: mỗi hàng một dòng dạng "| ô | ô | ô |", hàng tiêu đề trước; ô gộp/trống ghi "|  |".
5. Chú thích hình ("Hình 11.1. ...", "a) ...", "b) ...") chép nguyên văn.
6. KHÔNG thêm chữ không in trên trang, KHÔNG sửa chính tả, KHÔNG tóm tắt, KHÔNG diễn giải, KHÔNG giải bài tập, KHÔNG mô tả hình ảnh.
7. BỎ: chữ hình mờ/watermark (ví dụ "KẾT NỐI TRI THỨC VỚI CUỘC SỐNG"), chữ nằm trong ảnh chụp (số trên thước, nhãn máy, biển hiệu, chữ trên sản phẩm), số trang đứng một mình ở lề.
8. Chữ không đọc rõ thì ghi "[?]" tại chỗ đó, không đoán.
9. Trả về VĂN BẢN THUẦN (không markdown, không \`\`\`, không lời dẫn hay nhận xét). Trang không có chữ in thì trả về chuỗi rỗng.`;

export function buildPageReadPrompt(pageNo: number, totalPages: number, fileName: string): string {
  return `${AI_PAGE_READ_PROMPT}\n\nẢnh đính kèm: trang ${pageNo}/${totalPages} của tệp "${fileName}".`;
}

export interface PageImage {
  base64: string;
  mimeType: string;
}

export function buildPageReadRequestBody(prompt: string, image: PageImage) {
  return { contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: image.mimeType, data: image.base64 } }] }] };
}

/** Bóc chữ từ phản hồi Gemini; phản hồi bị chặn/cắt cụt → lỗi (trang để trống kèm lí do, không dùng chữ dở dang). */
export function parsePageReadResponse(data: unknown): string {
  const d = data as { candidates?: Array<{ finishReason?: string }>; promptFeedback?: { blockReason?: string } };
  const cand = d?.candidates?.[0];
  if (!cand) throw new Error(`AI không trả lời${d?.promptFeedback?.blockReason ? ` (bị chặn: ${d.promptFeedback.blockReason})` : ''}`);
  const reason = String(cand.finishReason ?? 'STOP');
  if (reason === 'MAX_TOKENS') throw new Error('AI chép chưa hết trang (vượt giới hạn độ dài)');
  if (reason !== 'STOP' && reason !== 'FINISH_REASON_UNSPECIFIED') throw new Error(`AI dừng chép (lí do: ${reason})`);
  return extractTextFromGeminiResponse(data)
    .replace(/^\s*```[a-z]*\s*\n?/i, '')
    .replace(/\n?\s*```\s*$/i, '')
    .replace(/\r\n?/g, '\n')
    .trim();
}

/** Lỗi tạm thời (quá tải, giới hạn tốc độ, mạng) — đáng thử lại. */
export function isTransientAiError(message: string): boolean {
  return /\b(429|500|502|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded|DEADLINE_EXCEEDED|failed to fetch|network|timeout/i.test(message);
}

/** Lỗi không thể khắc phục bằng thử lại (khóa sai, không có quyền) — các trang còn lại đọc bằng máy luôn. */
export function isFatalAiError(message: string): boolean {
  return /API[_ ]?KEY[_ ]?INVALID|API key not valid|PERMISSION_DENIED|\b(401|403)\b/i.test(message);
}

export const isAbortError = (e: unknown) => (e as { name?: string })?.name === 'AbortError' || (e as { name?: string })?.name === 'OcrCancelledError';

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Đã hủy.', 'AbortError'));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Đã hủy.', 'AbortError')); }, { once: true });
  });
}

type GeminiFetcher = typeof fetchGeminiWithFallback;

/** Gọi Gemini chép một trang (dùng hạ tầng gọi sẵn có: khóa người dùng, mô hình cấu hình sẵn + dự phòng). */
export async function readPageImageWithAi(
  image: PageImage,
  ctx: { pageNo: number; totalPages: number; fileName: string },
  apiKey: string,
  signal?: AbortSignal,
  fetcher: GeminiFetcher = fetchGeminiWithFallback,
  retryDelayMs = 1500,
): Promise<{ text: string; model: string }> {
  const body = buildPageReadRequestBody(buildPageReadPrompt(ctx.pageNo, ctx.totalPages, ctx.fileName), image);
  let lastErr: unknown;
  for (let attempt = 0; attempt <= AI_PAGE_RETRIES; attempt++) {
    try {
      const { data, usedModel } = await fetcher(body, apiKey, { temperature: 0, responseMimeType: 'text/plain', maxOutputTokens: 16384, signal });
      return { text: parsePageReadResponse(data), model: usedModel };
    } catch (e) {
      if (signal?.aborted || isAbortError(e)) throw e;
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      if (attempt >= AI_PAGE_RETRIES || !isTransientAiError(msg)) break;
      await sleep(retryDelayMs * (attempt + 1), signal);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** Rút gọn lỗi AI để ghi cạnh trang (không lộ khóa). */
export function shortAiError(e: unknown): string {
  const msg = fullAiError(e);
  return msg.length > 160 ? `${msg.slice(0, 157)}…` : msg;
}

const fullAiError = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/key=[^&\s]+/gi, 'key=***');

export function aiReadPage(pageNo: number, text: string): OcrPage {
  return { page: pageNo, text, rawText: text, confidence: 0, source: 'ai', reviewed: false };
}

/** Lí do lỗi một trang, viết cho giáo viên đọc. */
export function describeAiPageError(e: unknown): string {
  const full = fullAiError(e);
  const msg = shortAiError(e);
  if (/RECITATION/i.test(full)) return 'Gemini từ chối chép nguyên văn trang này (bản quyền).';
  if (/bị chặn|SAFETY|BLOCKLIST|PROHIBITED|SPII/i.test(full)) return `Gemini chặn trang này (${msg}).`;
  if (/chưa hết trang|MAX_TOKENS/i.test(full)) return 'AI chép chưa hết trang (trang quá dài).';
  if (isFatalAiError(full)) return 'Khóa Gemini không hợp lệ hoặc không có quyền dùng mô hình.';
  if (isTransientAiError(full)) return `Lỗi mạng hoặc Gemini đang quá tải (${msg}).`;
  return `Lỗi AI: ${msg}`;
}

/** Trang AI đọc lỗi: chữ trống, ghi lí do; chặn tài liệu cho tới khi đọc lại/dán chữ + soát/bỏ trang. */
export function aiErrorPage(pageNo: number, error: string): OcrPage {
  return { page: pageNo, text: '', rawText: '', confidence: 0, source: 'ai', reviewed: false, error };
}

export interface AiReadDeps {
  fileName: string;
  /** Số trang sẽ đọc (đã áp giới hạn OCR_MAX_PAGES). */
  totalPages: number;
  renderPage: (pageNo: number) => Promise<PageImage>;
  aiRead: (image: PageImage, pageNo: number, signal?: AbortSignal) => Promise<{ text: string; model?: string }>;
  onProgress?: (p: OcrProgress) => void;
  signal?: AbortSignal;
  concurrency?: number;
}

export interface AiReadResult {
  pages: OcrPage[];
  aiModel?: string;
  /** Lỗi khiến AI bị tắt cho các trang còn lại (khóa sai...). */
  aiDisabledReason?: string;
}

export class PageReadCancelled extends Error {
  constructor(public pages: OcrPage[], public aiModel?: string) {
    super('Đã hủy AI đọc trang.');
    this.name = 'PageReadCancelled';
  }
}

/**
 * AI đọc lần lượt các trang (tối đa `concurrency` trang cùng lúc); trang lỗi → trang trống có lí do.
 * Khóa sai/không có quyền → các trang còn lại không gọi AI nữa (cùng lí do).
 * Hủy giữa chừng → ném PageReadCancelled mang các trang đã xong (theo số trang).
 */
export async function readPagesWithAi(deps: AiReadDeps): Promise<AiReadResult> {
  const { totalPages, signal } = deps;
  const done = new Map<number, OcrPage>();
  const active = new Set<number>();
  let next = 1;
  let aiModel: string | undefined;
  let aiDisabledReason: string | undefined;

  const report = (status: string) =>
    deps.onProgress?.({ fileName: deps.fileName, page: Math.min(totalPages, done.size + 1), totalPages, pageProgress: 0, status });
  const activeLabel = () => [...active].sort((a, b) => a - b).join(', ');
  const cancelled = () => new PageReadCancelled([...done.values()].sort((a, b) => a.page - b.page), aiModel);

  const readOne = async (pageNo: number) => {
    if (aiDisabledReason) {
      done.set(pageNo, aiErrorPage(pageNo, aiDisabledReason));
      return;
    }
    try {
      const image = await deps.renderPage(pageNo);
      if (signal?.aborted) throw new DOMException('Đã hủy.', 'AbortError');
      const r = await deps.aiRead(image, pageNo, signal);
      if (signal?.aborted) throw new DOMException('Đã hủy.', 'AbortError');
      aiModel ??= r.model;
      done.set(pageNo, aiReadPage(pageNo, r.text));
    } catch (e) {
      if (signal?.aborted || isAbortError(e)) throw e;
      const reason = describeAiPageError(e);
      if (isFatalAiError(fullAiError(e))) aiDisabledReason ??= reason;
      done.set(pageNo, aiErrorPage(pageNo, reason));
    }
  };

  const worker = async () => {
    while (next <= totalPages) {
      if (signal?.aborted) throw cancelled();
      const pageNo = next++;
      active.add(pageNo);
      report(`AI đang đọc trang ${activeLabel()}`);
      try {
        await readOne(pageNo);
      } catch (e) {
        if (signal?.aborted || isAbortError(e)) throw cancelled();
        throw e;
      } finally {
        active.delete(pageNo);
      }
      report(active.size ? `AI đang đọc trang ${activeLabel()}` : `Đã đọc ${done.size}/${totalPages} trang`);
    }
  };

  const n = Math.max(1, Math.min(deps.concurrency ?? AI_PAGE_CONCURRENCY, totalPages));
  const results = await Promise.allSettled(Array.from({ length: n }, worker));
  if (signal?.aborted) throw cancelled();
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) throw failed.reason;
  return { pages: [...done.values()].sort((a, b) => a.page - b.page), aiModel, aiDisabledReason };
}
