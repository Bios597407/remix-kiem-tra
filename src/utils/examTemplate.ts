/**
 * Mô hình dữ liệu THUẦN cho "form chuẩn" đề kiểm tra (mẫu ĐỀ KIỂM TRA - RÚT GỌN - CHUẨN CHỈNH):
 * PHẦN 1: ĐỀ KIỂM TRA  +  PHẦN 2: ĐÁP ÁN - HƯỚNG DẪN CHẤM.
 *
 * Không phụ thuộc thư viện docx/React → chạy được trong Node để kiểm thử.
 * Đáp án/giải thích chỉ lấy từ dữ liệu câu hỏi (của đúng mã đề đã trộn); thiếu thì để trống, không bịa.
 */
import { ExamConfig, QuestionItem } from '../types/exam';
import { answerOrMissing } from './answerIntegrity';
import { cleanRubricDetail } from './answerKeyRules';
import { rubricGroups } from './essayAssessment';
import { latexTextToUnicode } from './latexToUnicode';
import { sanitizeInlineHtml } from './safeHtml';
import { materialHeightTw } from './materialRender';
import { createFigureRegistry } from './figureShare';

// ───────────────────────── Thông số đo từ mẫu (word/document.xml) ─────────────────────────
/** Đơn vị twip (1/20 pt). Mẫu: lề trên/dưới 1080, trái/phải 1152; Times New Roman 11 pt. */
export const TPL = {
  marginTopBottom: 1080,
  marginLeftRight: 1152,
  headerFooter: 720,
  page: {
    Letter: { width: 12240, height: 15840 },
    A4: { width: 11906, height: 16838 },
  },
  /** Bề rộng vùng chữ của mẫu (Letter): 12240 − 2×1152. Các bảng trong mẫu được co giãn theo tỉ lệ này. */
  templateContentWidth: 9936,
  font: 'Times New Roman',
  size: 22, // 11 pt (nửa-pt)
  lineAuto: 276, // giãn dòng 1,15
  paraAfter: 60, // Normal: sau đoạn 3 pt
  optionIndent: 288,
  colors: {
    heading: '003366',
    divider: '787878',
    answer: 'B40000',
    true: '008000',
    false: 'C80000',
    gridBorder: 'CCCCCC',
    rubricBorder: 'E0E0E0',
    mcqHeadFill: 'EAECEE',
    tableHeadFill: 'D6EAF8',
  },
  /** Bảng tiêu đề 2 cột (viền ẩn), rộng 10300 (lấn lề 364). */
  headerTable: { width: 10300, cols: [4847, 5453], rowHeight: 1301 },
  /** Bảng đáp án Đúng/Sai: Câu hỏi | Lệnh hỏi | Đáp án | Hướng dẫn giải thích ngắn gọn. */
  tfTableCols: [1728, 1152, 1440, 5472],
  /** Bảng barem tự luận: nội dung | điểm. */
  essayTableCols: [8064, 1728],
} as const;

export type PageSize = 'A4' | 'Letter';

// ───────────────────────── Định dạng số kiểu Việt Nam ─────────────────────────
/** 4 → "4,0"; 0.5 → "0,5"; 0.25 → "0,25"; 1.75 → "1,75". */
export function viScore(n: number): string {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  if (Number.isInteger(v)) return `${v},0`;
  return v.toFixed(2).replace(/0$/, '').replace('.', ',');
}

