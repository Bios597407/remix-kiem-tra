import {
  QuestionItem,
  SubStatement,
  RubricStep,
  QuestionSource,
  QuestionContext,
  QuestionMaterial,
} from '../types/exam';

/**
 * Ensures a value is a string. If it's an object/array, stringifies it.
 */
export function safeString(val: any): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) return val.map(v => `- ${safeString(v)}`).join('\n');
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

const TRUE_WORDS = new Set(['true', 'đúng', 'đ', 'd', 't', '1', 'dung']);
const FALSE_WORDS = new Set(['false', 'sai', 's', 'f', '0']);

/**
 * Đọc giá trị Đúng/Sai một cách tường minh. Giá trị không nhận ra trả về undefined
 * (không đoán), để bước kiểm tra đáp án chặn lại thay vì tự gán Đúng/Sai.
 */
export function parseTrueFalse(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : undefined;
  if (typeof value !== 'string') return undefined;
  const key = value.normalize('NFC').trim().toLowerCase().replace(/[.!]+$/u, '');
  if (TRUE_WORDS.has(key)) return true;
  if (FALSE_WORDS.has(key)) return false;
  return undefined;
}


const CONTEXTS: QuestionContext[] = ['san_xuat', 'thi_nghiem', 'hien_tuong', 'thuc_te', 'ngu_lieu', 'ly_thuyet'];
const CONTEXT_ALIASES: Record<string, QuestionContext> = {
  sanxuat: 'san_xuat', 'sản xuất': 'san_xuat', production: 'san_xuat', ki_thuat: 'san_xuat', ky_thuat: 'san_xuat',
  thinghiem: 'thi_nghiem', 'thí nghiệm': 'thi_nghiem', 'thực hành': 'thi_nghiem', experiment: 'thi_nghiem',
  hientuong: 'hien_tuong', 'hiện tượng': 'hien_tuong', phenomenon: 'hien_tuong',
  thucte: 'thuc_te', 'thực tế': 'thuc_te', real: 'thuc_te', realworld: 'thuc_te',
  ngulieu: 'ngu_lieu', 'ngữ liệu': 'ngu_lieu', 'tư liệu': 'ngu_lieu',
  lythuyet: 'ly_thuyet', 'lý thuyết': 'ly_thuyet', 'lí thuyết': 'ly_thuyet', theory: 'ly_thuyet',
};

function parseBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') return ['true', 'có', 'co', 'yes', '1', 'x'].includes(value.trim().toLowerCase());
  return false;
}

export function normalizeContext(value: unknown): QuestionContext | undefined {
  const key = String(value ?? '').normalize('NFC').trim().toLowerCase();
  if (!key) return undefined;
  if ((CONTEXTS as string[]).includes(key)) return key as QuestionContext;
  return CONTEXT_ALIASES[key] ?? CONTEXT_ALIASES[key.replace(/[\s_-]+/g, '')];
}

export function normalizeSource(raw: any): QuestionSource | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const pick = (...keys: string[]) => {
    for (const k of keys) if (raw[k] !== undefined && raw[k] !== null && String(raw[k]).trim()) return safeString(raw[k]).trim();
    return '';
  };
  const source: QuestionSource = {
    taiLieu: pick('taiLieu', 'tai_lieu', 'file', 'document', 'tep') || undefined,
    bai: pick('bai', 'lesson', 'bài'),
    muc: pick('muc', 'section', 'mục') || undefined,
    thamChieu: pick('thamChieu', 'tham_chieu', 'reference', 'hinh', 'activity') || undefined,
    trich: pick('trich', 'quote', 'excerpt', 'trích', 'doanTrich', 'doan_trich'),
  };
  return source.bai || source.trich ? source : undefined;
}

