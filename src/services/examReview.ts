/*
 * Thẩm định đề. Lượt 1: AI giải lại từng câu mà KHÔNG được xem đáp án, lời giải hay mức của đề.
 * MÃ so kết quả với đề; chỗ lệch (và mọi câu tự luận) đưa sang lượt 2 để phân xử. Căn cứ SGK cũng được dò lại:
 * tệp có chữ thì dò bằng mã, tệp quét ảnh thì cho AI xem lại đúng trang đã dẫn.
 * Nguyên tắc: chưa giải được hoặc chưa dò được thì nói là chưa, không tính là đạt.
 */
import type { CauItem, ExamConfig, QuestionItem, UploadedDocItem } from '../types/exam';
import { LEVELS, LEVEL_NAMES, examSlots, slotLabel, type ExamSlot, TYPE_NAMES } from '../utils/examPlan';
import { REVIEW_MODELS, extractTextFromGeminiResponse, fetchGeminiWithFallback, modelTrouble, safeJsonParse, type SkippedModel } from '../utils/geminiModels';
import { findLeaks, nearPassage, orderFault, rankFaults, heatFirst } from '../utils/contentCheck';
import { isTechnology, styleFaults } from '../utils/examQuality';
import { resolveApiKey, translateErrorToVietnamese } from './aiGenerator';
import { docParts, jpegPart, type Part } from './docParts';
import { driftPrompt, ideaDrift, tableEvidence, type IdeaTable } from './ideaTable';
import { canReadPages, pageCount, renderPage, validBox, type Box } from './sgkFigures';

export type IssueKind = 'answer' | 'multi' | 'none' | 'data' | 'level' | 'essay' | 'duplicate' | 'leak' | 'unsolved' | 'evidence' | 'doubt' | 'contested' | 'style' | 'expert';
export interface ReviewIssue { kind: IssueKind; severity: 'error' | 'warn'; text: string; part?: string; drift?: boolean }
export interface Evidence {
  docId: string; docName: string;
  page: number;                                // 0: tệp Word/văn bản, không chia trang
  quote: string;
  checked: 'chữ' | 'ảnh' | 'không thấy' | 'chưa dò';
  box?: Box;
}
export interface QuestionReview {
  print: string;                               // dấu của nội dung câu lúc kiểm; sửa câu thì kết quả hết hiệu lực
  issues: ReviewIssue[];
  solved?: string;
  evidence?: Evidence;
  accepted?: boolean;                          // giáo viên đã xem và giữ nguyên
  model?: string;
  skipped?: SkippedModel[];                    // mô hình định dùng để kiểm mà tài khoản không dùng được
}

export interface Solved {
  dung?: string[]; y?: Record<string, boolean>; dapAn?: string; loiGiai: string;
  duDuKien: boolean; thieu: string; muc?: number; mucY: Record<string, number>;
  taiLieu: number; trang: number; trich: string;
  tranhCai: Array<[string, string]>;           // [ý hoặc rỗng nếu cả câu, lí do]
  saiKiThuat: string;                          // chi tiết trong đề không đúng thực tế kĩ thuật
}

const text = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v)).trim();
const levelNo = (v: unknown) => { const s = text(v); return /vận dụng/i.test(s) ? 2 : /hiểu/i.test(s) ? 1 : /biết/i.test(s) ? 0 : undefined; };
const truth = (v: unknown) => (typeof v === 'boolean' ? v : /^(đ|đúng|true)$/i.test(text(v)) ? true : /^(s|sai|false)$/i.test(text(v)) ? false : undefined);
const byItem = <T,>(v: unknown, read: (x: unknown) => T | undefined): Record<string, T> => {
  const source = Array.isArray(v) ? Object.fromEntries(v.map((x, i) => ['abcd'[i], x])) : v && typeof v === 'object' ? v as Record<string, unknown> : {};
  return Object.fromEntries(Object.entries(source).map(([k, x]) => [k.trim().toLowerCase().charAt(0), read(x)]).filter(([, x]) => x !== undefined)) as Record<string, T>;
};

export function readSolved(raw: unknown): Solved | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const choices = Array.isArray(o.dung) ? o.dung.map(text) : typeof o.dung === 'string' ? (/^\s*[A-D](\s*[,;&]\s*[A-D])*\s*$/i.test(o.dung) ? o.dung.split(/[,;&]/) : [o.dung]) : undefined;
  return {
    dung: choices && [...new Set(choices.map((c) => /^\s*([A-D])(?![\p{L}\d])/iu.exec(c)?.[1].toUpperCase()).filter((c): c is string => !!c))].sort(),
    y: o.y === undefined ? undefined : byItem(o.y, truth),
    dapAn: o.dap_an === undefined ? undefined : text(o.dap_an),
    loiGiai: text(o.loi_giai),
    duDuKien: truth(o.du_du_kien) ?? true,
    thieu: text(o.thieu),
    muc: levelNo(o.muc),
    mucY: byItem(o.muc_y, levelNo),
    taiLieu: Math.round(Number(o.tai_lieu)) || 0,
    trang: Math.round(Number(o.trang)) || 0,
    trich: text(o.trich),
    saiKiThuat: /^(không|không có|false|none|null)?\.?$/i.test(text(o.sai_ki_thuat)) ? '' : text(o.sai_ki_thuat),
    tranhCai: (o.tranh_cai && typeof o.tranh_cai === 'object' && !Array.isArray(o.tranh_cai)
      ? Object.entries(o.tranh_cai as Record<string, unknown>).map(([k, v]): [string, string] => [/^[a-d]$/i.test(k.trim()) ? k.trim().toLowerCase() : '', text(v)])
      : [['', text(Array.isArray(o.tranh_cai) ? o.tranh_cai.join('; ') : o.tranh_cai)] as [string, string]]).filter(([, v]) => v && !/^(không|không có|false|none|null)\.?$/i.test(v)),
  };
}

