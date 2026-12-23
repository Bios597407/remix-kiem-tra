/**
 * Mô hình trình bày "MA TRẬN ĐỀ KIỂM TRA ĐỊNH KÌ" theo form chuẩn (khung Phụ lục CV 7991).
 * Dùng chung cho bảng trên màn hình (OfficialMatrixTable) và tệp Word (matrixSpecDocx),
 * để hai nơi luôn có cùng cấu trúc và cùng nội dung từng ô.
 */
import type { CauItem, ChuDeItem, CognitiveLevel, LuatConfig, QuestionType } from '../types/exam';
import type { UnifiedTableData } from './cv7991Engine';

export const MATRIX_TYPES: QuestionType[] = ['NLC', 'DS', 'TLN', 'TL'];
export const MATRIX_LEVELS: CognitiveLevel[] = ['Biet', 'Hieu', 'VanDung'];
export const MATRIX_LEVEL_LABELS = ['Biết', 'Hiểu', 'Vận dụng'];

/** Điểm: dấu phẩy, tối thiểu 1 và tối đa 2 chữ số thập phân ("2,0", "0,75", "1,25"). */
export function formatMatrixScore(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  let text = (Math.round(safe * 100) / 100).toFixed(2);
  if (text.endsWith('0')) text = text.slice(0, -1);
  return text.replace('.', ',');
}

/** Phần trăm: tối đa 2 chữ số thập phân, không ép ",0" ("27,5", "40"). */
export function formatMatrixPercent(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return String(Number(safe.toFixed(2))).replace('.', ',');
}

const sortedUnique = (values: number[]) => Array.from(new Set(values)).sort((a, b) => a - b);

/**
 * Ký hiệu câu (dòng chữ nhỏ dưới số lượng) theo mẫu, C = Câu, số thứ tự tính riêng trong từng phần:
 *  - Nhiều lựa chọn / Trả lời ngắn: "C1,2", "C10,11".
 *  - Đúng – Sai: mỗi câu lớn một dòng "C2: a,b".
 *  - Tự luận: các câu nguyên vẹn gom một dòng "C1" / "C1,3"; câu có ý mỗi câu một dòng "C2a" / "C2a,b".
 */
export function buildMatrixRefLines(type: QuestionType, items: CauItem[]): string[] {
  if (!items.length) return [];
  const number = (item: CauItem) => item.cauSo || 1;
  if (type === 'NLC' || type === 'TLN') {
    return [`C${sortedUnique(items.map(number)).join(',')}`];
  }
  const groups = new Map<number, string[]>();
  items.forEach((item) => {
    const key = number(item);
    if (!groups.has(key)) groups.set(key, []);
    if (item.y) groups.get(key)!.push(item.y);
  });
  const keys = Array.from(groups.keys()).sort((a, b) => a - b);
  if (type === 'DS') {
    return keys.map((key) => {
      const subs = Array.from(new Set(groups.get(key)!)).sort();
      return subs.length ? `C${key}: ${subs.join(',')}` : `C${key}`;
    });
  }
  const whole = keys.filter((key) => groups.get(key)!.length === 0);
  const lines = whole.length ? [`C${whole.join(',')}`] : [];
  keys.filter((key) => groups.get(key)!.length > 0).forEach((key) => {
    lines.push(`C${key}${Array.from(new Set(groups.get(key)!)).sort().join(',')}`);
  });
  return lines;
}

export interface MatrixTemplateCell {
  count: number;
  /** Số lượng (dòng trên); rỗng khi bằng 0. */
  countText: string;
  /** Ký hiệu câu (các dòng chữ nhỏ nghiêng). */
  refLines: string[];
}

export interface MatrixTemplateRow {
  noiDungTen: string;
  cells: Record<QuestionType, Record<CognitiveLevel, MatrixTemplateCell>>;
  /** Cột Tổng ở dòng nội dung = số điểm theo mức (rỗng khi 0). */
  levelScores: string[];
  percent: string;
}

export interface MatrixTemplateTopic {
  tt: number;
  chuDeId: string;
  chuDeTen: string;
  rows: MatrixTemplateRow[];
}

export interface MatrixTemplateTypeTotal {
  used: boolean;
  /** Ô điểm (gộp 3 cột) ở dòng "Tổng số điểm". */
  scoreText: string;
  /** Chỉ số chú thích đi kèm điểm (⁵ với Nhiều lựa chọn, ³ với Đúng – Sai). */
  scoreNote?: string;
  /** Ô tỉ lệ (gộp 3 cột) ở dòng "Tỉ lệ %". */
  percentText: string;
  /** Số câu/ý theo từng mức ở dòng "Tổng số câu" (rỗng khi 0). */
  levelCounts: string[];
}

export interface MatrixTemplateFootnote {
  mark: string;
  text: string;
}

