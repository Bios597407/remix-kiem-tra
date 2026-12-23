import { CauItem, PrincipleReviewState, QuestionItem, ShuffledExamCode } from '../types/exam';
import { answerIntegrityError, partOf, partRomanMap } from './answerIntegrity';
import { essayReleaseError } from './essayAssessment';
import { answerVerifyReleaseError } from './answerVerification';
import { checkExamPrinciples, formatPrincipleIssues, PrincipleReport } from './examPrinciples';

/**
 * CỔNG PHÁT HÀNH DUY NHẤT: mọi đường xuất/in đề (Word một mã, ZIP, Azota/K12/Forms, In) đều gọi hàm này
 * TẠI LÚC XUẤT, tính lại từ dữ liệu câu + tài liệu SGK đang có, không tin cờ lưu sẵn.
 * Gộp: khớp đặc tả tự luận + đủ đáp án (đề gốc và từng mã) + AI giải lại đề (đề gốc) + sáu nguyên tắc ra đề (trên đề gốc).
 */
export interface ReleaseContext {
  /** Danh mục SGK (AI) xác nhận tệp không có bảng số liệu — miễn điều kiện bảng của P3. */
  sourceHasNoDataTable?: boolean;
  /** Đề gốc (thứ tự theo ma trận). */
  baseQuestions: QuestionItem[];
  codes?: ShuffledExamCode[];
  cauList?: CauItem[];
  subject: string;
  docs?: Array<{ name: string; content?: string }>;
  review?: PrincipleReviewState;
  /** Lượt "AI giải lại đề" (giải độc lập, so khớp đáp án bằng code) — chưa chạy/đang chạy/lỗi → khóa. */
  answerVerify?: PrincipleReviewState;
  trueFalseItems?: number;
  /** Lí do khóa do trạng thái app (cấu hình đổi, đề lấy từ môn/khối khác…). */
  blockedReason?: string;
}