export const fingerprint = (q: QuestionItem) => JSON.stringify([
  q.passage ?? '', q.question, q.options ?? [], q.type === 'true_false_group' ? '' : String(q.correctAnswer ?? ''),
  (q.subItems ?? []).map((s) => [s.statement, !!s.isCorrect]), (q.rubric ?? []).map((r) => [r.detail, r.point]),
  (q.essayParts ?? []).map((p) => [p.question, p.answer]), q.type === 'essay' ? q.explanation : '', q.figure?.id ?? '',
]);

/** Kết quả kiểm còn hiệu lực với nội dung hiện tại của câu. */
export const openReview = (reviews: Record<string, QuestionReview> | undefined, q: QuestionItem) => {
  const review = reviews?.[q.planId ?? ''];
  return review?.print === fingerprint(q) ? review : undefined;
};

/** Đề đưa cho người giải: chỉ những gì học sinh thấy. */
export const blindSheet = (questions: QuestionItem[]) => questions.map((q) => {
  return [`[${q.planId}] ${q.figure ? `(kèm hình "${q.planId}") ` : ''}${q.passage ? `${q.passage}\n` : ''}${q.question}`,
    ...(q.type === 'mcq_single' ? (q.options ?? []).map((o, i) => `${'ABCD'[i]}. ${o}`) : []),
    ...(q.type === 'true_false_group' ? (q.subItems ?? []).map((s) => `${s.label}) ${s.statement}`) : [])].join('\n');
}).join('\n\n');

const plain = (s: string) => s.normalize('NFC').toLocaleLowerCase('vi-VN').replace(/[$\s.;]+$/g, '').replace(/[\s$]+/g, '');
const sameAnswer = (a: string, b: string) => {
  const num = (s: string) => (/^[-+]?\d+(?:[.,]\d+)?$/.test(plain(s)) ? Number(plain(s).replace(',', '.')) : NaN);
  return plain(a) === plain(b) || Math.abs(num(a) - num(b)) < 1e-9;
};
const why = (s: Solved) => (s.loiGiai ? ` Lí do: ${s.loiGiai}` : '');

/** So kết quả giải mù với đáp án và mức của đề. Toàn bộ kết luận do mã đưa ra, không hỏi AI "đề có đúng không". */
export function judge(q: QuestionItem, slot: ExamSlot, s: Solved | undefined): { issues: ReviewIssue[]; solved?: string } {
  const issues: ReviewIssue[] = [];
  const add = (kind: IssueKind, severity: ReviewIssue['severity'], message: string) => issues.push({ kind, severity, text: message });
  const unsolved = () => ({ issues: [{ kind: 'unsolved' as const, severity: 'warn' as const, text: 'Chưa kiểm được: AI chưa giải lại xong câu này. Bấm kiểm lại hoặc Thầy tự giải.' }] });
  if (!s) return unsolved();
  let solved = '';
  if (slot.type === 'NLC') {
    if (!s.dung) return unsolved();
    const key = String(q.correctAnswer).trim().toUpperCase();
    solved = s.dung.join(', ') || 'không có';
    if (!s.dung.length) add('none', 'error', `Không phương án nào đúng: đề ghi ${key}.${why(s)}`);
    else if (s.dung.length > 1) add('multi', 'error', `Có ${s.dung.length} phương án đúng (${s.dung.join(', ')}), đề ghi ${key}.${why(s)}`);
    else if (s.dung[0] !== key) add('answer', 'error', `Sai đáp án: đề ghi ${key}, giải lại ra ${s.dung[0]}.${why(s)}`);
  } else if (slot.type === 'DS') {
    const subs = q.subItems ?? [];
    if (!s.y || subs.some((x) => s.y![x.label] === undefined)) return unsolved();
    solved = subs.map((x) => `${x.label} ${s.y![x.label] ? 'Đ' : 'S'}`).join(', ');
    const word = (b: boolean) => (b ? 'Đúng' : 'Sai');
    const wrong = subs.filter((x) => s.y![x.label] !== !!x.isCorrect);
    if (wrong.length) add('answer', 'error', `Sai đáp án ở ${wrong.map((x) => `ý ${x.label} (đề ghi ${word(!!x.isCorrect)}, giải lại ra ${word(s.y![x.label])})`).join('; ')}.${why(s)}`);
  } else if (slot.type === 'TLN') {
    if (!s.dapAn) return unsolved();
    solved = s.dapAn;
    if (!sameAnswer(s.dapAn, String(q.correctAnswer))) add('answer', 'error', `Sai đáp án: đề ghi ${q.correctAnswer}, giải lại ra ${s.dapAn}.${why(s)}`);
  } else {
    if (!s.loiGiai && !s.dapAn) return unsolved();
    solved = 'đã giải lại';
  }
  s.tranhCai.forEach(([y, reason]) => add('contested', 'warn', `${y ? `Ý ${y}: đ` : 'Đ'}úng hay sai còn tuỳ điều kiện, dễ bị khiếu nại: ${reason.replace(/\.$/, '')}.`));
  if (s.saiKiThuat) add('contested', 'warn', `Có chi tiết sai thực tế kĩ thuật: ${s.saiKiThuat.replace(/\.$/, '')}.`);
  if (!s.duDuKien) add('data', 'error', `Thiếu dữ kiện để trả lời${s.thieu ? `: ${s.thieu}` : ''}.`);

  const off = (planned: number, real: number | undefined, where: string) => {
    if (real === undefined || real === planned) return;
    const name = (n: number) => LEVEL_NAMES[LEVELS[n]];
    add('level', Math.abs(real - planned) > 1 ? 'error' : 'warn',
      `${where}${where ? 'ma' : 'Ma'} trận đặt mức ${name(planned)}, thực tế ${real < planned ? 'chỉ hỏi ở mức' : 'khó hơn, ở mức'} ${name(real)}.`);
  };
  if (slot.type === 'DS') slot.items.forEach((c, i) => off(LEVELS.indexOf(c.muc), s.mucY['abcd'[i]], `Ý ${'abcd'[i]}: `));
  else off(Math.max(...slot.items.map((c) => LEVELS.indexOf(c.muc))), s.muc, '');
  return { issues, solved };
}

export const keyLabel = (key: string) => { const m = /^(NLC|DS|TLN|TL)(\d+)$/.exec(key)!; return `Câu ${m[2]} phần ${TYPE_NAMES[m[1] as ExamSlot['type']]}`; };