/** Số cố định 2 chữ số thập phân: 0.1 → "0,10" (khối quy tắc Đúng/Sai). */
export function viScore2(n: number): string {
  return (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace('.', ',');
}

// ───────────────────────── Chữ: LaTeX → Unicode, HTML an toàn → đoạn chữ có định dạng ─────────────────────────
/** Ký tự không hợp lệ trong XML 1.0 (ký tự điều khiển, U+FFFE/U+FFFF, nửa cặp surrogate lẻ) → bỏ, để docx luôn mở được. */
const XML_INVALID = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function stripXmlInvalid(text: string): string {
  return text ? String(text).replace(XML_INVALID, '') : '';
}

/** Như formatLatexToUnicode của docxExporter: LaTeX → Unicode, bỏ ** * markdown, gộp khoảng trắng. */
export function toWordText(text: string): string {
  if (!text) return '';
  let cleaned = latexTextToUnicode(stripXmlInvalid(String(text)));
  cleaned = cleaned.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1');
  return cleaned.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
}

export interface InlineRun {
  text: string;
  bold?: boolean;
  italics?: boolean;
  underline?: boolean;
  subScript?: boolean;
  superScript?: boolean;
  /** Xuống dòng trước đoạn chữ này. */
  breakBefore?: boolean;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', le: '≤', ge: '≥', ne: '≠',
  times: '×', divide: '÷', deg: '°', plusmn: '±', minus: '−', hellip: '…', ndash: '–', mdash: '—',
  rarr: '→', larr: '←', harr: '↔', rArr: '⇒', lArr: '⇐', hArr: '⇔', middot: '·', bull: '•',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/gi, (m, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[body] ?? m;
  });
}

/**
 * Chữ (có thể kèm LaTeX/HTML) → các đoạn chữ có định dạng. HTML đi qua sanitizeInlineHtml
 * (chỉ giữ b/i/u/strong/em/sub/sup/mark/br); mọi thẻ khác hiện như chữ thường, không thực thi.
 */
export function inlineRuns(raw: string, base: Omit<InlineRun, 'text' | 'breakBefore'> = {}): InlineRun[] {
  const safe = sanitizeInlineHtml(toWordText(raw)).replace(/<br>/g, '\n');
  const runs: InlineRun[] = [];
  const depth = { b: 0, i: 0, u: 0, sub: 0, sup: 0 };
  let pendingBreak = false;
  const push = (chunk: string) => {
    const lines = stripXmlInvalid(decodeEntities(chunk)).split('\n');
    lines.forEach((line, idx) => {
      if (idx > 0) pendingBreak = true;
      if (!line) return;
      runs.push({
        ...base,
        text: line,
        ...(depth.b > 0 ? { bold: true } : {}),
        ...(depth.i > 0 ? { italics: true } : {}),
        ...(depth.u > 0 ? { underline: true } : {}),
        ...(depth.sub > 0 ? { subScript: true } : {}),
        ...(depth.sup > 0 ? { superScript: true } : {}),
        ...(pendingBreak ? { breakBefore: true } : {}),
      });
      pendingBreak = false;
    });
  };
  const tagRe = /<(\/?)(b|strong|i|em|u|sub|sup|mark)>/g;
  let last = 0;
  for (const m of safe.matchAll(tagRe)) {
    push(safe.slice(last, m.index));
    last = (m.index ?? 0) + m[0].length;
    const tag = m[2];
    const key = tag === 'strong' ? 'b' : tag === 'em' ? 'i' : tag === 'mark' ? 'b' : (tag as keyof typeof depth);
    depth[key] = Math.max(0, depth[key] + (m[1] ? -1 : 1));
  }
  push(safe.slice(last));
  if (pendingBreak && runs.length) runs.push({ ...base, text: '', breakBefore: true });
  return runs;
}

/** Chữ thuần (dùng cho ước lượng độ dài). */
export function plainText(raw: string): string {
  return inlineRuns(raw).map((r) => (r.breakBefore ? '\n' : '') + r.text).join('');
}

// ───────────────────────── Mô hình đề ─────────────────────────
export interface TemplateHeader {
  department: string;
  school: string;
  /** "ĐỀ CHÍNH THỨC" hoặc rỗng khi tắt. */
  officialLabel: string;
  examTitle: string;
  academicYear: string;
  subjectLine: string;
  durationLine: string;
  examCode: string;
}

interface BaseItem {
  number: number;
  question: QuestionItem;
  /** Ngữ liệu chung (passage) — chỉ in ở câu đầu tiên của cụm có cùng ngữ liệu. */
  passage?: string;
  stem: string;
  score: number;
}