const OPTION_PREFIX = /^\s*(?:[A-D][.:)]\s*)+/u;
const norm = (t: unknown) => String(t ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * Dấu nội dung KHÔNG phụ thuộc thứ tự trộn: câu dẫn, tập phương án + nội dung phương án đúng,
 * tập ý Đúng/Sai kèm đúng/sai, đáp án ngắn, barem, học liệu. Mã đề phải mang đúng dấu của câu gốc.
 */
export function shuffleInvariantFingerprint(q: QuestionItem): string {
  const opts = (q.options ?? []).map((o) => norm(String(o).replace(OPTION_PREFIX, '')));
  const letter = String(q.correctAnswer ?? '').trim().toUpperCase();
  const idx = 'ABCD'.indexOf(letter);
  const correctText = (q.type === 'mcq_single' || q.part === 'part1') && idx >= 0 ? opts[idx] ?? '' : norm(q.correctAnswer);
  return JSON.stringify([
    norm(q.question),
    norm(q.passage),
    [...opts].sort(),
    correctText,
    // Giải thích đi theo ý khi trộn ý: dấu gồm cả giải thích của từng ý
    (q.subItems ?? []).map((s) => `${norm(s.statement)}|${String(s.isCorrect)}|${norm(s.explanation)}`).sort(),
    (q.rubric ?? []).map((r) => `${norm(r.detail)}|${r.point}|${r.unitlessConfirmed ?? ''}`),
    // Đáp án từng ý tự luận cũng thuộc dấu: bước "AI giải lại đề" so trên đề gốc, mã đề phải mang đúng đáp án đó
    (q.essayParts ?? []).map((p) => `${norm(p.question)}|${norm(p.answer)}`),
    q.material ?? null,
    q.source ?? null,
  ]);
}

function sameContentAsBase(base: QuestionItem[], exported: QuestionItem[]): boolean {
  const byId = new Map(base.map((q) => [q.id, shuffleInvariantFingerprint(q)]));
  return exported.length === byId.size
    && exported.every((q) => byId.has(q.id) && byId.get(q.id) === shuffleInvariantFingerprint(q));
}

export function principleReportFor(ctx: ReleaseContext): PrincipleReport {
  return checkExamPrinciples(ctx.baseQuestions, {
    subject: ctx.subject,
    docs: ctx.docs,
    cauList: ctx.cauList,
    review: ctx.review,
    sourceHasNoDataTable: ctx.sourceHasNoDataTable,
  });
}

export const SHORT_ANSWER_TEMPLATE_ERROR =
  'Đề có phần Trả lời ngắn, không theo mẫu 3 phần (I. Trắc nghiệm nhiều lựa chọn, II. Đúng/Sai, III. Tự luận). '
  + 'Đề cũ được giữ nguyên; hãy đặt số câu Trả lời ngắn = 0 và tạo lại đề trước khi xuất.';

/** Mẫu đề của giáo viên chỉ có 3 phần: đề còn câu Trả lời ngắn thì khóa xuất (không tự xóa câu). */
export function shortAnswerTemplateError(questions: QuestionItem[] = []): string | undefined {
  return questions.some((q) => q && partOf(q) === 'part3') ? SHORT_ANSWER_TEMPLATE_ERROR : undefined;
}

export function examReleaseError(ctx: ReleaseContext | undefined): string | undefined {
  if (!ctx) return 'Thiếu dữ liệu kiểm định đề — không được xuất.';
  if (!ctx.baseQuestions?.length) return 'Chưa có câu hỏi. Hãy tạo đề trước khi xuất.';
  if (ctx.blockedReason) return ctx.blockedReason;
  const shortError = shortAnswerTemplateError(ctx.baseQuestions)
    || (ctx.codes ?? []).map((code) => shortAnswerTemplateError(code.questions)).find(Boolean);
  if (shortError) return shortError;
  const codes = ctx.codes ?? [];
  return essayReleaseError(ctx.baseQuestions, ctx.cauList)
    || codes.map((code) => essayReleaseError(code.questions, ctx.cauList)).find(Boolean)
    || answerIntegrityError(ctx.baseQuestions, ctx.trueFalseItems)
    || codes.map((code) => {
      const error = answerIntegrityError(code.questions, ctx.trueFalseItems);
      return error && `Mã ${code.code}: ${error}`;
    }).find(Boolean)
    || codes.map((code) => (sameContentAsBase(ctx.baseQuestions, code.questions)
      ? undefined : `Mã ${code.code} không khớp nội dung đề gốc đã kiểm định — hãy trộn lại mã đề.`)).find(Boolean)
    // AI giải lại đề trên ĐỀ GỐC; mã đề chỉ hoán vị câu/phương án/ý (dấu bất biến khi trộn ở trên) nên không cần giải lại
    || answerVerifyReleaseError(ctx.baseQuestions, ctx.answerVerify, ctx.subject)
    || formatPrincipleIssues(principleReportFor(ctx));
}

/** Dùng trong hàm xuất: ném lỗi thay vì xuất đề chưa đạt luật (phòng giao diện quên kiểm). */
export function assertExamRelease(ctx: ReleaseContext | undefined, exported?: QuestionItem[]): void {
  const message = examReleaseError(ctx);
  if (message) throw new Error(message);
  if (exported && !sameContentAsBase(ctx!.baseQuestions, exported)) {
    throw new Error('Đề xuất ra không khớp nội dung đề gốc đã kiểm định — không được xuất.');
  }
}

/** Đầu ra chỉ có chữ (Azota/K12/Google Forms) không mang được ảnh/bảng/đồ thị → chặn, nêu số câu. */
export function textOnlyExportError(questions: QuestionItem[]): string | undefined {
  const counters: Record<string, number> = {};
  const hits: string[] = [];
  const roman = partRomanMap(questions);
  questions.forEach((q) => {
    const part = q.part || 'part1';
    counters[part] = (counters[part] ?? 0) + 1;
    if (q.material) hits.push(`Câu ${counters[part]} (Phần ${roman[part] ?? part})`);
  });
  if (!hits.length) return undefined;
  return `Định dạng Azota/K12/Google Forms chỉ chứa chữ, không mang theo hình/bảng/đồ thị của ${hits.join(', ')}. Hãy xuất Word (có học liệu) thay vì định dạng chữ.`;
}