/** Cặp câu trùng ý (ghi vào câu đứng sau, hoặc câu đang kiểm lại), câu làm lộ đáp án câu khác. */
export function pairIssues(raw: unknown, keys: string[], targets = keys): Record<string, ReviewIssue[]> {
  const found: Record<string, ReviewIssue[]> = {};
  const o = (raw ?? {}) as Record<string, unknown>;
  // Mã có thể kèm ý: "DS2c" là ý c của câu DS2
  const split = (v: unknown) => { const m = /^\[?((?:NLC|DS|TLN|TL)\d+)\]?[\s._-]*(?:Ý\s*)?([A-D])?\)?$/.exec(text(v).toUpperCase()); return m ? { key: m[1], part: m[2]?.toLowerCase() ?? '' } : undefined; };
  type End = { key: string; part: string };
  const each = (list: unknown, run: (a: End, b: End, reason: string) => void) => (Array.isArray(list) ? list : []).forEach((x) => {
    if (!Array.isArray(x)) return;
    const [a, b] = [split(x[0]), split(x[1])];
    if (a && b && (a.key !== b.key || (a.part && b.part && a.part !== b.part)) && keys.includes(a.key) && keys.includes(b.key)) run(a, b, text(x[2]).replace(/\.+$/, ''));
  });
  const mine = (e: End) => (e.part ? `Ý ${e.part}: ` : '');
  const name = (e: End) => `${e.part ? `ý ${e.part} của ` : ''}${keyLabel(e.key)}`;
  const add = (key: string, issue: ReviewIssue) => (found[key] ??= []).push(issue);
  each(o.trung, (a, b, reason) => {
    const [early, late] = (a.key === b.key ? a.part < b.part : keys.indexOf(a.key) < keys.indexOf(b.key)) ? [a, b] : [b, a];
    const [first, second] = targets.includes(late.key) ? [early, late] : [late, early];
    add(second.key, { kind: 'duplicate', severity: 'error', part: second.part, text: `${mine(second)}${second.part ? 't' : 'T'}rùng ý với ${name(first)}${reason ? `: ${reason}` : ''}.` });
  });
  // Chỗ mà chính lời dẫn của câu đã nói sẵn đáp án
  (Array.isArray(o.san) ? o.san : []).forEach((x) => {
    const at = Array.isArray(x) ? split(x[0]) : undefined;
    if (at && targets.includes(at.key)) add(at.key, { kind: 'leak', severity: 'warn', text: `${mine(at)}${at.part ? 'l' : 'L'}ời dẫn đã nói sẵn đáp án, học sinh chỉ cần chép lại${text(x[1]) ? `: ${text(x[1]).replace(/\.+$/, '')}` : ''}.` });
  });
  each(o.lo, (a, b, reason) => add(a.key, { kind: 'leak', severity: 'warn', text: `${mine(a)}${a.part ? 'l' : 'L'}àm lộ đáp án ${name(b)}${reason ? `: ${reason}` : ''}.` }));
  return found;
}

/** Phần dò bằng mã: lộ đáp án giữa các câu, dùng sai chữ xếp hạng so với bài, ngược trình tự nhiệt luyện. Không tốn lượt gọi AI. */
export function codeIssues(questions: QuestionItem[], targets: string[], lesson: string, technology: boolean): Record<string, ReviewIssue[]> {
  const found: Record<string, ReviewIssue[]> = {};
  const add = (key: string, issue: ReviewIssue) => (found[key] ??= []).push(issue);
  for (const l of findLeaks(questions)) {
    // Ghi vào câu làm lộ; câu đó không nằm trong lượt kiểm này thì ghi vào câu bị lộ
    const to = `${l.toPart ? `ý ${l.toPart} của ` : ''}${keyLabel(l.to)}`;
    if (l.from === l.to) { if (targets.includes(l.to)) add(l.to, { kind: 'leak', severity: 'error', part: l.toPart, text: `Ý ${l.toPart}: lời dẫn đã nói sẵn đáp án: "${l.quote}"` }); }
    else if (targets.includes(l.from)) add(l.from, { kind: 'leak', severity: 'error', part: l.part, text: l.listed ? `Làm lộ đáp án ${to}: các phương án "${l.quote}" chính là những điều câu đó yêu cầu nêu` : `${l.part ? `Ý ${l.part}: l` : 'L'}àm lộ đáp án ${to}: "${l.quote}"` });
    else if (targets.includes(l.to)) add(l.to, { kind: 'leak', severity: 'error', part: l.toPart, text: `${l.toPart ? `Ý ${l.toPart}: đ` : 'Đ'}áp án bị ${keyLabel(l.from)} ${l.listed ? 'liệt kê sẵn trong các phương án' : 'nói sẵn'}: "${l.quote}"` });
  }
  for (const q of questions) {
    if (!q.planId || !targets.includes(q.planId)) continue;
    const right = q.type === 'mcq_single' ? q.options?.['ABCD'.indexOf(String(q.correctAnswer).trim().toUpperCase())] : undefined;
    const said = [q.passage, q.question, right, ...(q.subItems ?? []).filter((s) => s.isCorrect).map((s) => s.statement), ...(q.rubric ?? []).map((r) => r.detail), ...(q.essayParts ?? []).map((p) => p.answer)].filter(Boolean).join('\n');
    rankFaults(said, lesson, right).forEach((x) => add(q.planId!, { kind: 'expert', severity: 'warn', text: `Gọi sai tên so với bài: ${x}.` }));
    const order = technology && orderFault(said);
    if (order) add(q.planId, { kind: 'expert', severity: 'error', text: `Sai trình tự công nghệ: ${order}.` });
  }
  return found;
}

const words = (s: string) => s.normalize('NFC').toLocaleLowerCase('vi-VN').match(/[\p{L}\d]+/gu) ?? [];
const shingles = (list: string[]) => list.slice(0, Math.max(0, list.length - 2)).map((_, i) => list.slice(i, i + 3).join(' '));

