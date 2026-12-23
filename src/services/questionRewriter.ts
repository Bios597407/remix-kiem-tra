/**
 * TỰ SỬA CÂU SAU KHI SINH ĐỀ (gọi Gemini, kèm tệp SGK):
 *  - 'figure': viết lại 1 câu trong mỗi cụm "cứ 3 câu" chưa có câu hình vẽ thành câu dựa trên một Hình CÓ THẬT trong SGK
 *    (chỉ chọn trong danh mục hình đã định vị); hình là dữ kiện phải đọc mới trả lời được.
 *  - 'level': viết lại câu bị phản biện chấm lệch mức so với ma trận, đúng mức yêu cầu.
 * Câu viết lại giữ phần/loại/mức/điểm/vị trí ma trận; câu không hợp lệ thì giữ câu cũ (không đụng câu đã đạt).
 */
import type { CognitiveLevel, ExamConfig, QuestionItem } from '../types/exam';
import { extractTextFromGeminiResponse, fetchGeminiWithFallback, safeJsonParse } from '../utils/geminiModels';
import { buildReferenceDocs, buildPrinciplesInstruction, resolveApiKey } from './aiGenerator';
import { figureListText, LEVEL_VI, mergeRewrittenQuestion, RewriteMode, SourceFigure, SourceTable, tableListText } from '../utils/figureAuto';
import { partOfQuestion } from '../utils/examPrinciples';

export interface RewriteTarget {
  question: QuestionItem;
  /** 'figure': cụm câu cần hình. 'level': mức yêu cầu + lí do phản biện. */
  want?: CognitiveLevel;
  wantSub?: Record<string, CognitiveLevel>;
  reviewNote?: string;
  yccd?: string[];
  cluster?: string;
}

export interface RewriteResult {
  replaced: QuestionItem[];
  failed: Array<{ id: string; reason: string }>;
}

const DANG: Record<string, string> = { part1: 'Trắc nghiệm 4 phương án (A–D)', part2: 'Đúng/Sai 4 ý a–d', part3: 'Trả lời ngắn', part4: 'Tự luận' };

function targetJson(t: RewriteTarget, mode: RewriteMode) {
  const q = t.question;
  return {
    id: q.id,
    dang: DANG[partOfQuestion(q)],
    part: q.part,
    type: q.type,
    muc_yeu_cau: mode === 'level' && t.want ? LEVEL_VI[t.want] : q.level,
    muc_tung_y: t.wantSub ? Object.fromEntries(Object.entries(t.wantSub).map(([k, v]) => [k, LEVEL_VI[v]])) : undefined,
    ly_do_phan_bien: t.reviewNote,
    yccd: t.yccd?.length ? t.yccd : undefined,
    cum: t.cluster,
    chu_de: q.topic,
    diem: q.score,
    so_dong_barem: q.type === 'essay' ? Math.round(q.score / 0.25) : undefined,
    cac_y_tu_luan: q.essayParts?.map((p) => p.positionId),
    cau_cu: {
      question: q.question,
      options: q.options?.length ? q.options : undefined,
      subItems: q.subItems?.map((s) => ({ label: s.label, statement: s.statement })),
      essayParts: q.essayParts?.map((p) => ({ positionId: p.positionId, question: p.question })),
      material: q.material ? { type: q.material.type, title: q.material.title, figureRef: q.material.figureRef } : undefined,
      source: q.source,
    },
  };
}