export interface MatrixTemplateModel {
  title: string;
  infoLine: string;
  frameLine: string;
  topics: MatrixTemplateTopic[];
  typeTotals: Record<QuestionType, MatrixTemplateTypeTotal>;
  levelCountTotals: string[];
  levelScoreTotals: string[];
  levelPercentTotals: string[];
  footnotes: MatrixTemplateFootnote[];
  writingNote: string;
}

export interface MatrixTemplateHeaderInfo {
  subject?: string;
  grade?: string;
  textbook?: string;
  durationMinutes?: number;
  topicTitle?: string;
  totalScore?: number;
}

const emptyText = (value: number, text: string) => (value ? text : '');

/** Chú thích ² của dạng Đúng – Sai; với câu 4 ý ghi luật trải mức a Biết – b Hiểu – c, d Vận dụng. */
export function dsFootnoteText(luat: Pick<LuatConfig, 'dsSubItems'>): string {
  const n = luat.dsSubItems || 4;
  const base = `Mỗi câu hỏi gồm ${n} ý nhỏ, mỗi ý học sinh phải chọn đúng hoặc sai.`;
  return n === 4 ? `${base} Mỗi câu: ý a mức Biết, ý b mức Hiểu, ý c và ý d mức Vận dụng.` : base;
}

function buildScopeText(info: MatrixTemplateHeaderInfo, chuDeList: ChuDeItem[]) {
  const lessons = (info.topicTitle || '').split('\n').map((line) => line.trim()).filter(Boolean);
  if (lessons.length) return lessons.join('; ');
  return chuDeList.map((topic) => topic.ten.trim()).filter(Boolean).join('; ');
}