export interface McqItem extends BaseItem {
  kind: 'mcq';
  options: string[];
  /** Đáp án của đúng mã đề này (sau trộn). */
  answer: string;
}

export interface TfItem extends BaseItem {
  kind: 'tf';
  items: Array<{ label: string; statement: string; isCorrect?: boolean; explanation: string }>;
}

export interface ShortItem extends BaseItem {
  kind: 'short';
  answer: string;
  explanation: string;
}

export interface EssayItem extends BaseItem {
  kind: 'essay';
  /** Các ý a), b)… (điểm theo barem nếu khớp đặc tả, không có thì không ghi điểm). */
  parts: Array<{ label: string; point?: number; text: string }>;
  rubric: Array<{ detail: string; point: number }>;
}

export type TemplateItem = McqItem | TfItem | ShortItem | EssayItem;
export type SectionKind = TemplateItem['kind'];

export interface TemplateSection {
  kind: SectionKind;
  roman: string;
  score: number;
  /** Tiêu đề mục ở Phần 1, vd "I. PHẦN TRẮC NGHIỆM NHIỀU LỰA CHỌN (4,0 điểm)". */
  title: string;
  /** Dòng hướng dẫn in nghiêng ngay dưới tiêu đề (rỗng = không có). */
  instruction: string;
  /** Tiêu đề mục ở Phần 2. */
  keyTitle: string;
  /** Dòng/khối ghi chú in nghiêng ở Phần 2 (mỗi phần tử một dòng). */
  keyNotes: string[];
  items: TemplateItem[];
}

export interface ExamTemplateModel {
  mode: 'full' | 'examOnly';
  pageSize: PageSize;
  header: TemplateHeader;
  sections: TemplateSection[];
  /** Số trang Phần 1: nhập tay (manualPageCount) hoặc ước lượng. */
  part1Pages: number;
  part1PagesIsManual: boolean;
}

export interface ExamTemplateOptions {
  mode?: 'full' | 'examOnly';
  examCode?: string;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];
const PART_OF: Record<string, SectionKind> = { part1: 'mcq', part2: 'tf', part3: 'short', part4: 'essay' };
const TYPE_OF: Record<string, SectionKind> = {
  mcq_single: 'mcq', true_false_group: 'tf', short_answer: 'short', essay: 'essay',
};
const DEFAULT_SCORE: Record<SectionKind, number> = { mcq: 0.25, tf: 1, short: 0.5, essay: 1 };

function kindOf(q: QuestionItem): SectionKind {
  return PART_OF[q.part] ?? TYPE_OF[q.type] ?? 'mcq';
}

const LEADING_CAU = /^\s*Câu\s*\d+\s*[.:]\s*/iu;
const OPTION_PREFIX = /^\s*(?:[A-D][.:)]\s*)+/u;
const SUB_PREFIX = /^\s*[a-d]\)\s*/u;

/** Tách ý tự luận: khối đuôi "a) …\nb) …" ứng với barem (do applyEssayPlan dựng). */
function essayParts(q: QuestionItem): { stem: string; parts: EssayItem['parts'] } {
  const text = (q.question ?? '').replace(LEADING_CAU, '').trimEnd();
  const groups = rubricGroups(Array.isArray(q.rubric) ? q.rubric : []);
  const ep = q.essayParts ?? [];
  if (ep.length && groups.length === ep.length) {
    const labels = groups.map((g) => g.step);
    if (labels.every((y) => /^[a-zđ]$/iu.test(y))) {
      const block = labels.map((y, i) => `${y}) ${(ep[i]?.question ?? '').trim()}`).join('\n');
      if (text === block || text.endsWith(`\n${block}`)) {
        return {
          stem: text === block ? '' : text.slice(0, text.length - block.length - 1),
          parts: labels.map((y, i) => ({ label: y, point: groups[i].point, text: (ep[i]?.question ?? '').trim() })),
        };
      }
    }
  }
  return { stem: text, parts: [] };
}

