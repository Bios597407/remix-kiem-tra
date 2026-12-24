import type { ChuDeItem, ExamConfig, StudyGuideData } from '../types/exam';
import { fetchGeminiWithFallback, extractTextFromGeminiResponse } from './geminiModels';
import { translateErrorToVietnamese } from '../services/aiGenerator';
import { readLessons } from './lessons';
import { LEVELS, LEVEL_NAMES } from './examPlan';

/**
 * Nhờ AI viết đề cương ôn tập cho học sinh từ bài học, yêu cầu cần đạt và nội dung SGK.
 * Không gửi câu hỏi trong đề: đề cương phát trước giờ kiểm tra thì không được để lộ đề.
 */
export async function generateAIStudyGuide(config: ExamConfig, lessons: Array<{ ten: string; yccd: string[] }>): Promise<StudyGuideData> {
  const apiKey = (localStorage.getItem('exam_ai_gemini_key_v2') || (import.meta.env.VITE_GEMINI_API_KEY as string) || '').trim();
  if (!apiKey) throw new Error('Chưa có mã Gemini API Key. Bấm “Cấu hình AI” ở đầu trang để dán mã.');
  if (!lessons.length) throw new Error('Chưa có bài học nào. Hãy nhập tên bài, yêu cầu cần đạt hoặc tải SGK trước.');

  const prompt = `
Bạn là giáo viên môn ${config.customSubject || config.subject} lớp ${config.grade}, soạn ĐỀ CƯƠNG ÔN TẬP phát cho học sinh trước giờ kiểm tra.

BÀI HỌC VÀ YÊU CẦU CẦN ĐẠT (chỉ viết trong phạm vi này):
${lessons.map((l) => `* ${l.ten}\n${l.yccd.map((y) => `  - ${y}`).join('\n') || '  - (chưa ghi yêu cầu cần đạt)'}`).join('\n')}

NỘI DUNG SGK, TÀI LIỆU GIÁO VIÊN NẠP (${config.textbook}):
${(config.readingPassage || '').slice(0, 40000) || '(không có)'}

YÊU CẦU:
- Có nội dung SGK thì lấy đúng khái niệm, công thức, số liệu trong đó; không tự thêm kiến thức ngoài phạm vi các bài trên.
- Môn, bài không có công thức thì để "keyFormulas": []. Không bịa cho đủ mục.
- Không nói về đề kiểm tra sắp tới, không đoán câu hỏi. Ví dụ minh họa phải là ví dụ mới.
- Công thức viết LaTeX trong dấu $...$.

Trả về duy nhất một JSON:
{
  "coreConcepts": [{ "term": "khái niệm", "definition": "ngắn gọn, đúng SGK" }],
  "keyFormulas": [{ "name": "tên", "formula": "$...$", "note": "điều kiện áp dụng" }],
  "trapList": [{ "trapType": "chỗ dễ nhầm", "description": "nhầm thế nào, vì sao", "avoidanceTip": "cách tránh" }],
  "commonMistakes": ["lỗi hay gặp khi làm bài"],
  "reviewTips": ["việc cụ thể học sinh nên làm để ôn"]
}`;
  let parsed: Partial<StudyGuideData>;
  try {
    const { data } = await fetchGeminiWithFallback({ contents: [{ parts: [{ text: prompt }] }] }, apiKey,
      { temperature: 0.4, responseMimeType: 'application/json', maxOutputTokens: 8192 });
    parsed = JSON.parse((extractTextFromGeminiResponse(data) || '').trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
  } catch (error) {
    throw new Error(error instanceof SyntaxError ? 'AI trả lời không đúng dạng. Hãy bấm lại.' : translateErrorToVietnamese(error instanceof Error ? error.message : String(error)));
  }
  const list = <T,>(value: T[] | undefined): T[] => (Array.isArray(value) ? value.filter(Boolean) : []);
  const guide: StudyGuideData = {
    topicTitle: lessons.map((l) => l.ten).join('; '),
    coreConcepts: list(parsed?.coreConcepts), keyFormulas: list(parsed?.keyFormulas), trapList: list(parsed?.trapList),
    commonMistakes: list(parsed?.commonMistakes), reviewTips: list(parsed?.reviewTips),
  };
  if (!guide.coreConcepts.length && !guide.keyFormulas.length && !guide.trapList?.length) throw new Error('AI chưa viết được nội dung nào. Hãy bấm lại.');
  return guide;
}

/** Bài và yêu cầu cần đạt thật của lớp đang soạn, chia theo mức. Lấy từ ma trận, chưa có ma trận thì đọc hai ô nhập tay. */
export function lessonsToReview(config: ExamConfig, chuDeList: ChuDeItem[]) {
  const units = chuDeList.flatMap((c) => c.noiDung).map((n) => ({
    ten: n.ten, levels: LEVELS.map((v) => ({ name: LEVEL_NAMES[v], yccd: n.yccd.filter((y) => y.mucToiDa === v).map((y) => y.noiDung) })),
  }));
  const lessons = units.length ? units : readLessons(config).lessons.map((l) => ({ ten: l.ten, levels: LEVELS.map((v) => ({ name: LEVEL_NAMES[v], yccd: l.yccd[v] })) }));
  return lessons.map((l) => ({ ...l, levels: l.levels.filter((v) => v.yccd.length) }));
}
