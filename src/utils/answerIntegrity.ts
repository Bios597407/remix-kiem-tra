import { CauItem, QuestionItem } from '../types/exam';
import { rubricLineIssues, tfExplanationIssues } from './answerKeyRules';

/**
 * Kiểm tra đáp án trước khi phát hành đề: không có chỗ nào được tự điền đáp án.
 * Trả về danh sách lỗi (rỗng = hợp lệ).
 */
export interface AnswerIntegrityIssue {
  questionId: string;
  part: string;
  number: number;
  message: string;
  /** answer: thiếu/sai đáp án; tf_explanation: giải thích ý Đúng/Sai; rubric_line: dòng barem theo mẫu. */
  kind?: 'answer' | 'tf_explanation' | 'rubric_line';
  /** Số La Mã của phần trong đề đang kiểm (mẫu 3 phần: Tự luận là III). */
  roman?: string;
}

export const MISSING_RUBRIC_MESSAGE = 'chưa có hướng dẫn chấm (barem)';

const PART_LABEL: Record<string, string> = { part1: 'I', part2: 'II', part3: 'III', part4: 'IV' };
const MCQ_LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Số La Mã của từng phần theo các phần CÓ trong đề (mẫu 3 phần: I Trắc nghiệm, II Đúng/Sai, III Tự luận).
 * Đề cũ còn Trả lời ngắn thì Tự luận là IV (đề đó bị khóa xuất cho tới khi tạo lại).
 */
export function partRomanMap(questions: QuestionItem[] = []): Record<string, string> {
  const hasShort = questions.some((q) => q && partOf(q) === 'part3');
  return { part1: 'I', part2: 'II', part3: 'III', part4: hasShort ? 'IV' : 'III' };
}

export function partOf(q: QuestionItem): string {
  if (q.part && PART_LABEL[q.part]) return q.part;
  if (q.type === 'true_false_group') return 'part2';
  if (q.type === 'short_answer') return 'part3';
  if (q.type === 'essay') return 'part4';
  return 'part1';
}

/** Ký hiệu hiển thị cho ý Đúng/Sai; "?" khi chưa có đáp án (không đoán). */
export function trueFalseMark(value: unknown, yes = 'Đ', no = 'S'): string {
  return value === true ? yes : value === false ? no : '?';
}

/** Đáp án hiển thị; "?" khi trống (không tự điền "A"). */
export function answerOrMissing(value: unknown): string {
  const text = value === undefined || value === null ? '' : String(value).trim();
  return text || '?';
}