/** Tìm đoạn trích trong phần chữ của tài liệu (cho phép lệch nhẹ do dấu câu, xuống dòng). Trả về trang và đoạn chứa nó. */
export function findQuote(content: string, quote: string): { page: number; passage: string } | undefined {
  const need = shingles(words(quote));
  if (need.length < 3) return undefined;
  const pages = /\[Trang \d+\]:/.test(content)
    ? [...content.matchAll(/\[Trang (\d+)\]:([\s\S]*?)(?=\[Trang \d+\]:|$)/g)].map((m) => ({ page: Number(m[1]), body: m[2] }))
    : [{ page: 0, body: content }];
  const hit = (body: string) => { const have = new Set(shingles(words(body))); return need.filter((x) => have.has(x)).length / need.length; };
  const best = pages.map((p) => ({ ...p, score: hit(p.body) })).sort((a, b) => b.score - a.score)[0];
  if (!best || best.score < 0.7) return undefined;
  const lines = best.body.split(/\n+/).filter((l) => l.trim());
  const top = lines.map((l, i) => [hit(l), i]).sort((a, b) => b[0] - a[0])[0]?.[1] ?? 0;
  return { page: best.page, passage: lines.slice(Math.max(0, top - 2), top + 3).join('\n').trim() };
}
/** Tệp có lớp chữ đủ để dò bằng mã hay chỉ là ảnh quét. */
export const hasText = (doc: UploadedDocItem) => words((doc.content ?? '').replace(/\[Trang \d+\]:/g, '')).length > 80;

const ANSWER_FORMAT = `Mỗi câu một mục, dùng đúng mã trong ngoặc vuông:
{"id": "NLC1",
 "dung": ["B"],                       // câu nhiều lựa chọn: MỌI phương án đúng; không có phương án nào đúng thì []
 "y": {"a": true, "b": false, "c": true, "d": false},      // câu có các ý a) b) c) d) để xét đúng sai
 "dap_an": "0,5",                     // câu trả lời ngắn
 "loi_giai": "lập luận ngắn gọn, tối đa 60 từ; câu tự luận thì đủ các ý chính",
 "du_du_kien": true, "thieu": "",     // false khi đề (và hình kèm) không đủ dữ kiện để kết luận`;

function solvePrompt(config: ExamConfig, questions: QuestionItem[], others: QuestionItem[], hasDocs: boolean): string {
  return `Bạn là giáo viên phản biện đề môn ${config.customSubject || config.subject} lớp ${config.grade}, bộ sách ${config.textbook}. Bạn KHÔNG được cho xem đáp án của đề.
Hãy tự giải từng câu dưới đây như một học sinh giỏi cẩn thận. Với câu nhiều lựa chọn, xét riêng TỪNG phương án xem đúng hay sai rồi mới kết luận; có hai phương án cùng đúng thì ghi cả hai. Không đoán ý người ra đề.

=== CÁC CÂU CẦN GIẢI ===
${blindSheet(questions)}
${others.length ? `\n=== CÁC CÂU KHÁC TRONG ĐỀ (chỉ để xét trùng ý, không cần giải) ===\n${blindSheet(others)}\n` : ''}
=== KẾT QUẢ (một đối tượng JSON) ===
{"cau": [ ... ], "trung": [["NLC1", "DS2", "lí do"]], "lo": [["TL1", "NLC3", "lí do"]], "san": [["DS3a", "lí do"]]}
${ANSWER_FORMAT}
 "tranh_cai": {"d": "lí do"},          // ý (hoặc "cau" cho cả câu) mà đúng sai còn tuỳ điều kiện, hay tài liệu và kiến thức phổ thông không đủ để kết luận chắc chắn; không có thì {}
 "sai_ki_thuat": "",                   // chi tiết trong lời dẫn, phương án hay nhận định ĐÚNG mà sai thực tế nghề nghiệp (sai máy, sai vật liệu, sai trình tự, số liệu vô lí); không có thì để trống
 "muc": "Biết" | "Hiểu" | "Vận dụng", // mức THỰC TẾ học sinh phải dùng để trả lời
 "muc_y": {"a": "Biết", "b": "Biết", "c": "Hiểu", "d": "Vận dụng"},   // chỉ câu xét đúng sai
 "tai_lieu": 1, "trang": 3, "trich": "nguyên văn 8–25 từ trong tài liệu làm căn cứ cho đáp án"}
- Mức: Biết là nhớ lại, nhận ra điều sách nêu sẵn. Hiểu là giải thích, phân biệt, so sánh, đọc ra ý nghĩa. Vận dụng là dùng kiến thức xử lí tình huống mới qua nhiều bước lập luận.
- "trung": hai chỗ hỏi cùng một ý kiến thức, biết chỗ này là làm được chỗ kia. Xét chéo giữa mọi dạng, kể cả TỪNG Ý a) b) c) d) (ghi mã kèm ý, ví dụ "DS2c") với câu nhiều lựa chọn, với câu tự luận và với ý khác TRONG CÙNG CÂU (ví dụ ["DS3b", "DS3c", "lí do"]). Cùng bài nhưng hỏi ý khác thì KHÔNG phải trùng.
- "lo": chỗ thứ nhất nói sẵn đáp án của chỗ thứ hai. Soát cả LỜI DẪN: tình huống của câu này có kể ra đúng điều câu khác hỏi không. Hai ý trong cùng câu cũng xét. Đặc biệt soát câu tự luận yêu cầu kể tên hoặc nêu: các tên đó có xuất hiện ở câu khác, kể cả trong các PHƯƠNG ÁN trắc nghiệm, để học sinh chép lại không. Soát cả từng ý Đúng – Sai: lời dẫn của câu khác có kể đúng trình tự, định nghĩa hay kết luận mà ý đó hỏi không.
- "san": câu hoặc ý mà CHÍNH LỜI DẪN của nó đã nói sẵn đáp án, học sinh chưa học bài cũng chép lại được. Nhận định phải đọc số liệu rồi so sánh, tính toán hay suy luận thêm thì KHÔNG ghi vào đây.
- ${hasDocs ? 'Căn cứ: "tai_lieu" và "trang" theo nhãn của tài liệu gửi kèm; "trich" chép đúng từng chữ. Tài liệu không có đoạn nào làm căn cứ thì ghi "trang": 0, "trich": "". KHÔNG bịa trang hay câu trích.' : 'Không có tài liệu kèm theo: ghi "trang": 0, "trich": "".'}`;
}