function sectionTexts(kind: SectionKind, roman: string, score: number, items: TemplateItem[]) {
  const n = items.length;
  const s = viScore(score);
  const unitScores = [...new Set(items.map((it) => Math.round(it.score * 100)))];
  const unit = unitScores.length === 1 ? viScore(unitScores[0] / 100) : '';
  const perItem = unit
    ? `Mỗi câu trả lời đúng được ${unit} điểm. Tổng cộng ${n} câu = ${s} điểm.`
    : `Tổng cộng ${n} câu = ${s} điểm (điểm từng câu ghi trong bảng).`;
  switch (kind) {
    case 'mcq':
      return {
        title: `${roman}. PHẦN TRẮC NGHIỆM NHIỀU LỰA CHỌN (${s} điểm)`,
        instruction: `Thí sinh chọn một phương án trả lời đúng duy nhất trong mỗi câu hỏi từ Câu 1 đến Câu ${n}.`,
        keyTitle: `${roman}. ĐÁP ÁN PHẦN TRẮC NGHIỆM NHIỀU LỰA CHỌN (${s} điểm)`,
        keyNotes: [perItem],
      };
    case 'tf': {
      const tfItems = items as TfItem[];
      const counts = [...new Set(tfItems.map((it) => it.items.length))];
      const labels = (tfItems[0]?.items ?? []).map((it) => `${it.label})`).join(', ');
      let notes: string[];
      if (unitScores.length === 1 && counts.length === 1 && counts[0] === 4) {
        const q = unitScores[0] / 100;
        notes = [
          `Quy tắc tính điểm theo quy định Bộ GD&ĐT cho mỗi câu lớn (${viScore(q)} điểm/câu):`,
          `- Trả lời đúng 01 ý: được ${viScore2(q * 0.1)} điểm.`,
          `- Trả lời đúng 02 ý: được ${viScore2(q * 0.25)} điểm.`,
          `- Trả lời đúng 03 ý: được ${viScore2(q * 0.5)} điểm.`,
          `- Trả lời đúng cả 04 ý: được ${viScore2(q)} điểm.`,
        ];
      } else if (unitScores.length === 1 && counts.length === 1 && counts[0] > 0) {
        notes = [`Mỗi câu ${viScore(unitScores[0] / 100)} điểm, gồm ${counts[0]} ý; mỗi ý trả lời đúng được ${viScore(unitScores[0] / 100 / counts[0])} điểm.`];
      } else {
        notes = ['Điểm từng câu ghi trong bảng; mỗi ý trả lời đúng được điểm bằng điểm câu chia đều cho số ý.'];
      }
      return {
        title: `${roman}. PHẦN TRẮC NGHIỆM ĐÚNG / SAI (${s} điểm)`,
        instruction: `Thí sinh trả lời từ Câu 1 đến Câu ${n}. Trong mỗi ý ${labels || 'a), b), c), d)'} ở mỗi câu, thí sinh chọn đúng hoặc sai.`,
        keyTitle: `${roman}. ĐÁP ÁN PHẦN TRẮC NGHIỆM ĐÚNG / SAI (${s} điểm)`,
        keyNotes: notes,
      };
    }
    case 'short':
      return {
        title: `${roman}. PHẦN TRẮC NGHIỆM TRẢ LỜI NGẮN (${s} điểm)`,
        instruction: `Thí sinh trả lời từ Câu 1 đến Câu ${n}.`,
        keyTitle: `${roman}. ĐÁP ÁN PHẦN TRẮC NGHIỆM TRẢ LỜI NGẮN (${s} điểm)`,
        keyNotes: [perItem],
      };
    case 'essay':
    default:
      return {
        title: `${roman}. PHẦN TỰ LUẬN (${s} điểm)`,
        instruction: '',
        keyTitle: `${roman}. ĐÁP ÁN VÀ THANG ĐIỂM PHẦN TỰ LUẬN (${s} điểm)`,
        keyNotes: [],
      };
  }
}

