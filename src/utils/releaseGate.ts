import { CauItem, PrincipleReviewState, QuestionItem, ShuffledExamCode } from '../types/exam';
import { answerIntegrityError } from './answerIntegrity';
import { essayReleaseError } from './essayAssessment';
import { checkExamPrinciples, formatPrincipleIssues, PrincipleReport } from './examPrinciples';

/**
 * CỔNG PHÁT HÀNH DUY NHẤT: mọi đường xuất/in đề (Word một mã, ZIP, Azota/K12/Forms, In) đều gọi hàm này
 * TẠI LÚC XUẤT, tính lại từ dữ liệu câu + tài liệu SGK đang có, không tin cờ lưu sẵn.
 * Gộp: khớp đặc tả tự luận + đủ đáp án (đề gốc và từng mã) + sáu nguyên tắc ra đề (trên đề gốc).
 */
export interface ReleaseContext {
  /** Đề gốc (thứ tự theo ma trận). */
  baseQuestions: QuestionItem[];
  codes?: ShuffledExamCode[];
  cauList?: CauItem[];
  subject: string;
  docs?: Array<{ name: string; content?: string }>;
  review?: PrincipleReviewState;
  trueFalseItems?: number;
  /** Lí do khóa do trạng thái app (cấu hình đổi, đề lấy từ môn/khối khác…). */
  blockedReason?: string;
}

export function principleReportFor(ctx: ReleaseContext): PrincipleReport {
  return checkExamPrinciples(ctx.baseQuestions, {
    subject: ctx.subject,
    docs: ctx.docs,
    cauList: ctx.cauList,
    review: ctx.review,
  });
}

export function examReleaseError(ctx: ReleaseContext | undefined): string | undefined {
  if (!ctx) return 'Thiếu dữ liệu kiểm định đề — không được xuất.';
  if (!ctx.baseQuestions?.length) return 'Chưa có câu hỏi. Hãy tạo đề trước khi xuất.';
  if (ctx.blockedReason) return ctx.blockedReason;
  const codes = ctx.codes ?? [];
  return essayReleaseError(ctx.baseQuestions, ctx.cauList)
    || codes.map((code) => essayReleaseError(code.questions, ctx.cauList)).find(Boolean)
    || answerIntegrityError(ctx.baseQuestions, ctx.trueFalseItems)
    || codes.map((code) => {
      const error = answerIntegrityError(code.questions, ctx.trueFalseItems);
      return error && `Mã ${code.code}: ${error}`;
    }).find(Boolean)
    || codes.map((code) => {
      const baseIds = new Set(ctx.baseQuestions.map((q) => q.id));
      const ids = code.questions.map((q) => q.id);
      return ids.length !== baseIds.size || ids.some((id) => !baseIds.has(id))
        ? `Mã ${code.code} không khớp đề gốc — hãy trộn lại mã đề.` : undefined;
    }).find(Boolean)
    || formatPrincipleIssues(principleReportFor(ctx));
}

/** Dùng trong hàm xuất: ném lỗi thay vì xuất đề chưa đạt luật (phòng giao diện quên kiểm). */
export function assertExamRelease(ctx: ReleaseContext | undefined, exported?: QuestionItem[]): void {
  const message = examReleaseError(ctx);
  if (message) throw new Error(message);
  if (exported) {
    const ids = new Set(ctx!.baseQuestions.map((q) => q.id));
    if (exported.length !== ids.size || exported.some((q) => !ids.has(q.id))) {
      throw new Error('Đề xuất ra không khớp đề gốc đã kiểm định — không được xuất.');
    }
  }
}

/** Đầu ra chỉ có chữ (Azota/K12/Google Forms) không mang được ảnh/bảng/đồ thị → chặn, nêu số câu. */
export function textOnlyExportError(questions: QuestionItem[]): string | undefined {
  const counters: Record<string, number> = {};
  const hits: string[] = [];
  const roman: Record<string, string> = { part1: 'I', part2: 'II', part3: 'III', part4: 'IV' };
  questions.forEach((q) => {
    const part = q.part || 'part1';
    counters[part] = (counters[part] ?? 0) + 1;
    if (q.material) hits.push(`Câu ${counters[part]} (Phần ${roman[part] ?? part})`);
  });
  if (!hits.length) return undefined;
  return `Định dạng Azota/K12/Google Forms chỉ chứa chữ, không mang theo hình/bảng/đồ thị của ${hits.join(', ')}. Hãy xuất Word (có học liệu) thay vì định dạng chữ.`;
}