function secondPrompt(config: ExamConfig, items: Array<{ q: QuestionItem; claims: string[] }>, essays: Array<{ q: QuestionItem; solution: string }>): string {
  const guide = (q: QuestionItem) => [q.explanation, ...(q.rubric ?? []).map((r) => `- ${r.detail} (${r.point} điểm)`), ...(q.essayParts ?? []).map((p, i) => `${'abcd'[i]}) ${p.answer}`)].filter(Boolean).join('\n');
  return `Bạn là tổ trưởng chuyên môn môn ${config.customSubject || config.subject} lớp ${config.grade}, phân xử những chỗ hai người giải đề không thống nhất.
${items.length ? `
=== PHẦN 1: CÁC CÂU CÓ Ý KIẾN KHÁC NHAU ===
Tự giải lại từ đầu, cân nhắc các ý kiến nhưng không mặc định ý kiến nào đúng.
${items.map(({ q, claims }) => `${blindSheet([q])}\nÝ kiến: ${claims.join(' | ')}`).join('\n\n')}
` : ''}${essays.length ? `
=== PHẦN 2: HƯỚNG DẪN CHẤM TỰ LUẬN CẦN THẨM ĐỊNH ===
Hướng dẫn chấm có đúng kiến thức, đúng phép tính, trả lời đủ câu hỏi không? Đề nêu điều kiện nào (độ chính xác, số lượng, thời gian...) thì hướng dẫn chấm có xử lí điều kiện đó không? Thiếu một điều kiện là lỗi. Diễn đạt khác nhau thì không phải lỗi.
${essays.map(({ q, solution }) => `${blindSheet([q])}\nHướng dẫn chấm: ${guide(q)}\nLời giải độc lập để đối chiếu: ${solution}`).join('\n\n')}
` : ''}
=== KẾT QUẢ (một đối tượng JSON) ===
{"cau": [ ... các câu phần 1 ... ], "tu_luan": [{"id": "TL1", "dat": true, "loi": "chỗ sai cụ thể, đạt thì để trống"}]}
${ANSWER_FORMAT}}`;
}

const EXPERT: Record<string, string> = { trinh_tu: 'Sai trình tự công nghệ', ten_goi: 'Gọi sai tên so với bài', mau_thuan: 'Mâu thuẫn với bài học' };

/** Soát riêng phần chuyên môn, có cả đáp án và hướng dẫn chấm: người giải mù chỉ lo tìm đáp án nên hay bỏ qua chi tiết sai trong lời dẫn. */
export function expertPrompt(config: ExamConfig, questions: QuestionItem[], hasDocs: boolean): string {
  const sheet = questions.map((q) => {
    const key = q.type === 'mcq_single' ? [...(q.options ?? []).map((o, i) => `${'ABCD'[i]}. ${o}`), `Đáp án: ${q.correctAnswer}`]
      : q.type === 'true_false_group' ? (q.subItems ?? []).map((s) => `${s.label}) ${s.statement} (đề ghi: ${s.isCorrect ? 'đúng' : 'sai'})`)
        : q.type === 'essay' ? ['Hướng dẫn chấm:', ...(q.rubric ?? []).map((r) => `- ${r.detail}`), ...(q.essayParts ?? []).map((p) => `- ${p.question} → ${p.answer}`)] : [`Đáp án: ${q.correctAnswer}`];
    return [`[${q.planId}] ${q.passage ? `${q.passage}\n` : ''}${q.question}`, ...key].join('\n');
  }).join('\n\n');
  return `Bạn là chuyên gia trong nghề và là giáo viên lâu năm môn ${config.customSubject || config.subject} lớp ${config.grade}, bộ sách ${config.textbook}. Việc duy nhất của bạn là tìm LỖI CHUYÊN MÔN trong từng câu dưới đây. Không giải lại, không nhận xét văn phong, mức độ hay độ khó.

=== CÁC CÂU ===
${sheet}

=== CHỈ TÌM BA LOẠI LỖI ===
Đọc từng câu theo ba lượt, mỗi lượt một loại:
1. "trinh_tu": thứ tự công việc nêu trong câu sai thực tế nghề nghiệp, hoặc phương pháp, máy, vật liệu, dụng cụ không hợp với sản phẩm. Dựng lại quy trình mà câu mô tả thành các bước 1, 2, 3 rồi kiểm từng bước có đứng được sau bước trước không (ví dụ kích thước, độ nhám cuối cùng mà lại đạt trước một công đoạn làm chi tiết biến dạng). Nhiệt luyện trước, gia công tinh hoặc mài sau là ĐÚNG thực tế, dù bài học xếp mục gia công tạo hình trước mục xử lí cơ tính: không báo.
2. "ten_goi": câu gán cho một khái niệm cái tên, vai trò hoặc thứ bậc khác với cách bài học gọi (ví dụ gọi một thành phần là "cốt lõi", "chính", "cơ bản" trong khi bài dành chữ đó cho khái niệm khác), khiến học sinh học đúng bài lại trả lời khác đáp án.
3. "mau_thuan": lời dẫn, phương án đúng, nhận định ghi đúng hoặc hướng dẫn chấm nói ngược với bài học, hoặc hai chỗ trong cùng câu nói ngược nhau.
Nhận định đề đã ghi "sai" và phương án nhiễu thì CỐ Ý sai, không báo.
Mỗi lỗi phải chép NGUYÊN VĂN cụm từ sai trong câu vào "trich" (4 đến 20 từ, liền nhau). ${hasDocs ? 'Lỗi loại 2 và 3 phải đối chiếu với tài liệu gửi kèm và nêu bài ghi thế nào trong "vi_sao".' : 'Không có tài liệu kèm theo: chỉ báo lỗi loại 2 và 3 khi chắc chắn trái với sách giáo khoa.'} Chỉ báo điều chắc chắn sai; câu không có lỗi thì không ghi.

Trả về JSON: {"loi": [{"id": "DS1", "loai": "trinh_tu", "trich": "nguyên văn trong câu", "vi_sao": "sai ở đâu, dưới 35 từ", "sua": "sửa thành gì, dưới 25 từ"}]}. Không có lỗi nào thì {"loi": []}.`;
}