function headerOf(config: ExamConfig, examCode: string): TemplateHeader {
  const subject = (config.customSubject || config.subject || '').trim();
  const grade = String(config.grade ?? '').trim();
  const official = config.showOfficialBadge !== false
    ? (config.officialExamType || 'Đề chính thức').trim().toUpperCase()
    : '';
  return {
    department: (config.departmentName || '').trim().toUpperCase(),
    school: (config.schoolName || '').trim().toUpperCase(),
    officialLabel: official,
    examTitle: (config.examTitle || 'ĐỀ KIỂM TRA').trim().toUpperCase(),
    academicYear: (config.academicYear || '').trim(),
    subjectLine: [`Môn ${subject}`.trim(), grade].filter(Boolean).join(' ').trim(),
    durationLine: `Thời gian làm bài: ${config.durationMinutes || 45} phút (Không kể phát đề)`,
    examCode: (examCode || '').trim(),
  };
}

/** Dựng mô hình đề theo form chuẩn từ đề/mã đề (câu hỏi đã trộn của mã đó) và cấu hình. */
export function buildExamTemplateModel(
  config: ExamConfig,
  questions: QuestionItem[],
  options: ExamTemplateOptions = {},
): ExamTemplateModel {
  const mode = options.mode === 'examOnly' ? 'examOnly' : 'full';
  const pageSize: PageSize = config.pageSize === 'Letter' ? 'Letter' : 'A4';
  const order: SectionKind[] = ['mcq', 'tf', 'short', 'essay'];
  const buckets: Record<SectionKind, QuestionItem[]> = { mcq: [], tf: [], short: [], essay: [] };
  for (const q of questions ?? []) if (q) buckets[kindOf(q)].push(q);

  const sections: TemplateSection[] = [];
  for (const kind of order) {
    const list = buckets[kind];
    if (!list.length) continue;
    let prevPassage = '';
    const items: TemplateItem[] = list.map((q, i) => {
      const passageRaw = (q.passage ?? '').trim();
      const passage = passageRaw && passageRaw !== prevPassage && passageRaw !== (q.question ?? '').trim() ? passageRaw : undefined;
      prevPassage = passageRaw;
      const base = {
        number: i + 1,
        question: q,
        passage,
        stem: (q.question ?? '').replace(LEADING_CAU, ''),
        score: Number.isFinite(q.score) && q.score > 0 ? q.score : DEFAULT_SCORE[kind],
      };
      if (kind === 'mcq') {
        return {
          ...base, kind,
          options: (q.options ?? []).slice(0, 4).map((o) => String(o ?? '').replace(OPTION_PREFIX, '')),
          answer: answerOrMissing(q.correctAnswer).toUpperCase(),
        };
      }
      if (kind === 'tf') {
        return {
          ...base, kind,
          items: (q.subItems ?? []).map((s, k) => ({
            label: (s?.label || 'abcd'[k] || '').toString(),
            statement: String(s?.statement ?? '').replace(SUB_PREFIX, ''),
            isCorrect: typeof s?.isCorrect === 'boolean' ? s.isCorrect : undefined,
            explanation: String(s?.explanation ?? '').trim(),
          })),
        };
      }
      if (kind === 'short') {
        return { ...base, kind, answer: answerOrMissing(q.correctAnswer), explanation: String(q.explanation ?? '').trim() };
      }
      const { stem, parts } = essayParts(q);
      return {
        ...base, kind, stem, parts,
        rubric: (q.rubric ?? []).map((r) => ({ detail: cleanRubricDetail(r?.detail), point: Number(r?.point) || 0 })),
      };
    });
    const score = items.reduce((s, it) => s + it.score, 0);
    const roman = ROMAN[sections.length] ?? String(sections.length + 1);
    sections.push({ kind, roman, score, items, ...sectionTexts(kind, roman, score, items) });
  }

  const manual = Number(config.manualPageCount);
  const part1PagesIsManual = config.manualPageCount !== undefined && config.manualPageCount !== '' && Number.isFinite(manual) && manual > 0;
  const model: ExamTemplateModel = {
    mode,
    pageSize,
    header: headerOf(config, options.examCode ?? ''),
    sections,
    part1Pages: 1,
    part1PagesIsManual,
  };
  model.part1Pages = part1PagesIsManual ? Math.round(manual) : estimatePart1Pages(model);
  return model;
}