/** Số ý Đúng/Sai cần có: lấy từ danh sách vị trí câu (nếu đồng nhất), nếu không thì từ cấu hình. */
export function expectedTrueFalseItems(cauList?: CauItem[], dsSubItems?: number): number {
  const counts = new Map<number, number>();
  // Chỉ đếm khi danh sách vị trí ghi từng ý (có nhãn y); dòng ĐS không ghi ý là cả câu
  (cauList ?? []).filter((c) => c.dang === 'DS' && c.y).forEach((c) => {
    const key = c.cauSo ?? 1;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  const distinct = new Set(counts.values());
  if (distinct.size === 1) return [...distinct][0];
  return dsSubItems && dsSubItems > 0 ? dsSubItems : 4;
}

export function checkAnswerIntegrity(
  questions: QuestionItem[] = [],
  options: { trueFalseItems?: number } = {}
): AnswerIntegrityIssue[] {
  // trueFalseItems không truyền → chỉ kiểm đáp án, không kiểm số ý
  const expectedItems = options.trueFalseItems;
  const issues: AnswerIntegrityIssue[] = [];
  const counters: Record<string, number> = { part1: 0, part2: 0, part3: 0, part4: 0 };
  const romans = partRomanMap(questions);

  for (const q of questions) {
    if (!q) continue;
    const part = partOf(q);
    const number = ++counters[part];
    const push = (message: string, kind: AnswerIntegrityIssue['kind'] = 'answer') =>
      issues.push({ questionId: q.id, part, number, message, kind, roman: romans[part] });

    if (part === 'part1') {
      const answer = typeof q.correctAnswer === 'string' ? q.correctAnswer.trim().toUpperCase() : '';
      if (!MCQ_LETTERS.includes(answer)) push('thiếu đáp án hợp lệ (A, B, C hoặc D)');
      const filled = (q.options ?? []).filter((o) => typeof o === 'string' && o.replace(/^\s*[A-D][.:)]\s*/u, '').trim());
      if (!Array.isArray(q.options) || q.options.length !== 4 || filled.length !== 4) {
        push(`không đủ 4 phương án (có ${filled.length})`);
      }
    } else if (part === 'part2') {
      const items = q.subItems ?? [];
      if (!items.length) push('chưa có ý Đúng/Sai nào');
      else if (expectedItems !== undefined && items.length !== expectedItems) {
        push(`có ${items.length} ý, cấu hình cần ${expectedItems} ý`);
      }
      const missing = items.filter((s) => typeof s?.isCorrect !== 'boolean').map((s, i) => s?.label || 'abcd'[i]);
      if (missing.length) push(`thiếu đáp án Đúng/Sai ở ý ${missing.join(', ')}`);
      // Mẫu: cột "Hướng dẫn giải thích ngắn gọn" bắt buộc cho từng ý; ý có số liệu ghi phép tính
      tfExplanationIssues(q).forEach((issue) => push(`ý ${issue.label}: ${issue.message}`, 'tf_explanation'));
    } else if (part === 'part3') {
      const answer = q.correctAnswer === undefined || q.correctAnswer === null ? '' : String(q.correctAnswer).trim();
      if (!answer) push('thiếu đáp án');
    } else if (part === 'part4') {
      const rubric = Array.isArray(q.rubric) ? q.rubric : [];
      if (!rubric.length) push(MISSING_RUBRIC_MESSAGE);
      else if (rubric.some((step) => typeof step?.point !== 'number' || !Number.isFinite(step.point) || step.point < 0)) {
        push('có điểm barem âm hoặc không hợp lệ');
      } else {
        const total = rubric.reduce((sum, step) => sum + Math.round(step.point * 100), 0);
        if (total !== Math.round((q.score || 0) * 100)) {
          push(`tổng barem ${(total / 100).toLocaleString('vi-VN')} khác điểm câu ${(q.score || 0).toLocaleString('vi-VN')}`);
        }
        // Mẫu: mỗi dòng 0,25 điểm; dòng tính có công thức, thay số, kết quả kèm đơn vị
        rubricLineIssues(q).forEach((issue) => push(issue.message, 'rubric_line'));
      }
    }
  }
  return issues;
}

export function formatAnswerIntegrityIssues(issues: AnswerIntegrityIssue[], limit = 5): string | undefined {
  if (!issues.length) return undefined;
  const shown = issues.slice(0, limit)
    .map((issue) => `Câu ${issue.number} (Phần ${issue.roman ?? PART_LABEL[issue.part]}) ${issue.message}`);
  const more = issues.length > limit ? `; và ${issues.length - limit} lỗi khác` : '';
  return `${shown.join('; ')}${more}. Hãy sửa đáp án hoặc tạo lại đề trước khi xuất.`;
}

/** Thông báo chặn xuất/phát hành; undefined khi mọi câu đủ đáp án. */
export function answerIntegrityError(questions: QuestionItem[] = [], trueFalseItems?: number): string | undefined {
  return formatAnswerIntegrityIssues(checkAnswerIntegrity(questions, { trueFalseItems }));
}

/** Dùng trong hàm xuất file: ném lỗi thay vì xuất ra đáp án bịa. */
export function assertAnswerIntegrity(questions: QuestionItem[] = [], trueFalseItems?: number): void {
  const message = answerIntegrityError(questions, trueFalseItems);
  if (message) throw new Error(message);
}