/** Chỉ nhận lỗi mà cụm từ trích có thật trong câu, để AI không báo lỗi tưởng tượng. */
export function expertIssues(raw: unknown, questions: QuestionItem[]): Record<string, ReviewIssue[]> {
  const found: Record<string, ReviewIssue[]> = {};
  const list = (raw as { loi?: unknown } | null)?.loi;
  const flat = (s: string) => ` ${words(s).join(' ')} `;
  for (const row of (Array.isArray(list) ? list : []) as Array<Record<string, unknown> | string>) {
    if (!row || typeof row !== 'object') continue;
    const id = text(row.id).replace(/[[\]]/g, '').toUpperCase(), quote = text(row.trich), reason = text(row.vi_sao).replace(/\.+$/, ''), fix = text(row.sua).replace(/\.+$/, '');
    const q = questions.find((x) => x.planId === id);
    if (!q || !reason || words(quote).length < 2) continue;
    const whole = flat([q.passage, q.question, ...(q.options ?? []), ...(q.subItems ?? []).map((s) => s.statement), ...(q.rubric ?? []).map((r) => r.detail)].filter(Boolean).join(' '));
    if (!whole.includes(flat(quote))) continue;
    if (text(row.loai) === 'trinh_tu' && /nhiệt luyện|tôi|ram/iu.test(reason) && heatFirst(quote)) continue;      // AI hay bắt lỗi oan chỗ này
    (found[id] ??= []).push({ kind: 'expert', severity: 'error', text: `${EXPERT[text(row.loai)] ?? 'Lỗi chuyên môn'} ở chỗ "${quote}": ${reason}.${fix ? ` Nên sửa: ${fix}.` : ''}` });
  }
  return found;
}

export async function ask(parts: Part[], key: string, avoid?: string, thinking: 'low' | 'medium' | 'high' = 'medium'): Promise<{ json: Record<string, unknown>; model: string; skipped: SkippedModel[] }> {
  const { data, usedModel, skipped } = await fetchGeminiWithFallback({ contents: [{ parts }] }, key,
    { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 65536, models: REVIEW_MODELS, avoid, thinking });
  const parsed = safeJsonParse(extractTextFromGeminiResponse(data));
  if (!parsed || typeof parsed !== 'object') throw new Error('AI trả về kết quả không đọc được');
  return { json: (Array.isArray(parsed) ? { cau: parsed } : parsed) as Record<string, unknown>, model: usedModel, skipped };
}
const rows = (v: unknown) => new Map((Array.isArray(v) ? v : []).filter((x) => x?.id).map((x) => [text(x.id).replace(/[[\]]/g, '').toUpperCase(), x as Record<string, unknown>]));
const figureParts = (questions: QuestionItem[]): Part[] => questions.filter((q) => q.figure).flatMap((q) => [
  { text: `HÌNH "${q.planId}"` }, { inlineData: { mimeType: q.figure!.dataUrl.slice(5, q.figure!.dataUrl.indexOf(';')), data: q.figure!.dataUrl.split(',')[1] } }]);

/** Dò căn cứ: tệp có chữ thì mã tự tìm; tệp quét ảnh thì cho AI xem riêng đúng trang đã dẫn và hỏi có đoạn đó không. */
async function checkEvidence(docs: UploadedDocItem[], solved: Map<string, Solved>, key: string): Promise<Map<string, Evidence>> {
  const result = new Map<string, Evidence>();
  const images: Array<{ id: string; e: Evidence }> = [];
  for (const [id, s] of solved) {
    const doc = docs[s.taiLieu - 1] ?? (docs.length === 1 ? docs[0] : undefined);
    if (!doc || !s.trich) continue;
    const e: Evidence = { docId: doc.id, docName: doc.name, page: s.trang, quote: s.trich, checked: 'chưa dò' };
    if (hasText(doc)) {
      const found = findQuote(doc.content, s.trich);
      // Chép không đúng nguyên văn nhưng bài có nói điều đó: lấy chính đoạn của bài làm căn cứ
      const near = found ? undefined : nearPassage(doc.content, s.trich), at = near && findQuote(doc.content, near);
      if (near && at) { result.set(id, { ...e, page: at.page, quote: near, checked: 'chữ' }); continue; }
      result.set(id, found ? { ...e, page: found.page, checked: 'chữ' } : { ...e, page: canReadPages(doc) ? s.trang : 0, checked: 'không thấy' });
      continue;
    }
    result.set(id, e);
    if (!canReadPages(doc)) continue;
    const pages = await pageCount(doc.id).catch(() => 0);
    if (s.trang < 1 || s.trang > pages) { if (pages) e.checked = 'không thấy'; continue; }
    images.push({ id, e });
  }
  if (!images.length) return result;
  try {
    const parts: Part[] = [{ text: `Mỗi mục dưới đây nói một đoạn trích nằm trên một trang. Nhìn đúng ảnh trang đó và trả lời: trang có đoạn này không (cho phép khác dấu câu, xuống dòng; khác ý hoặc chỉ gần giống thì là KHÔNG)?
${images.map(({ id, e }) => `- id "${id}", ảnh "${e.docId}#${e.page}": "${e.quote}"`).join('\n')}
Trả về JSON: {"cau": [{"id": "NLC1", "co": true, "box_2d": [ymin, xmin, ymax, xmax]}]}, box_2d thang 0–1000 ôm sát đoạn đó; không có thì "co": false và bỏ box_2d.` }];
    for (const name of new Set(images.map(({ e }) => `${e.docId}#${e.page}`))) {
      const cut = name.lastIndexOf('#');
      parts.push({ text: `ẢNH "${name}"` }, jpegPart(await renderPage(name.slice(0, cut), Number(name.slice(cut + 1)), 1400)));
    }
    const answers = rows((await ask(parts, key, undefined, 'low')).json.cau);
    images.forEach(({ id, e }) => {
      const co = truth(answers.get(id)?.co);
      if (co === undefined) return;
      e.checked = co ? 'ảnh' : 'không thấy';
      if (co) e.box = validBox(answers.get(id)?.box_2d);
    });
  } catch (error) { console.warn('Chưa dò lại được căn cứ:', error); }
  return result;
}