// ───────────────────────── Bố cục dùng chung cho bộ dựng Word và ước lượng số trang ─────────────────────────
export function contentWidth(pageSize: PageSize): number {
  return TPL.page[pageSize].width - 2 * TPL.marginLeftRight;
}

/** Bề rộng chữ ước lượng (twip) của Times New Roman ở cỡ sizeHalfPt (độ rộng trung bình ~0,45 em, chữ in hoa rộng hơn). */
export function textWidthTw(text: string, sizeHalfPt: number = TPL.size, bold = false): number {
  let em = 0;
  for (const ch of text) {
    if (ch === ' ') em += 0.25;
    else if ('ijlI.,:;!|()[]\'`'.includes(ch)) em += 0.28;
    else if ('mwMW'.includes(ch)) em += 0.8;
    else if (ch >= 'A' && ch <= 'Z') em += 0.68;
    else if (/\p{Lu}/u.test(ch)) em += 0.68;
    else if ('…—'.includes(ch)) em += 1;
    else em += 0.47;
  }
  return em * (sizeHalfPt / 2) * 20 * (bold ? 1.06 : 1);
}

/** Phương án trắc nghiệm: 2 cột (A/B dòng 1, C/D dòng 2) nếu mọi phương án vừa nửa dòng; nếu không thì 1 phương án/dòng. */
export function optionLayout(options: string[], pageSize: PageSize): 'two' | 'one' {
  const colW = (contentWidth(pageSize) - TPL.optionIndent) / 2 - 200;
  return options.length === 4 && options.every((o) => textWidthTw(`A. ${plainText(o)}`) <= colW) ? 'two' : 'one';
}

/** Dòng chữ chiếm khi xuống dòng trong bề rộng widthTw. */
function linesOf(text: string, widthTw: number, sizeHalfPt: number = TPL.size, bold = false): number {
  return text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(textWidthTw(line, sizeHalfPt, bold) / Math.max(1, widthTw))), 0);
}

/**
 * Chiều cao dòng đơn của Times New Roman trong Word = 1,149 em (ascent + descent + line gap).
 * LibreOffice với phông thay thế Liberation Serif dựng dòng thấp hơn (~1,091 em) — truyền lineEm để kiểm với LibreOffice.
 */
export const WORD_TNR_LINE_EM = 1.149;

/** Chiều cao một dòng (twip) với giãn dòng 1,15 (line 276 auto). */
function lineTw(sizeHalfPt: number = TPL.size, lineEm: number = WORD_TNR_LINE_EM): number {
  return (sizeHalfPt / 2) * 20 * lineEm * (TPL.lineAuto / 240);
}

/**
 * Ước lượng số trang PHẦN 1: cộng chiều cao từng đoạn (số dòng × chiều cao dòng) và khoảng cách giữa hai đoạn
 * liền nhau = max(sau đoạn trên, trước đoạn dưới) như Word; xếp trang theo khối (câu dẫn + phương án/ý không
 * bị tách vì keepNext). Học liệu của câu (bảng/đồ thị/hình) cộng theo ước lượng materialHeightTw
 * (bảng theo số hàng, đồ thị/hình theo kích thước ảnh chèn) — gần đúng; cần chính xác thì nhập số trang tay.
 */