export function buildRewritePrompt(mode: RewriteMode, targets: RewriteTarget[], config: Pick<ExamConfig, 'subject' | 'grade'>,
  inventory: SourceFigure[], docNames: string[], tables: SourceTable[] = []): string {
  const task = mode === 'table'
    ? `Đề còn THIẾU câu phân tích bảng số liệu (luật cứng môn ${config.subject}: cần ≥ 1 câu dùng bảng số liệu có căn cứ). Hãy VIẾT LẠI câu dưới đây thành câu DỰA TRÊN MỘT BẢNG CÓ THẬT trong SGK:
- CHỈ chọn bảng trong DANH MỤC BẢNG dưới đây; ghi "tableRef": "<số hiệu, vd Bảng 12.1>". App sẽ tự chép nguyên bảng SGK vào câu — KHÔNG tự viết số liệu, KHÔNG bịa bảng.
- Bảng là DỮ KIỆN học sinh phải đọc/so sánh mới trả lời được; giữ dạng câu, mức yêu cầu, chủ đề.

DANH MỤC BẢNG CÓ THẬT TRONG SGK:
${tableListText(tables)}`
    : mode === 'figure'
    ? `Mỗi câu dưới đây nằm trong một cụm 3 câu CHƯA có câu hình vẽ (luật cứng: cứ 3 câu phải có 1 câu dùng hình/sơ đồ). Hãy VIẾT LẠI từng câu thành câu DỰA TRÊN MỘT HÌNH CÓ THẬT trong SGK đã đính kèm:
- CHỈ chọn hình trong DANH MỤC HÌNH dưới đây (đúng số hiệu); ưu tiên hình cùng bài/chủ đề với câu cũ. KHÔNG bịa hình, KHÔNG dùng hình không có trong danh mục.
- Hình là DỮ KIỆN học sinh phải đọc mới trả lời được (đọc tên bước/bộ phận/mũi tên/nhãn trong hình…), không để trang trí, không lộ đáp án.
- Giữ ĐÚNG dạng câu, mức yêu cầu ("muc_yeu_cau"; Đúng/Sai theo "muc_tung_y"), chủ đề/YCCĐ của câu cũ.
- "material": {"type": "hinh" hoặc "so_do", "title": "...", "figureRef": "<số hiệu đúng như danh mục, vd Hình 11.2>", "sourceNote": "<Hình … SGK, bài …>"}.
- Câu dẫn viết "Quan sát Hình X.Y …" / "Dựa vào sơ đồ ở Hình X.Y …".
- Câu có "cum" là "câu nhắc hình nhưng không kèm hình": dùng đúng hình trong danh mục mà câu định nhắc tới (ghi "material"); nếu không có hình phù hợp thì viết lại để câu KHÔNG còn nhắc tới hình.

DANH MỤC HÌNH CÓ THẬT TRONG SGK (đã định vị trong tệp):
${figureListText(inventory)}`
    : `Mỗi câu dưới đây bị NGƯỜI PHẢN BIỆN ĐỘC LẬP chấm lệch mức nhận thức so với ma trận. Hãy VIẾT LẠI từng câu cho ĐÚNG mức yêu cầu ("muc_yeu_cau"; câu Đúng/Sai: đúng mức TỪNG ý theo "muc_tung_y"), dựa vào "ly_do_phan_bien":
- Biết: nhận biết, nhắc lại thông tin có sẵn trong SGK.
- Hiểu: giải thích, so sánh, phân loại, suy luận một bước trong tình huống quen thuộc.
- Vận dụng: đặt vào tình huống thực tế MỚI (xưởng, nhà máy, sản phẩm cụ thể) buộc học sinh phân tích/suy luận nhiều bước bằng kiến thức SGK; không chỉ hỏi lại định nghĩa/đặc điểm. Kiến thức để trả lời vẫn nằm trong SGK → "isExtension": false.
- Giữ dạng câu, chủ đề/YCCĐ; nếu câu cũ dùng hình ("material") thì GIỮ NGUYÊN "material" (cùng figureRef).`;
  return `Bạn là chuyên gia ra đề môn ${config.subject} lớp ${config.grade} (GDPT 2018, CV 7991). Tài liệu SGK đính kèm phía sau.
${buildPrinciplesInstruction(config.subject, docNames)}

NHIỆM VỤ:
${task}

YÊU CẦU CHUNG: mọi kiến thức lấy từ SGK đính kèm; "source.trich" chép NGUYÊN VĂN ≥ 10 từ từ SGK; câu trắc nghiệm có đúng 4 phương án "A. …"… và "correctAnswer" A–D;
câu Đúng/Sai đủ các ý a, b, c, d mỗi ý có "isCorrect" và "explanation"; câu tự luận giữ đúng các ý "cac_y_tu_luan" (positionId) và "rubric" có đúng "so_dong_barem" dòng, mỗi dòng "point": 0.25.

CÁC CÂU CẦN VIẾT LẠI (JSON):
${JSON.stringify(targets.map((t) => targetJson(t, mode)), null, 1)}

Trả về DUY NHẤT một mảng JSON, mỗi phần tử là câu MỚI (giữ nguyên "id"):
[{"id": "...", "question": "...", "options": ["A. ...", "B. ...", "C. ...", "D. ..."], "correctAnswer": "A", "explanation": "...",
  "subItems": [{"label": "a", "statement": "...", "isCorrect": true, "explanation": "..."}],
  "essayParts": [{"positionId": "...", "question": "...", "answer": "..."}], "rubric": [{"step": "1", "point": 0.25, "detail": "..."}],
  "source": {"tai_lieu": "...", "bai": "...", "muc": "...", "tham_chieu": "...", "trich": "..."}, "isExtension": false, "context": "...",
  "material": null hoặc {"type": "hinh" | "so_do", "title": "...", "figureRef": "Hình ...", "sourceNote": "..."},${mode === 'table' ? ' "tableRef": "Bảng ...",' : ''} "thinkingNote": "..."}]`;
}

/** Gọi Gemini viết lại các câu; gộp câu hợp lệ, câu lỗi giữ nguyên (liệt kê lí do). */
export async function rewriteQuestions(
  mode: RewriteMode,
  targets: RewriteTarget[],
  config: Pick<ExamConfig, 'subject' | 'grade' | 'uploadedDocs'>,
  apiKey: string | undefined,
  inventory: SourceFigure[] = [],
  tables: SourceTable[] = [],
): Promise<RewriteResult> {
  if (!targets.length) return { replaced: [], failed: [] };
  const key = resolveApiKey(apiKey);
  if (!key) throw new Error('Chưa có Gemini API Key.');
  const docs = config.uploadedDocs ?? [];
  const ref = await buildReferenceDocs(docs);
  const prompt = buildRewritePrompt(mode, targets, config, inventory, docs.map((d) => d.name), tables);
  const { data } = await fetchGeminiWithFallback(
    { contents: [{ parts: [{ text: prompt + ref.text }, ...ref.parts] }] },
    key,
    { temperature: 0.3, responseMimeType: 'application/json', maxOutputTokens: 32768 },
  );
  const parsed = safeJsonParse(extractTextFromGeminiResponse(data));
  const arr: any[] = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? (Object.values(parsed).find(Array.isArray) as any[]) ?? [] : [];
  const byId = new Map(arr.filter((x) => x && typeof x === 'object').map((x) => [String(x.id), x]));
  const replaced: QuestionItem[] = [];
  const failed: RewriteResult['failed'] = [];
  for (const t of targets) {
    const r = mergeRewrittenQuestion(t.question, byId.get(t.question.id), mode, inventory, tables);
    if (r.question) replaced.push(r.question);
    else failed.push({ id: t.question.id, reason: r.error ?? 'không rõ' });
  }
  return { replaced, failed };
}