/** Tài liệu làm căn cứ. Không tải tệp nào thì lấy phần nội dung bài học giáo viên dán vào. */
export function sourceDocs(config: Pick<ExamConfig, 'uploadedDocs' | 'readingPassage'>): UploadedDocItem[] {
  if (config.uploadedDocs?.length) return config.uploadedDocs;
  const pasted = { id: 'noi-dung-dan', name: 'Nội dung bài học Thầy đã dán', content: config.readingPassage ?? '' } as UploadedDocItem;
  return hasText(pasted) ? [pasted] : [];
}

/** Các câu nên tự viết lại sau khi kiểm: câu lỗi trước, rồi câu hỏi dưới mức, lộ đáp án, gây tranh cãi, cách viết kém. */
export function repairKeys(found: Record<string, QuestionReview>): string[] {
  const soft = (i: ReviewIssue) => !!i.drift || ['leak', 'contested', 'style', 'expert'].includes(i.kind) || (i.kind === 'level' && /chỉ hỏi ở mức/.test(i.text));
  const error = Object.keys(found).filter((k) => found[k].issues.some((i) => i.severity === 'error'));
  return [...error, ...Object.keys(found).filter((k) => !error.includes(k) && found[k].issues.some(soft))];
}
/** Điểm xấu của một câu, để so câu viết lại với câu cũ. Thiếu căn cứ trong sách không tính, vì đề cần có phần mở rộng. */
export const badness = (review?: QuestionReview) => (review?.issues ?? []).reduce((sum, i) =>
  sum + (i.severity === 'error' ? 4 : i.kind === 'evidence' ? 0 : i.kind === 'unsolved' ? 3 : 1), 0);

export interface ReviewInput {
  config: ExamConfig; apiKey?: string; questions: QuestionItem[]; cauList: CauItem[];
  only?: string[]; onProgress?: (message: string) => void;
  table?: IdeaTable;                           // bảng ý đã duyệt: soi thêm câu có hỏi lệch sang ý của câu khác không
}

