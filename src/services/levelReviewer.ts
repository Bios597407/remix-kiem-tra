import { CognitiveLevel, ExamConfig, LevelReview, QuestionItem } from '../types/exam';
import { extractTextFromGeminiResponse, fetchGeminiWithFallback, safeJsonParse } from '../utils/geminiModels';
import { levelFromText, partOfQuestion, questionContentHash } from '../utils/examPrinciples';
import { resolveApiKey } from './aiGenerator';

/**
 * LƯỢT PHẢN BIỆN ĐỘC LẬP (nguyên tắc 6) — gọi Gemini RIÊNG sau khi sinh đề, prompt khác hẳn prompt sinh đề.
 * Người phản biện KHÔNG được thấy mức của ma trận/nhãn mức của câu (chấm mù), chỉ thấy nội dung câu.
 * Trả kết quả gắn vào từng câu kèm dấu nội dung; lỗi mạng → ném lỗi (không bao giờ coi là đạt).
 */

const PART_NAME: Record<string, string> = {
  part1: 'Trắc nghiệm nhiều lựa chọn',
  part2: 'Đúng/Sai (4 ý)',
  part3: 'Trả lời ngắn',
  part4: 'Tự luận',
};

export function buildReviewPrompt(questions: QuestionItem[], config: Pick<ExamConfig, 'subject' | 'grade'>): string {
  const items = questions.map((q, i) => ({
    stt: i + 1,
    id: q.id,
    dang: PART_NAME[partOfQuestion(q)],
    cau_hoi: q.question,
    phuong_an: q.options?.length ? q.options : undefined,
    cac_y: q.subItems?.length ? q.subItems.map((s) => ({ y: s.label, noi_dung: s.statement })) : undefined,
    y_tu_luan: q.essayParts?.length ? q.essayParts.map((p) => p.question) : undefined,
    hoc_lieu: q.material ? { loai: q.material.type, tieu_de: q.material.title, bang: q.material.table, do_thi: q.material.chart } : undefined,
  }));
  return `Bạn là NGƯỜI PHẢN BIỆN ĐỘC LẬP đề kiểm tra môn ${config.subject}, lớp ${config.grade} (Chương trình GDPT 2018, Công văn 7991).
Bạn KHÔNG phải người ra đề và KHÔNG được biết mức độ mà người ra đề dự kiến. Hãy tự đánh giá từng câu dựa trên yêu cầu tư duy thực tế mà học sinh phải thực hiện:
- "Biet": nhận biết, nhắc lại, nêu được thông tin có sẵn.
- "Hieu": giải thích, so sánh, phân loại, suy luận một bước trong tình huống quen thuộc.
- "VanDung": vận dụng vào tình huống mới/thực tế, phân tích số liệu, suy luận nhiều bước, giải quyết vấn đề.
Với câu Đúng/Sai, chấm RIÊNG từng ý a, b, c, d. Với các dạng khác, chấm mức cao nhất mà câu đòi hỏi.
Đồng thời phát hiện:
- "trickyWording": chỗ diễn đạt đánh đố/gây nhiễu (phủ định kép, câu chữ mập mờ, bẫy câu chữ, thiếu dữ kiện, gài bẫy đơn vị không nêu). Để "" nếu không có.
- "unrealistic": chỗ tình huống/số liệu xa rời thực tế hoặc hư cấu (thiết bị, quy trình, số liệu không hợp lí). Để "" nếu không có.

DANH SÁCH CÂU HỎI (JSON):
${JSON.stringify(items, null, 1)}

Trả về DUY NHẤT một mảng JSON, mỗi phần tử ứng với một câu (đủ ${items.length} câu, giữ nguyên "id"):
[{"id": "...", "level": "Biet" | "Hieu" | "VanDung", "subLevels": {"a": "...", "b": "...", "c": "...", "d": "..."} (BẮT BUỘC đủ mọi ý với câu Đúng/Sai; mỗi giá trị là "Biet" | "Hieu" | "VanDung", chấm độc lập từng ý), "trickyWording": "", "unrealistic": "", "note": "lí do ngắn gọn"}]`;
}

function toLevel(value: unknown): CognitiveLevel | undefined {
  const raw = String(value ?? '').trim();
  if (raw === 'Biet' || raw === 'Hieu' || raw === 'VanDung') return raw;
  return levelFromText(raw);
}

/** Gắn kết quả phản biện vào câu; câu không được chấm → missing (vẫn khóa). */
export function applyReviewResult(questions: QuestionItem[], parsed: unknown, at = Date.now()): QuestionItem[] {
  const arr: any[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? (Object.values(parsed as object).find(Array.isArray) as any[]) ?? []
      : [];
  const byId = new Map<string, any>();
  arr.forEach((r) => { if (r && typeof r === 'object' && r.id !== undefined) byId.set(String(r.id), r); });
  return questions.map((q) => {
    const r = byId.get(q.id);
    const hash = questionContentHash(q);
    let review: LevelReview;
    const level = toLevel(r?.level);
    if (!r || !level) {
      review = { hash, missing: true, at };
    } else {
      const subLevels = r.subLevels && typeof r.subLevels === 'object'
        ? Object.fromEntries(Object.entries(r.subLevels).map(([k, v]) => [String(k).trim().toLowerCase().replace(/[^a-d]/g, '').slice(0, 1), toLevel(v)]).filter(([, v]) => v)) as Record<string, CognitiveLevel>
        : undefined;
      // Câu Đúng/Sai chấm theo TỪNG ý (luật a Biết – b Hiểu – c, d Vận dụng): thiếu mức của ý nào → chưa chấm (vẫn khóa).
      const labels = partOfQuestion(q) === 'part2'
        ? (q.subItems ?? []).map((sub, i) => (String(sub.label || 'abcd'[i]).trim().toLowerCase().replace(/[^a-d]/g, '').slice(0, 1) || 'abcd'[i]))
        : [];
      if (labels.some((label) => !subLevels?.[label])) {
        return { ...q, levelReview: { hash, missing: true, at } };
      }
      review = {
        hash,
        level,
        subLevels: subLevels && Object.keys(subLevels).length ? subLevels : undefined,
        trickyWording: String(r.trickyWording ?? '').trim() || undefined,
        unrealistic: String(r.unrealistic ?? '').trim() || undefined,
        note: String(r.note ?? '').trim() || undefined,
        at,
      };
    }
    return { ...q, levelReview: review };
  });
}

export async function reviewQuestionLevels(
  questions: QuestionItem[],
  config: Pick<ExamConfig, 'subject' | 'grade'>,
  apiKey?: string
): Promise<QuestionItem[]> {
  const key = resolveApiKey(apiKey);
  if (!key) throw new Error('Chưa có Gemini API Key để chạy phản biện mức nhận thức.');
  const prompt = buildReviewPrompt(questions, config);
  const { data } = await fetchGeminiWithFallback(
    { contents: [{ parts: [{ text: prompt }] }] },
    key,
    { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 16384 }
  );
  const raw = extractTextFromGeminiResponse(data);
  if (!raw) throw new Error('Phản biện không trả nội dung.');
  const parsed = safeJsonParse(raw);
  if (!parsed) throw new Error('Không đọc được kết quả phản biện.');
  return applyReviewResult(questions, parsed);
}
