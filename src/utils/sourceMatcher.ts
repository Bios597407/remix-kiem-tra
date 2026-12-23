/**
 * Đối chiếu đoạn trích của câu hỏi với văn bản tài liệu SGK giáo viên đã tải (nguyên tắc 1).
 * - Chỉ dùng chữ trích được thật từ tệp (DOCX/TXT/PDF có lớp chữ); ảnh scan/PDF không có chữ không tính.
 * - Chỉ bỏ qua khác biệt do trình bày: hoa/thường, dấu câu, khoảng trắng, xuống dòng, gạch nối ngắt dòng,
 *   kiểu viết số 1,5/1.5, kí hiệu độ (°). GIỮ NGUYÊN dấu thanh tiếng Việt.
 * - Mọi từ có chữ số và mọi từ phủ định/đảo nghĩa phải khớp tuyệt đối. Chỉ cho lệch tối đa 1 TỪ CHỨC NĂNG
 *   (và, của, là, thì, các, những, được, bị…) — thêm, bớt hoặc thay một từ chức năng bằng từ chức năng khác.
 */

export interface SourceDoc {
  name: string;
  content: string;
}

/** Số từ tối thiểu của đoạn trích nguyên văn. */
export const MIN_QUOTE_WORDS = 8;
/** Số từ chức năng tối đa được lệch khi dò đoạn trích (mọi từ khác phải khớp tuyệt đối). */
export const QUOTE_MAX_FUNCTION_EDITS = 1;
/** Từ chức năng: chỉ những từ này được thêm/bớt/thay (1 lần) khi dò đoạn trích. */
export const FUNCTION_WORDS = new Set(['và', 'của', 'là', 'thì', 'các', 'những', 'được', 'bị', 'mà', 'với', 'này', 'đó', 'ấy', 'một', 'đã', 'đang', 'sẽ', 'cũng', 'rất', 'thế']);
/** Từ phủ định/đảo nghĩa — không bao giờ được lệch (không thuộc FUNCTION_WORDS). */
export const NEGATION_WORDS = new Set(['không', 'chưa', 'chẳng', 'chả', 'đừng', 'sai', 'trừ', 'ngoại', 'phải', 'chớ', 'kém', 'giảm', 'tăng']);
/** Số chữ cái tối thiểu để coi một tệp là "có chữ đọc được". */
export const MIN_READABLE_LETTERS = 200;

/** Văn bản giữ chỗ do fileParser tạo khi không trích được chữ (ảnh, PDF scan, lỗi đọc). */
const PLACEHOLDER = /^\s*\[(?:Tài liệu đính kèm|Lỗi đọc file|Tài liệu Word|Đã nhận file|Tài liệu đính kèm Word)[^\]]*\]\s*$/u;

export function readableText(content: string | undefined): string {
  const text = String(content ?? '');
  if (!text.trim() || PLACEHOLDER.test(text)) return '';
  return text;
}

export function letterCount(text: string): number {
  return (text.match(/\p{L}/gu) ?? []).length;
}

/** Tài liệu có chữ đọc được (đủ để đối chiếu trích dẫn). */
export function readableDocs(docs: Array<{ name: string; content?: string }> = []): SourceDoc[] {
  return docs
    .map((d) => ({ name: d.name, content: readableText(d.content) }))
    .filter((d) => letterCount(d.content) >= MIN_READABLE_LETTERS);
}

/**
 * Cổng tạo đề: bắt buộc có tài liệu SGK có chữ. Trả về thông báo lỗi (tiếng Việt) hoặc undefined.
 */
export function sourceGateError(docs: Array<{ name: string; content?: string }> = []): string | undefined {
  if (!docs.length) {
    return 'Chưa tải tài liệu SGK của bài học. Bắt buộc tải tài liệu SGK (Word, TXT hoặc PDF có chữ) trước khi tạo đề để mọi câu hỏi có nguồn trích dẫn kiểm được.';
  }
  if (!readableDocs(docs).length) {
    const names = docs.map((d) => d.name).join(', ');
    return `Tài liệu đã tải (${names}) không có chữ đọc được (ảnh chụp/PDF scan). Cần tài liệu SGK có chữ (Word, TXT hoặc PDF có lớp chữ) để app dò được đoạn trích của từng câu.`;
  }
  return undefined;
}