/** Thẩm định cả đề, hoặc riêng các câu trong `only` (sau khi sửa, đổi câu). */
export async function reviewExam({ config, apiKey, questions, cauList, only, onProgress, table }: ReviewInput): Promise<Record<string, QuestionReview>> {
  const key = resolveApiKey(apiKey);
  if (!key) throw new Error('Cần mã Gemini để kiểm đề. Bấm "Cấu hình AI" ở góc trên để nhập mã.');
  const slots = examSlots(cauList);
  const targets = slots.filter((s) => !only || only.includes(s.key)).flatMap((slot) => {
    const q = questions.find((x) => x.planId === slot.key);
    return q ? [{ slot, q }] : [];
  });
  const docs = sourceDocs(config);
  const technology = isTechnology(config.customSubject || config.subject) && Number(config.grade) > 5;
  // Người kiểm nên khác mô hình đã viết phần lớn đề
  const writers = targets.map(({ q }) => q.draftedBy).filter((m): m is string => !!m);
  const avoid = writers.sort((a, b) => writers.filter((x) => x === b).length - writers.filter((x) => x === a).length)[0];
  try {
    onProgress?.(`Đang giải lại ${targets.length} câu mà không xem đáp án...`);
    const source = await docParts(docs);
    let model = '', skipped: SkippedModel[] = [];
    const solved = new Map<string, Solved>();
    let pairs: Record<string, ReviewIssue[]> = {};
    for (let round = 0; round < 2; round++) {
      const left = targets.filter(({ q, slot }) => judge(q, slot, solved.get(slot.key)).issues.some((i) => i.kind === 'unsolved')).map(({ q }) => q);
      if (!left.length) break;
      const others = questions.filter((q) => !left.includes(q));
      const answer = await ask([{ text: solvePrompt(config, left, round ? [] : others, docs.length > 0) }, ...figureParts(left), ...source], key, avoid);
      if (!model) { model = answer.model; skipped = answer.skipped; }
      rows(answer.json.cau).forEach((row, id) => { const s = readSolved(row); if (s && left.some((q) => q.planId === id)) solved.set(id, s); });
      if (!round) pairs = pairIssues(answer.json, slots.map((s) => s.key), targets.map(({ slot }) => slot.key));
    }

    const first = new Map(targets.map(({ q, slot }) => [slot.key, judge(q, slot, solved.get(slot.key))]));
    const hard = (i: ReviewIssue) => ['answer', 'multi', 'none', 'data'].includes(i.kind);
    const disputed = targets.filter(({ slot }) => first.get(slot.key)!.issues.some(hard));
    const essays = targets.filter(({ q, slot }) => slot.type === 'TL' && solved.get(slot.key) && q);
    onProgress?.(`Đang phân xử ${disputed.length} chỗ lệch, thẩm định ${essays.length} hướng dẫn chấm, soát chuyên môn và dò căn cứ trong tài liệu...`);
    const claims = ({ q, slot }: (typeof targets)[number]) => {
      const s = solved.get(slot.key)!;
      const mine = slot.type === 'NLC' ? s.dung!.join(' và ') || 'không phương án nào đúng' : slot.type === 'DS' ? first.get(slot.key)!.solved! : s.dapAn || 'thiếu dữ kiện';
      const theirs = slot.type === 'NLC' ? String(q.correctAnswer) : slot.type === 'DS' ? (q.subItems ?? []).map((x) => `${x.label} ${x.isCorrect ? 'Đ' : 'S'}`).join(', ') : slot.type === 'TL' ? 'đủ dữ kiện' : String(q.correctAnswer);
      // Xếp theo thứ tự chữ cái để không lộ đâu là đáp án của đề
      return [...new Set([mine, theirs, ...(s.duDuKien ? [] : [`đề thiếu dữ kiện: ${s.thieu}`])])].sort();
    };
    // Phân xử đáp án phải đi riêng: các việc còn lại có in đáp án của đề nên không được để người phân xử nhìn thấy.
    // Ba việc còn lại gộp một lượt gọi, vì mã miễn phí chỉ có ít lượt mỗi ngày.
    const drifting = !!table && Object.keys(table.units).length > 0;
    const jobs = [
      ...(essays.length ? [secondPrompt(config, [], essays.map(({ q, slot }) => ({ q, solution: solved.get(slot.key)!.loiGiai || solved.get(slot.key)!.dapAn || '' })))] : []),
      ...(drifting ? [driftPrompt(table!, questions, targets.map(({ slot }) => slot))] : []),
      expertPrompt(config, targets.map(({ q }) => q), docs.length > 0),
    ];
    const [second, evidence, checks] = await Promise.all([
      disputed.length
        ? ask([{ text: secondPrompt(config, disputed.map((t) => ({ q: t.q, claims: claims(t) })), []) }, ...figureParts(disputed.map(({ q }) => q)), ...source], key, avoid)
          .catch((error) => { console.warn('Lượt phân xử lỗi:', error); return undefined; })
        : undefined,
      checkEvidence(docs, solved, key),
      ask([{ text: jobs.length === 1 ? jobs[0] : `Có ${jobs.length} việc ĐỘC LẬP dưới đây. Làm kĩ từng việc như thể chỉ có một mình nó, rồi trả về MỘT đối tượng JSON duy nhất gộp đủ mọi khoá mà các việc yêu cầu (${[essays.length ? '"tu_luan"' : '', drifting ? '"hoi"' : '', '"loi"'].filter(Boolean).join(', ')}). Thiếu một khoá là hỏng cả bài.\n\n${jobs.map((job, i) => `##### VIỆC ${i + 1} #####\n${job}`).join('\n\n')}` },
        ...figureParts(targets.map(({ q }) => q)), ...source], key, avoid, 'high').then(({ json }) => json).catch((error) => { console.warn('Lượt soát gộp lỗi:', error); return undefined; }),
    ]);
    const drift = drifting && checks ? ideaDrift(checks, table!, slots, targets.map(({ slot }) => slot.key), questions) : {};
    const expert = Array.isArray(checks?.loi) ? expertIssues(checks, targets.map(({ q }) => q)) : undefined;
    const blocked = [...new Map([...skipped, ...modelTrouble()].filter((s) => s.model !== model).map((s) => [s.model, s])).values()];
    const coded = codeIssues(questions, targets.map(({ slot }) => slot.key), docs.filter(hasText).map((d) => d.content).join('\n'), technology);
    const again = rows(second?.json.cau), graded = rows(checks?.tu_luan);

    return Object.fromEntries(targets.map(({ q, slot }): [string, QuestionReview] => {
      const base = first.get(slot.key)!;
      let issues = base.issues;
      if (issues.some(hard)) {
        const s2 = readSolved(again.get(slot.key));
        const verdict = s2 && judge(q, slot, s2);
        if (!verdict || verdict.issues.some((i) => i.kind === 'unsolved')) {
          issues = issues.map((i) => (hard(i) ? { ...i, text: `${i.text} (Mới giải một lượt, chưa phân xử được lần hai.)` } : i));
        } else {
          const confirmed = verdict.issues.filter(hard);
          issues = [...confirmed, ...issues.filter((i) => !hard(i))];
          if (!confirmed.length) issues.unshift({ kind: 'doubt', severity: 'warn', text: `Hai lượt giải không thống nhất: lượt đầu thấy lệch đáp án, lượt hai đồng ý với đề. Thầy nên xem lại. Ý kiến lượt đầu: ${base.issues.filter(hard).map((i) => i.text).join(' ')}` });
        }
      }
      if (slot.type === 'TL' && solved.has(slot.key)) {
        const row = graded.get(slot.key);
        const ok = truth(row?.dat);
        if (ok === undefined) issues = [...issues, { kind: 'unsolved', severity: 'warn', text: 'Chưa thẩm định được hướng dẫn chấm câu này.' }];
        else if (!ok) issues = [...issues, { kind: 'essay', severity: 'error', text: `Hướng dẫn chấm có lỗi: ${text(row?.loi) || 'AI không nêu rõ chỗ sai'}.` }];
      }
      issues = [...issues, ...(expert ? expert[slot.key] ?? [] : [{ kind: 'unsolved' as const, severity: 'warn' as const, text: 'Chưa soát được phần chuyên môn của câu này. Bấm Kiểm lại cả đề.' }]), ...(coded[slot.key] ?? []).filter((c) => !(c.kind === 'expert' && (expert?.[slot.key] ?? []).some((x) => x.text.slice(0, 12) === c.text.slice(0, 12)))), ...(pairs[slot.key] ?? []).filter((p) => !(p.kind === 'leak' && (coded[slot.key] ?? []).some((c) => c.kind === 'leak' && c.part === (p.part ?? '')))), ...(drift[slot.key] ?? []).filter((d) => !(pairs[slot.key] ?? []).some((p) => p.kind === 'duplicate' && p.part === d.part)), ...styleFaults(q, { technology }).map((x): ReviewIssue => ({ kind: 'style', severity: 'warn', text: `${x}.` }))];
      const cited = evidence.get(slot.key);
      const e = table && (!cited || cited.checked === 'không thấy') ? tableEvidence(table, slot, docs) ?? cited : cited;
      if (docs.length && solved.has(slot.key)) {
        if (!e) issues = [...issues, { kind: 'evidence', severity: 'warn', text: 'Chưa có căn cứ trong tài liệu. Nếu là phần mở rộng ngoài SGK thì Thầy xem có hợp lí không.' }];
        else if (e.checked === 'không thấy') issues = [...issues, { kind: 'evidence', severity: 'warn', text: `Căn cứ AI dẫn không có trong tài liệu${e.page ? ` (trang ${e.page})` : ''}: "${e.quote}".` }];
      }
      return [slot.key, { print: fingerprint(q), issues, solved: base.solved, evidence: e, model, skipped: blocked }];
    }));
  } catch (error) {
    throw new Error(translateErrorToVietnamese(error instanceof Error ? error.message : String(error)));
  }
}