function toNumber(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

export function normalizeMaterial(raw: any): QuestionMaterial | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = String(raw.type ?? raw.loai ?? '').toLowerCase().trim();
  const type: QuestionMaterial['type'] | undefined =
    ['bang', 'table', 'bảng'].includes(t) ? 'bang'
      : ['do_thi', 'dothi', 'chart', 'graph', 'đồ thị', 'bieu_do', 'biểu đồ'].includes(t) ? 'do_thi'
        : ['hinh', 'image', 'figure', 'hình', 'anh', 'ảnh'].includes(t) ? 'hinh'
          : ['so_do', 'sodo', 'diagram', 'sơ đồ'].includes(t) ? 'so_do' : undefined;
  if (!type) return undefined;
  const material: QuestionMaterial = {
    type,
    title: safeString(raw.title ?? raw.tieuDe ?? '').trim(),
    sourceNote: safeString(raw.sourceNote ?? raw.source_note ?? raw.nguon ?? raw.canCu ?? '').trim() || undefined,
  };
  if (type === 'bang' && raw.table && typeof raw.table === 'object') {
    const headers = Array.isArray(raw.table.headers) ? raw.table.headers.map((h: unknown) => safeString(h)) : [];
    const rows = Array.isArray(raw.table.rows)
      ? raw.table.rows.filter(Array.isArray).map((r: unknown[]) => r.map((c) => safeString(c)))
      : [];
    material.table = { headers, rows };
  }
  if (type === 'do_thi' && raw.chart && typeof raw.chart === 'object') {
    const series = Array.isArray(raw.chart.series) ? raw.chart.series : [];
    material.chart = {
      xLabel: safeString(raw.chart.xLabel ?? raw.chart.x_label ?? '').trim(),
      yLabel: safeString(raw.chart.yLabel ?? raw.chart.y_label ?? '').trim(),
      series: series.map((s: any, i: number) => ({
        name: safeString(s?.name ?? `Dãy ${i + 1}`),
        points: (Array.isArray(s?.points) ? s.points : [])
          .map((p: any) => (Array.isArray(p) ? [toNumber(p[0]), toNumber(p[1])] : [toNumber(p?.x), toNumber(p?.y)]))
          .filter((p: number[]) => p.every(Number.isFinite)) as Array<[number, number]>,
      })),
    };
  }
  if (type === 'hinh' || type === 'so_do') {
    material.figureRef = safeString(raw.figureRef ?? raw.figure_ref ?? raw.hinh ?? '').trim() || undefined;
    // Không nhận ảnh do AI gửi kèm: hình SGK phải do giáo viên gắn ảnh thật (hộp thoại Sửa)
  }
  return material;
}

/** Chuẩn hóa các trường sáu nguyên tắc từ phản hồi AI. */
export function normalizePrincipleFields(q: any): Partial<QuestionItem> {
  return {
    source: normalizeSource(q.source ?? q.nguonSGK ?? q.nguon_sgk),
    isExtension: parseBool(q.isExtension ?? q.is_extension ?? q.moRong ?? q.mo_rong),
    context: normalizeContext(q.context ?? q.boiCanh ?? q.boi_canh),
    material: normalizeMaterial(q.material ?? q.hocLieu ?? q.hoc_lieu),
    highDifferentiation: parseBool(q.highDifferentiation ?? q.high_differentiation ?? q.vanDungCao ?? q.van_dung_cao),
    thinkingNote: safeString(q.thinkingNote ?? q.thinking_note ?? '').trim() || undefined,
  };
}

/** "b", " C. ", "D)" → "B"/"C"/"D"; mọi giá trị khác giữ nguyên (không tự điền). */
function normalizeAnswerLetter(answer: string): string {
  const match = answer.match(/^\s*([A-Da-d])\s*[.:)]?\s*$/);
  return match ? match[1].toUpperCase() : answer;
}

/**
 * Normalizes a list of questions from raw AI output to strict QuestionItem format.
 * Prevents "Objects are not valid as a React child" and "cannot read map of undefined".
 */