export function normalizeForMatch(text: string): string {
  return String(text ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/-\s*\n\s*/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function tokenize(text: string): string[] {
  const norm = normalizeForMatch(text);
  return norm ? norm.split(' ') : [];
}

/**
 * Vị trí dấu thanh kiểu mới (òa, úy…) quy về kiểu cũ (oà, uý…) để "hóa"/"hoá", "tỏa"/"toả", "thủy"/"thuỷ" là một.
 * Dấu thanh vẫn được GIỮ (bỏ dấu là khác chữ).
 */
const TONE_PAIRS: Array<[string, string]> = [
  ['òa', 'oà'], ['óa', 'oá'], ['ỏa', 'oả'], ['õa', 'oã'], ['ọa', 'oạ'],
  ['òe', 'oè'], ['óe', 'oé'], ['ỏe', 'oẻ'], ['õe', 'oẽ'], ['ọe', 'oẹ'],
  ['ùy', 'uỳ'], ['úy', 'uý'], ['ủy', 'uỷ'], ['ũy', 'uỹ'], ['ụy', 'uỵ'],
];
const TONE_RE = new RegExp(TONE_PAIRS.map(([a]) => a).join('|'), 'g');
const TONE_MAP = new Map(TONE_PAIRS);

/** Gạch nối ngắt dòng ("nhiệt-\nđộ"): không biết là nối hay tách → dò cả hai cách. */
const HYPHEN_BREAK = /-[ \t]*\r?\n\s*/g;

export function hyphenVariants(text: string): string[] {
  const t = String(text ?? '');
  HYPHEN_BREAK.lastIndex = 0;
  if (!HYPHEN_BREAK.test(t)) return [t];
  return [t.replace(HYPHEN_BREAK, ' '), t.replace(HYPHEN_BREAK, '')];
}

/**
 * Chuẩn hóa chặt cho dò trích dẫn: chỉ bỏ khác biệt trình bày, giữ dấu thanh.
 * NFKC (H₂O→H2O, cm³→cm3, ℃→°C), hoa/thường, vị trí dấu thanh cũ/mới; gạch nối ngắt dòng tách thành 2 từ
 * (cách nối liền được dò thêm qua hyphenVariants).
 */
export function normalizeStrict(text: string): string {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFC')
    .replace(TONE_RE, (m) => TONE_MAP.get(m) ?? m)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function strictTokens(text: string): string[] {
  const norm = normalizeStrict(text);
  return norm ? norm.split(' ') : [];
}

export function quoteWordCount(quote: string | undefined): number {
  return strictTokens(quote ?? '').length;
}

const isEditable = (t: string) => FUNCTION_WORDS.has(t) && !NEGATION_WORDS.has(t) && !/\p{N}/u.test(t);

interface PreparedCorpus {
  joined: string;
  ids: Int32Array;
  vocab: Map<string, number>;
}

const corpusCache = new Map<string, PreparedCorpus>();
// Kết quả dò theo từng tài liệu (khóa là chính đối tượng tài liệu đã chuẩn hóa, không thể nhầm giữa hai tệp)
const resultCache = new WeakMap<PreparedCorpus, Map<string, boolean>>();

function prepare(content: string): PreparedCorpus {
  const cached = corpusCache.get(content);
  if (cached) return cached;
  const tokens = strictTokens(content);
  const vocab = new Map<string, number>();
  const ids = new Int32Array(tokens.length);
  tokens.forEach((t, i) => {
    let id = vocab.get(t);
    if (id === undefined) {
      id = vocab.size;
      vocab.set(t, id);
    }
    ids[i] = id;
  });
  const prepared = { joined: ` ${tokens.join(' ')} `, ids, vocab };
  if (corpusCache.size > 8) corpusCache.clear();
  corpusCache.set(content, prepared);
  return prepared;
}

const INF = 1 << 20;

/**
 * Khoảng cách sửa nhỏ nhất (theo từ) giữa đoạn trích và một đoạn bất kì của văn bản (Sellers),
 * trong đó CHỈ thao tác trên từ chức năng có giá 1; mọi thao tác khác (đổi số, thêm "không"…) vô cùng.
 */
function bestWindowDistance(quote: number[], quoteEditable: boolean[], corpus: Int32Array, corpusEditable: Uint8Array): number {
  const m = quote.length;
  let prev = new Int32Array(m + 1);
  let cur = new Int32Array(m + 1);
  prev[0] = 0;
  for (let i = 1; i <= m; i++) prev[i] = Math.min(INF, prev[i - 1] + (quoteEditable[i - 1] ? 1 : INF));
  let best = prev[m];
  for (let j = 1; j <= corpus.length; j++) {
    cur[0] = 0;
    const c = corpus[j - 1];
    const cEd = corpusEditable[j - 1] === 1;
    for (let i = 1; i <= m; i++) {
      const q = quote[i - 1];
      const sub = prev[i - 1] + (q === c ? 0 : (quoteEditable[i - 1] && cEd ? 1 : INF));
      const del = cur[i - 1] + (quoteEditable[i - 1] ? 1 : INF); // đoạn trích có thêm 1 từ chức năng
      const ins = prev[i] + (cEd ? 1 : INF); // tài liệu có thêm 1 từ chức năng
      cur[i] = Math.min(INF, sub, del, ins);
    }
    if (cur[m] < best) {
      best = cur[m];
      if (best === 0) return 0;
    }
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }
  return best;
}

const editableCache = new WeakMap<PreparedCorpus, Uint8Array>();

/** Đoạn trích có nằm nguyên văn (chỉ khác trình bày, lệch ≤ 1 từ chức năng) trong văn bản không. */
function quoteFoundInOne(quote: string, content: string): boolean {
  const qTokens = strictTokens(quote);
  if (!qTokens.length) return false;
  const key = qTokens.join(' ');
  const corpus = prepare(content);
  let perCorpus = resultCache.get(corpus);
  if (!perCorpus) {
    perCorpus = new Map<string, boolean>();
    resultCache.set(corpus, perCorpus);
  }
  const cached = perCorpus.get(key);
  if (cached !== undefined) return cached;
  let found = corpus.joined.includes(` ${qTokens.join(' ')} `);
  if (!found) {
    // Từ không phải từ chức năng mà không có trong tài liệu → chắc chắn không khớp
    const hardUnknown = qTokens.some((t) => !corpus.vocab.has(t) && !isEditable(t));
    if (!hardUnknown) {
      let editable = editableCache.get(corpus);
      if (!editable) {
        const byId: boolean[] = [];
        corpus.vocab.forEach((id, t) => { byId[id] = isEditable(t); });
        editable = new Uint8Array(corpus.ids.length);
        corpus.ids.forEach((id, i) => { editable![i] = byId[id] ? 1 : 0; });
        editableCache.set(corpus, editable);
      }
      const ids = qTokens.map((t) => corpus.vocab.get(t) ?? -1);
      found = bestWindowDistance(ids, qTokens.map(isEditable), corpus.ids, editable) <= QUOTE_MAX_FUNCTION_EDITS;
    }
  }
  if (perCorpus.size > 2000) perCorpus.clear();
  perCorpus.set(key, found);
  return found;
}

/** Đoạn trích có nằm nguyên văn (chỉ khác trình bày, lệch ≤ 1 từ chức năng) trong văn bản không — thử cả hai cách đọc gạch nối ngắt dòng. */
export function quoteFoundIn(quote: string, content: string): boolean {
  for (const c of hyphenVariants(content)) {
    for (const q of hyphenVariants(quote)) {
      if (quoteFoundInOne(q, c)) return true;
    }
  }
  return false;
}

export interface QuoteCheck {
  ok: boolean;
  reason?: string;
}

/** Dò đoạn trích của một câu trong tài liệu đã tải (theo tệp được ghi nguồn nếu có). */
export function checkQuote(quote: string | undefined, docName: string | undefined, docs: SourceDoc[]): QuoteCheck {
  const words = quoteWordCount(quote);
  if (!quote || !words) return { ok: false, reason: 'chưa có đoạn trích nguyên văn từ SGK' };
  if (words < MIN_QUOTE_WORDS) {
    return { ok: false, reason: `đoạn trích chỉ có ${words} từ (cần ≥ ${MIN_QUOTE_WORDS} từ nguyên văn)` };
  }
  let pool = docs;
  const base = (name: string) => normalizeStrict(String(name ?? '').trim().replace(/\.[a-z0-9]{1,5}$/i, ''));
  const wanted = base(docName ?? '');
  if (wanted) {
    // Tên tệp phải khớp chính xác (bỏ phần mở rộng, hoa/thường, dấu cách/gạch) — không nhận chuỗi con
    pool = docs.filter((d) => base(d.name) === wanted);
    if (!pool.length) return { ok: false, reason: `tài liệu ghi nguồn "${docName}" không có trong tài liệu đã tải` };
  }
  if (pool.some((d) => quoteFoundIn(quote, d.content))) return { ok: true };
  return {
    ok: false,
    reason: wanted
      ? `không tìm thấy đoạn trích trong tệp "${docName}"`
      : 'không tìm thấy đoạn trích trong tài liệu SGK đã tải',
  };
}
