/*
 * Chất lượng cách viết câu hỏi, đo bằng MÃ (không hỏi AI): lời dẫn có tình huống không, ý sai có lộ vì từ tuyệt đối không,
 * phương án đúng có dài hơn hẳn không, đáp án có dồn vào một chữ cái không.
 */
import type { QuestionItem } from '../types/exam';

const words = (s: string) => s.match(/[\p{L}\d]+/gu)?.length ?? 0;
const stemOf = (q: QuestionItem) => [q.passage, q.question].filter(Boolean).join('\n');
const bare = (o: string) => o.replace(/^\s*(?:[A-D][.:)]\s*)+/u, '').trim();
/** Từ tuyệt đối trong một ý SAI khiến học sinh đoán được mà không cần hiểu bài. */
const ABSOLUTE = /(?<!\p{L})(?:chỉ có thể|chỉ dùng được|duy nhất|không bao giờ|luôn luôn|trong mọi trường hợp|hoàn toàn không|không hề)(?!\p{L})/iu;

const MIN_CONTEXT = 20;        // số từ tối thiểu của lời dẫn để coi là có bối cảnh

export const isTechnology = (subject = '') => /công nghệ/iu.test(subject);

/** Lỗi cách viết của một câu. Các đòi hỏi về tình huống chỉ áp cho môn Công nghệ, theo 6 nguyên tắc ra đề của giáo viên. */
export function styleFaults(q: QuestionItem, { technology }: { technology: boolean }): string[] {
  const faults: string[] = [];
  const count = words(stemOf(q));
  if (q.type === 'true_false_group') {
    const items = q.subItems ?? [];
    if (technology && count < 25 && !q.figure) faults.push('Lời dẫn chỉ là câu giới thiệu, chưa có tình huống hay dữ kiện để học sinh xử lí');
    const given = items.filter((s) => !s.isCorrect && ABSOLUTE.test(s.statement));
    if (given.length) faults.push(`${given.map((s) => `Ý ${s.label}`).join(', ').replace(/, Ý/g, ', ý')} sai nhưng dùng từ tuyệt đối (${given.map((s) => `"${ABSOLUTE.exec(s.statement)![0].toLowerCase()}"`).join(', ')}) nên đoán được mà không cần hiểu bài`);
    if (items.length === 4 && new Set(items.map((s) => !!s.isCorrect)).size === 1) faults.push(`Cả 4 ý đều ${items[0].isCorrect ? 'đúng' : 'sai'}`);
  } else if (technology && q.level === 'Vận dụng' && count < MIN_CONTEXT && !q.figure) {
    faults.push('Ghi mức Vận dụng nhưng câu hỏi chưa đưa ra tình huống cụ thể');
  }
  if (q.type === 'mcq_single' && q.options?.length === 4) {
    const key = 'ABCD'.indexOf(String(q.correctAnswer).trim().toUpperCase());
    const size = q.options.map((o) => bare(o).length);
    const rest = Math.max(...size.filter((_, i) => i !== key));
    if (key >= 0 && size[key] > rest * 1.5 && size[key] - rest >= 20) faults.push('Phương án đúng dài hơn hẳn ba phương án còn lại nên dễ đoán');
  }
  return faults;
}

const ANCHOR = /(tất cả|cả [a-d]|không có|đáp án khác|cả hai|hai ý trên|các đáp án trên|phương án (?:trên|nào))/iu;
const LETTER = /((?:phương án|đáp án|lựa chọn|chọn)\s+)([A-D])(?![\p{L}\d])/giu;
const startsWithNumber = (o: string) => /^[-+−≈~]?\s*\d/.test(bare(o));

/** Đổi chỗ phương án để đáp án đúng trải đều A, B, C, D. Câu có phương án xếp theo số, có neo, hoặc lời giải gọi tên phương án theo cách khác thì giữ nguyên. */
export function spreadAnswers(questions: QuestionItem[]): QuestionItem[] {
  const used = [0, 0, 0, 0];
  const movable = (q: QuestionItem) => q.type === 'mcq_single' && q.options?.length === 4 && /^[A-D]$/i.test(String(q.correctAnswer).trim()) && !q.figure
    && !q.options.some((o) => ANCHOR.test(o)) && !q.options.every(startsWithNumber)
    && !/(?<![\p{L}\d])[A-D](?![\p{L}\d])/u.test(q.explanation.replace(LETTER, '')) && !q.distractorAnalysis;
  questions.forEach((q) => { if (q.type === 'mcq_single' && !movable(q)) { const i = 'ABCD'.indexOf(String(q.correctAnswer).trim().toUpperCase()); if (i >= 0) used[i]++; } });
  return questions.map((q, n) => {
    if (!movable(q)) return q;
    const from = 'ABCD'.indexOf(String(q.correctAnswer).trim().toUpperCase());
    const least = Math.min(...used);
    const open = [0, 1, 2, 3].filter((i) => used[i] === least);
    // Chọn theo nội dung câu để thứ tự đáp án không lặp thành A B C D
    const seed = [...q.question].reduce((h, c) => (h * 31 + c.codePointAt(0)!) >>> 0, n);
    const to = open[seed % open.length];
    used[to]++;
    if (to === from) return q;
    const options = [...q.options!];
    [options[from], options[to]] = [options[to], options[from]];
    const swap = (letter: string) => { const i = 'ABCD'.indexOf(letter.toUpperCase()); return 'ABCD'[i === from ? to : i === to ? from : i]; };
    return { ...q, options, correctAnswer: 'ABCD'[to], explanation: q.explanation.replace(LETTER, (_, lead: string, letter: string) => lead + swap(letter)) };
  });
}

export interface ExamProfile { total: number; context: number; data: number; figures: number; answers: Record<'A' | 'B' | 'C' | 'D', number> }
/** Đếm số câu có bối cảnh, có số liệu, có hình và cách phân bố đáp án của cả đề. */
export function examProfile(questions: QuestionItem[]): ExamProfile {
  const answers = { A: 0, B: 0, C: 0, D: 0 };
  let context = 0, data = 0, figures = 0;
  for (const q of questions) {
    const stem = stemOf(q);
    if (words(stem) >= MIN_CONTEXT) context++;
    if (new Set(stem.match(/\d+(?:[.,]\d+)*/g) ?? []).size >= 3) data++;
    if (q.figure || q.drawing) figures++;
    const key = String(q.correctAnswer).trim().toUpperCase();
    if (q.type === 'mcq_single' && key in answers) answers[key as 'A']++;
  }
  return { total: questions.length, context, data, figures, answers };
}

/** Số yêu cầu cần đạt trong ô nhập: không tính dòng [Tên bài] và dòng tên mức. */
export const countOutcomes = (text = '') => text.split('\n').map((l) => l.trim())
  .filter((l) => l && !/^\[.*\]$/.test(l) && !/^[-–•*\s]*(?:nhận biết|thông hiểu|biết|hiểu|vận dụng(?: cao)?|mức \d)\s*:?$/iu.test(l)).length;