export function normalizeExamQuestions(rawQuestions: any[]): QuestionItem[] {
  if (!Array.isArray(rawQuestions)) return [];

  return rawQuestions.map((q, index) => {
    // 0. Handle Vietnamese Field Aliases (Common when AI is prompted in Vietnamese)
    const questionText = safeString(q.question || q.content || q.cauHoi || q.cau_hoi || q.text || q.prompt || '');
    const optionsRaw = q.options || q.choices || q.luaChon || q.lua_chon || q.answers || q.optionsList || [];
    // Giữ cả đáp án số 0 (không dùng ||, vì 0 là đáp án hợp lệ của câu trả lời ngắn)
    const answerRaw = [q.correctAnswer, q.answer, q.dapAn, q.dap_an, q.key]
      .find((v) => v !== undefined && v !== null && v !== '') ?? '';
    const explanationText = safeString(q.explanation || q.giaithich || q.giai_thich || q.huongdan || q.guide || '');
    const levelVal = safeString(q.level || q.mucDo || q.muc_do || q.complexity || 'Nhận biết');
    const topicVal = safeString(q.topic || q.chuDe || q.chu_de || q.knowledge || '');
    const partVal = q.part || q.phan || 'part1';
    const typeVal = q.type || q.loai || 'mcq_single';

    const id = q.id || `q_norm_${Date.now()}_${index}`;
    
    // Normalize Options (ensure array of strings)
    let normalizedOptions: string[] = [];
    if (Array.isArray(optionsRaw)) {
      normalizedOptions = optionsRaw.map(safeString);
    } else if (typeof optionsRaw === 'object' && optionsRaw !== null) {
      // Handle {A: "...", B: "..."}
      normalizedOptions = Object.entries(optionsRaw)
        .sort(([keyA], [keyB]) => keyA.localeCompare(keyB))
        .map(([key, val]) => `${key}. ${safeString(val)}`);
    }

    // Normalize SubItems (for True/False groups)
    const rawSubItems = q.subItems || q.cacY || q.cac_y || q.statements || [];
    let normalizedSubItems: SubStatement[] = [];
    if (Array.isArray(rawSubItems)) {
      normalizedSubItems = rawSubItems.map((s: any, sIdx: number) => ({
        id: s.id || `sub_${sIdx}`,
        label: (s.label || s.kyHieu || ['a', 'b', 'c', 'd'][sIdx] || 'a') as any,
        statement: safeString(s.statement || s.noiDung || s.text || ''),
        isCorrect: parseTrueFalse(s.isCorrect) ?? parseTrueFalse(s.answer ?? s.dapAn ?? s.dap_an),
        explanation: safeString(s.explanation || s.giaiThich || '')
      }));
    }

    // Normalize Rubric (for Essays)
    const rawRubric = q.rubric || q.huongDanCham || q.bieuDiem || [];
    let normalizedRubric: RubricStep[] = [];
    if (Array.isArray(rawRubric)) {
      normalizedRubric = rawRubric.map((r: any, rIdx: number) => ({
        step: safeString(r.step || r.buoc || `Bước ${rIdx + 1}`),
        point: Number(r.point || r.diem) || 0,
        detail: safeString(r.detail || r.noiDung || r.text || '')
      }));
    }

    return {
      ...q,
      id,
      part: (['part1', 'part2', 'part3', 'part4'].includes(partVal) ? partVal : 'part1') as any,
      type: typeVal,
      level: levelVal,
      topic: topicVal,
      question: questionText,
      options: normalizedOptions,
      subItems: normalizedSubItems.length > 0 ? normalizedSubItems : undefined,
      correctAnswer: partVal === 'part1' || typeVal === 'mcq_single'
        ? normalizeAnswerLetter(safeString(answerRaw)) : safeString(answerRaw),
      explanation: explanationText,
      rubric: normalizedRubric.length > 0 ? normalizedRubric : undefined,
      score: Number(q.score || q.diem) || 0.25,
      distractorAnalysis: typeof q.distractorAnalysis === 'object' ? q.distractorAnalysis : undefined,
      // Trường sáu nguyên tắc; không nhận kết quả phản biện/xác nhận từ AI
      ...normalizePrincipleFields(q),
      levelReview: undefined,
      levelConfirmed: undefined,
      answerCheck: undefined,
      answerConfirmed: undefined,
    };
  });
}