export function buildMatrixTemplateModel(
  data: UnifiedTableData,
  cauList: CauItem[],
  luat: LuatConfig,
  chuDeList: ChuDeItem[] = [],
  info: MatrixTemplateHeaderInfo = {},
): MatrixTemplateModel {
  const topics: MatrixTemplateTopic[] = [];
  data.rows.forEach((row) => {
    let topic = topics[topics.length - 1];
    if (!topic || topic.chuDeId !== row.chuDeId) {
      topic = { tt: topics.length + 1, chuDeId: row.chuDeId, chuDeTen: row.chuDeTen, rows: [] };
      topics.push(topic);
    }
    const cells = {} as MatrixTemplateRow['cells'];
    MATRIX_TYPES.forEach((type) => {
      cells[type] = {} as Record<CognitiveLevel, MatrixTemplateCell>;
      MATRIX_LEVELS.forEach((level) => {
        const cell = row.matrixCells[type][level];
        cells[type][level] = { count: cell.count, countText: emptyText(cell.count, String(cell.count)), refLines: cell.refLines || [] };
      });
    });
    const levelScores = MATRIX_LEVELS.map((level) => {
      const sum = MATRIX_TYPES.reduce((total, type) => total + row.matrixCells[type][level].score, 0);
      return emptyText(Math.round(sum * 100), formatMatrixScore(sum));
    });
    topic.rows.push({
      noiDungTen: row.noiDungTen,
      cells,
      levelScores,
      percent: formatMatrixPercent(row.rowTotalScore * 10),
    });
  });

  const typeTotals = {} as Record<QuestionType, MatrixTemplateTypeTotal>;
  MATRIX_TYPES.forEach((type) => {
    const total = data.typeGrandTotals[type];
    const used = total.count > 0;
    typeTotals[type] = {
      used,
      scoreText: used ? formatMatrixScore(total.score) : 'Không dùng',
      scoreNote: used ? (type === 'NLC' ? '5' : type === 'DS' ? '3' : undefined) : undefined,
      percentText: used ? formatMatrixPercent(total.score * 10) : '–',
      levelCounts: MATRIX_LEVELS.map((level) => emptyText(data.typeLevelTotals[type][level].count, String(data.typeLevelTotals[type][level].count))),
    };
  });

  const maxNumber = (type: QuestionType) => {
    const numbers = cauList.filter((item) => item.dang === type).map((item) => item.cauSo || 1);
    return numbers.length ? Math.max(...numbers) : 0;
  };

  const dsScore = data.typeGrandTotals.DS.score;
  const nlcScore = data.typeGrandTotals.NLC.score;
  let transferNote = '';
  const moved = Math.round((dsScore - 2) * 100) / 100;
  const isQuarterStep = Math.abs(moved * 4 - Math.round(moved * 4)) < 1e-9;
  if (!typeTotals.TLN.used && moved > 0 && isQuarterStep) {
    transferNote = ` Đề này không dùng Trả lời ngắn nên ${formatMatrixScore(moved)} điểm chuyển sang Đúng – Sai (2,0 + ${formatMatrixScore(moved)} = ${formatMatrixScore(dsScore)}).`;
  }
  const footnotes: MatrixTemplateFootnote[] = [
    { mark: '2', text: dsFootnoteText(luat) },
    { mark: '3', text: `Đối với môn học không sử dụng dạng này thì chuyển toàn bộ số điểm cho dạng “Đúng – Sai”.${transferNote}` },
    { mark: '4', text: 'Có ở trong một số ô của ma trận, thể hiện số câu hỏi hoặc câu hỏi số bao nhiêu: dòng trên là số lượng, dòng dưới (chữ nhỏ) là số thứ tự câu hỏi trong đề.' },
  ];
  if (typeTotals.NLC.used) {
    footnotes.push({ mark: '5', text: `Lựa chọn sao cho được khoảng ${formatMatrixScore(nlcScore)} điểm, tương ứng với tỉ lệ khoảng ${formatMatrixPercent(nlcScore * 10)}%.` });
  }

  const roman = ['I', 'II', 'III', 'IV'];
  const parts: string[] = [];
  const addPart = (label: string, last: number, example = '') => {
    if (!last) return;
    parts.push(`Phần ${roman[parts.length]} (${label}) ${last > 1 ? `Câu 1 đến ${last}` : 'Câu 1'}${example}`);
  };
  addPart('nhiều lựa chọn', maxNumber('NLC'));
  const dsLast = maxNumber('DS');
  const dsExample = Math.min(2, dsLast);
  addPart('Đúng – Sai', dsLast, (luat.dsSubItems || 4) === 4
    ? `, ghi “C${dsExample}: c,d” nghĩa là Câu ${dsExample}, các ý c, d; mỗi câu: ý a ở cột Biết, ý b ở cột Hiểu, ý c, d ở cột Vận dụng`
    : `, ghi “C${dsExample}: a,b” nghĩa là Câu ${dsExample}, các ý a, b`);
  addPart('trả lời ngắn', maxNumber('TLN'));
  const essayPart = cauList
    .filter((item) => item.dang === 'TL' && item.y)
    .sort((a, b) => (a.cauSo || 1) - (b.cauSo || 1) || String(a.y).localeCompare(String(b.y)))[0];
  addPart('tự luận', maxNumber('TL'), essayPart ? `, “C${essayPart.cauSo || 1}${essayPart.y}” là ý ${essayPart.y} của Câu ${essayPart.cauSo || 1}` : '');
  // Tự luận tính ý khi có câu tự luận chia ý hoặc cấu hình chấm theo ý; tính câu khi chỉ có câu nguyên.
  const essayByItem = cauList.some((item) => item.dang === 'TL' && item.y) || luat.tlUnit === 'y';
  const joinVi = (list: string[]) => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} và ${list[list.length - 1]}`);
  const countedByQuestion = [
    typeTotals.NLC.used ? 'Nhiều lựa chọn' : '',
    typeTotals.TLN.used ? 'Trả lời ngắn' : '',
    typeTotals.TL.used && !essayByItem ? 'Tự luận' : '',
  ].filter(Boolean);
  const countedByItem = [
    typeTotals.DS.used ? 'Đúng – Sai' : '',
    typeTotals.TL.used && essayByItem ? 'Tự luận' : '',
  ].filter(Boolean);
  const countRules = [
    countedByQuestion.length ? `${joinVi(countedByQuestion)} tính câu` : '',
    countedByItem.length ? `${joinVi(countedByItem)} tính ý` : '',
  ].filter(Boolean);
  const writingNote = `Cách ghi: C = Câu; số thứ tự câu tính riêng trong từng phần của đề${parts.length ? `: ${parts.join('; ')}` : ''}. `
    + `${typeTotals.DS.used ? 'Ô Đúng – Sai ghi số ý; ' : ''}ô trống là 0. `.replace(/^ô/, 'Ô')
    + 'Cột Tổng ở các dòng nội dung ghi số điểm; ở dòng Tổng số câu ghi số câu/ý'
    + `${countRules.length ? ` (${countRules.join(', ')})` : ''}.`;

  const subjectText = [info.subject, info.grade].filter(Boolean).join(' ');
  const infoParts = [
    `Môn: ${subjectText}${info.textbook ? ` – ${info.textbook}` : ''}`,
    `Phạm vi: ${buildScopeText(info, chuDeList) || '…'}`,
    `Thời gian: ${info.durationMinutes || 45} phút`,
    `Tổng điểm: ${formatMatrixPercent(info.totalScore || 10)}`,
  ];

  return {
    title: 'MA TRẬN ĐỀ KIỂM TRA ĐỊNH KÌ',
    infoLine: infoParts.join('  |  '),
    frameLine: 'Khung: theo Phụ lục kèm Công văn số 7991/BGDĐT-GDTrH ngày 17/12/2024',
    topics,
    typeTotals,
    levelCountTotals: MATRIX_LEVELS.map((level) => emptyText(data.levelGrandTotals[level].count, String(data.levelGrandTotals[level].count))),
    levelScoreTotals: MATRIX_LEVELS.map((level) => formatMatrixScore(data.levelGrandTotals[level].score)),
    levelPercentTotals: MATRIX_LEVELS.map((level) => formatMatrixPercent(data.levelGrandTotals[level].score * 10)),
    footnotes,
    writingNote,
  };
}