export function estimatePart1Pages(model: ExamTemplateModel, lineEm: number = WORD_TNR_LINE_EM, trace?: number[]): number {
  const W = contentWidth(model.pageSize);
  const usable = TPL.page[model.pageSize].height - 2 * TPL.marginTopBottom;
  type Para = { b: number; h: number; a: number };
  const P = (lines: number, b: number, a: number, size: number = TPL.size): Para => ({ b, h: lines * lineTw(size, lineEm), a });
  const blocks: Para[][] = [];
  // Cùng một hình chỉ in đầy đủ ở câu đầu tiên dùng hình; câu sau chỉ một dòng "(Xem Hình … ở Câu k, Phần …)"
  const figures = createFigureRegistry();

  // Bảng tiêu đề (tối thiểu 1301): ô trái 1 đoạn 3 dòng + "(Đề có N trang)"; ô phải 3 dòng + dòng thời gian.
  blocks.push([{ b: 0, h: Math.max(TPL.headerTable.rowHeight, 3 * lineTw(TPL.size, lineEm) + lineTw(19, lineEm) + 2 * TPL.paraAfter), a: 0 }]);
  blocks.push([P(1, 40, 80, 16)]);
  blocks.push([P(linesOf('Họ và tên học sinh: .............................................................. Lớp: ................. Số báo danh: ……….............. Mã đề: 000', W, 20), 120, 160, 20)]);

  model.sections.forEach((sec, si) => {
    const title: Para = {
      b: si === 0 ? 80 : 160,
      h: linesOf(sec.title, W, TPL.size, true) * lineTw(TPL.size, lineEm) + (sec.instruction ? linesOf(sec.instruction, W, 20) * lineTw(20, lineEm) : 0),
      a: 80,
    };
    sec.items.forEach((it, idx) => {
      const block: Para[] = [];
      if (idx === 0) {
        if (si === 0) block.push(P(1, 120, 160, 26)); // "PHẦN 1: ĐỀ KIỂM TRA" (keepNext)
        block.push(title);
      }
      if (it.passage) block.push(P(linesOf(plainText(it.passage), W), 40, 40));
      const stemPrefix = it.kind === 'essay' ? `Câu ${it.number} (${viScore(it.score)} điểm). ` : `Câu ${it.number}. `;
      const stemText = stemPrefix + plainText(it.stem);
      if (it.kind === 'mcq') {
        block.push(P(linesOf(stemText, W), 40, 40));
        if (optionLayout(it.options, model.pageSize) === 'two') {
          block.push(P(1, 20, 20), P(1, 20, TPL.paraAfter));
        } else {
          it.options.forEach((o, k) => block.push(P(linesOf(`A. ${plainText(o)}`, W - TPL.optionIndent), 20, k === it.options.length - 1 ? TPL.paraAfter : 20)));
        }
      } else if (it.kind === 'tf') {
        block.push(P(linesOf(stemText, W), 80, 40));
        it.items.forEach((s) => block.push(P(linesOf(`${s.label}) ${plainText(s.statement)}`, W - TPL.optionIndent), 20, 20)));
      } else if (it.kind === 'short') {
        block.push(P(linesOf(stemText, W), 40, 40));
      } else {
        const lines = linesOf(stemText, W) + it.parts.reduce((sum, p) =>
          sum + linesOf(`${p.label}) (${viScore(p.point ?? 0)} điểm) ${plainText(p.text)}`, W), 0);
        block.push(P(lines, 80, TPL.paraAfter));
      }
      const mat = it.question.material;
      const printedAt = mat ? figures.claim(mat, `Câu ${it.number}, Phần ${sec.roman}`) : undefined;
      const mh = printedAt ? lineTw(TPL.size, lineEm) : materialHeightTw(mat, lineTw(TPL.size, lineEm));
      if (mh) block.push({ b: printedAt ? 40 : 60, h: mh, a: 40 });
      blocks.push(block);
    });
  });
  // Dòng trống + HẾT + (Cán bộ coi thi…)
  blocks.push([P(1, 80, TPL.paraAfter), P(1, 0, TPL.paraAfter, 19), P(1, 0, TPL.paraAfter, 19)]);

  let pages = 1;
  let used = 0;
  let prevAfter = 0;
  for (const block of blocks) {
    let h = 0;
    let after = prevAfter;
    block.forEach((p) => { h += Math.max(after, p.b) + p.h; after = p.a; });
    trace?.push(h);
    if (used + h > usable && used > 0) {
      // Khối không vừa phần còn lại → sang trang mới (khối cao hơn một trang thì tràn tiếp).
      pages += 1 + Math.floor(h / usable);
      used = h % usable;
    } else {
      used += h;
    }
    prevAfter = after;
  }
  return pages;
}
