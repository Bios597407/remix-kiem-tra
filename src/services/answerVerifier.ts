import { ExamConfig, QuestionItem } from '../types/exam';
import { extractTextFromGeminiResponse, fetchGeminiWithFallback, safeJsonParse } from '../utils/geminiModels';
import { applySolveResult, buildSolvePrompt, SOLVE_BATCH_SIZE, SolveRequest } from '../utils/answerVerification';
import { resolveApiKey } from './aiGenerator';

/**
 * LƯỢT "AI GIẢI LẠI ĐỀ" — gọi Gemini RIÊNG (cấu hình model sẵn có của app: fetchGeminiWithFallback), prompt khác hẳn
 * prompt sinh đề, KHÔNG kèm đáp án/giải thích/barem/nguồn trích. Gom nhiều câu/lượt; câu thiếu trong phản hồi → chưa giải.
 * Lô lỗi mạng → các câu của lô không có kết quả mới; lượt chạy báo lỗi (không bao giờ coi là đạt).
 */

/** Phần request Gemini: lời nhắc + ảnh học liệu gửi kèm (inlineData, cùng cách aiGenerator gửi tệp ảnh). */
export function buildSolveRequestBody(request: SolveRequest) {
  const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [{ text: request.prompt }];
  for (const img of request.images) {
    parts.push({ text: `ẢNH SỐ ${img.index}:` });
    parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
  }
  return { contents: [{ parts }] };
}

export function chunkQuestions<T>(list: T[], size = SOLVE_BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export interface SolveRunResult {
  /** Câu đã gắn answerCheck (chỉ các câu thuộc lô thành công). */
  solved: QuestionItem[];
  /** Lỗi của các lô thất bại (rỗng = mọi lô đều có phản hồi). */
  errors: string[];
}

export async function solveExamQuestions(
  questions: QuestionItem[],
  config: Pick<ExamConfig, 'subject' | 'grade'>,
  apiKey?: string,
  onProgress?: (done: number, total: number) => void
): Promise<SolveRunResult> {
  const key = resolveApiKey(apiKey);
  if (!key) throw new Error('Chưa có Gemini API Key để chạy bước AI giải lại đề.');
  const batches = chunkQuestions(questions);
  const solved: QuestionItem[] = [];
  const errors: string[] = [];
  let done = 0;
  const runBatch = async (batch: QuestionItem[]) => {
    try {
      const request = buildSolvePrompt(batch, config);
      const { data } = await fetchGeminiWithFallback(
        buildSolveRequestBody(request),
        key,
        { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 16384 }
      );
      const raw = extractTextFromGeminiResponse(data);
      if (!raw) throw new Error('AI giải lại đề không trả nội dung.');
      const parsed = safeJsonParse(raw);
      if (!parsed) throw new Error('Không đọc được kết quả AI giải lại đề.');
      solved.push(...applySolveResult(batch, parsed));
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    } finally {
      onProgress?.(++done, batches.length);
    }
  };
  // Hai lô song song để đỡ chờ, không dồn quá nhiều lượt gọi cùng lúc
  for (let i = 0; i < batches.length; i += 2) {
    await Promise.all(batches.slice(i, i + 2).map(runBatch));
  }
  return { solved, errors };
}
