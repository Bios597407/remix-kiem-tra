/**
 * Đối chiếu đoạn trích của câu hỏi với văn bản tài liệu SGK giáo viên đã tải (nguyên tắc 1).
 * - Chỉ dùng chữ trích được thật từ tệp (DOCX/TXT/PDF có lớp chữ) hoặc chữ đọc từ ảnh/PDF scan (AI đọc trang)
 *   mà giáo viên đã soát — trang chưa soát thì không tính; đọc không ra chữ thì không tính.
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

/** Lời báo khi tải ảnh/PDF scan mà chưa có khóa Gemini. */
export const SCAN_NEEDS_KEY_MESSAGE = 'Tệp scan/ảnh cần khóa Gemini để đọc — nhập khóa rồi tải lại tệp';

/** Tài liệu tối thiểu cần cho cổng tạo đề (có thể kèm thông tin trang đọc từ ảnh). */
export interface GateDoc {
  name: string;
  content?: string;
  scanNeedsKey?: boolean;
  ocr?: { pages: ScanPageState[] };
}

interface ScanPageState {
  page: number;
  text?: string;
  source?: 'ai' | 'ocr';
  reviewed?: boolean;
  error?: string;
  skipped?: boolean;
}

/** Nguồn chữ của trang scan: 'ai' (Gemini) hoặc 'ocr' (dữ liệu cũ máy đọc, không ghi nguồn). */
export function ocrPageSource(p: { source?: 'ai' | 'ocr' }): 'ai' | 'ocr' {
  return p.source === 'ai' ? 'ai' : 'ocr';
}

/**
 * Trang scan còn CHẶN tài liệu: chưa được giáo viên soát (mọi nguồn — AI có thể đọc sai/thêm chữ, dữ liệu cũ máy đọc
 * sai nhiều), hoặc trang AI lỗi mà vẫn chưa có chữ. Trang "Bỏ trang này" không chặn.
 */
export function scanPageBlocking(p: ScanPageState): boolean {
  if (p.skipped) return false;
  if (!p.reviewed) return true;
  return !!p.error && !String(p.text ?? '').trim();
}

/** Số các trang còn chặn tài liệu (chưa soát / lỗi chưa có chữ). */
export function unreviewedAiPages(doc: Pick<GateDoc, 'ocr'>): number[] {
  return (doc.ocr?.pages ?? []).filter(scanPageBlocking).map((p) => p.page);
}

/** Tài liệu có chữ đọc được (đủ để đối chiếu trích dẫn). Tệp scan chưa đọc (thiếu khóa) hoặc còn trang chặn: không tính. */
export function readableDocs(docs: GateDoc[] = []): SourceDoc[] {
  return docs
    .filter((d) => !d.scanNeedsKey && !unreviewedAiPages(d).length)
    .map((d) => ({ name: d.name, content: readableText(d.content) }))
    .filter((d) => letterCount(d.content) >= MIN_READABLE_LETTERS);
}

/**
 * Cổng tạo đề: bắt buộc có tài liệu SGK có chữ; mọi trang do AI đọc từ ảnh phải được giáo viên soát;
 * tệp scan tải lên khi chưa có khóa Gemini phải được tải lại (sau khi nhập khóa) hoặc xóa.
 * Trả về thông báo lỗi (tiếng Việt) hoặc undefined.
 */
export function sourceGateError(docs: GateDoc[] = []): string | undefined {
  if (!docs.length) {
    return 'Chưa tải tài liệu SGK của bài học. Bắt buộc tải tài liệu SGK (Word, TXT, PDF; ảnh chụp/PDF scan thì AI đọc trang (Gemini) để thầy cô soát) trước khi tạo đề để mọi câu hỏi có nguồn trích dẫn kiểm được.';
  }
  const noKey = docs.filter((d) => d.scanNeedsKey);
  if (noKey.length) {
    return `${SCAN_NEEDS_KEY_MESSAGE}: ${noKey.map((d) => d.name).join(', ')} (hoặc xóa tệp này nếu không dùng).`;
  }
  const pending = docs.filter((d) => unreviewedAiPages(d).length);
  if (pending.length) {
    const list = pending.map((d) => `${d.name} (trang ${unreviewedAiPages(d).join(', ')})`).join('; ');
    return `Chữ do AI đọc từ ảnh chưa được giáo viên soát: ${list}. Bấm "Xem & soát chữ", so từng trang với ảnh gốc, sửa cho đúng sách rồi bấm "Tôi đã soát trang này"; trang AI đọc lỗi thì "Đọc lại trang này bằng AI", tự dán chữ rồi soát, hoặc "Bỏ trang này" — app chỉ dùng chữ đã soát để tạo đề và dò trích dẫn.`;
  }
  if (!readableDocs(docs).length) {
    const names = docs.map((d) => d.name).join(', ');
    return `Tài liệu đã tải (${names}) không có chữ đọc được (ảnh/PDF scan đọc ra quá ít chữ hoặc đã hủy đọc). Cần tài liệu SGK có chữ (Word, TXT, PDF có lớp chữ) hoặc ảnh/PDF scan rõ nét để AI đọc trang và dò được đoạn trích của từng câu.`;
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

// ===================== Chữ đọc từ ảnh (AI đọc trang) =====================

/** Văn bản dùng để dò trích dẫn của tài liệu scan: ghép các trang (đã sửa) kèm mốc trang như PDF có chữ; bỏ trang "Bỏ trang này". */
export function ocrDocContent(pages: Array<{ page: number; text: string; skipped?: boolean }>): string {
  return pages.filter((p) => !p.skipped).map((p) => `[Trang ${p.page}]:\n${p.text.trim()}`).join('\n\n');
}

interface LocTok { strict: string; loose: string; start: number; end: number }

const WORD_RE = /[\p{L}\p{N}]+/gu;

function locTokens(text: string): LocTok[] {
  const out: LocTok[] = [];
  const src = String(text ?? '').normalize('NFC');
  for (const m of src.matchAll(WORD_RE)) {
    const strict = normalizeStrict(m[0]).replace(/ /g, '');
    if (!strict) continue;
    out.push({ strict, loose: normalizeForMatch(m[0]).replace(/ /g, ''), start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

export interface NearPassage {
  page: number;
  /** Đoạn chữ đọc từ ảnh gần giống đoạn trích nhất (nguyên văn trên trang). */
  text: string;
  /** Độ giống 0–1 (chỉ để gợi ý; KHÔNG dùng để cho đạt). */
  similarity: number;
  /** Các từ (chuẩn hóa chặt) có trong đoạn chữ đọc từ ảnh mà không có trong đoạn trích — gợi ý chỗ AI đọc sai. */
  differing: string[];
}

/**
 * Tìm đoạn trong chữ đọc từ ảnh giống đoạn trích nhất (chỉ để GỢI Ý cho giáo viên khi dò không thấy).
 * Căn chỉnh theo từ (Sellers): khớp chặt 0, chỉ khác dấu thanh/dấu mũ 0,25, khác hẳn/thêm/bớt 1.
 * Luật dò (checkQuote) không đổi — kết quả này không bao giờ làm một câu "đạt".
 */
export function nearestPassage(quote: string | undefined, pages: Array<{ page: number; text: string }>): NearPassage | undefined {
  const q = locTokens(quote ?? '');
  const m = q.length;
  if (!m) return undefined;
  let best: { cost: number; page: number; text: string; startTok: number; endTok: number; toks: LocTok[] } | undefined;
  for (const pg of pages) {
    const toks = locTokens(pg.text);
    if (!toks.length) continue;
    // prev[i]: giá nhỏ nhất khớp q[0..i) kết thúc tại vị trí j hiện tại; startPrev[i]: chỉ số từ bắt đầu tương ứng
    let prev = new Float64Array(m + 1);
    let cur = new Float64Array(m + 1);
    let sPrev = new Int32Array(m + 1);
    let sCur = new Int32Array(m + 1);
    for (let i = 0; i <= m; i++) { prev[i] = i; sPrev[i] = 0; }
    const consider = (cost: number, start: number, endTok: number) => {
      if (!best || cost < best.cost - 1e-9) best = { cost, page: pg.page, text: pg.text, startTok: start, endTok, toks };
    };
    for (let j = 1; j <= toks.length; j++) {
      cur[0] = 0;
      sCur[0] = j;
      const t = toks[j - 1];
      for (let i = 1; i <= m; i++) {
        const qt = q[i - 1];
        const subCost = qt.strict === t.strict ? 0 : qt.loose === t.loose ? 0.25 : 1;
        let v = prev[i - 1] + subCost;
        let s = sPrev[i - 1];
        if (cur[i - 1] + 1 < v) { v = cur[i - 1] + 1; s = sCur[i - 1]; }
        if (prev[i] + 1 < v) { v = prev[i] + 1; s = sPrev[i]; }
        cur[i] = v;
        sCur[i] = s;
      }
      consider(cur[m], sCur[m], j);
      [prev, cur] = [cur, prev];
      [sPrev, sCur] = [sCur, sPrev];
    }
  }
  if (!best) return undefined;
  const b = best as { cost: number; page: number; text: string; startTok: number; endTok: number; toks: LocTok[] };
  if (b.endTok <= b.startTok) return undefined;
  const window = b.toks.slice(b.startTok, b.endTok);
  const text = b.text.normalize('NFC').slice(window[0].start, window[window.length - 1].end).replace(/\s+/g, ' ').trim();
  const qSet = new Set(q.map((t) => t.strict));
  const differing = Array.from(new Set(window.map((t) => t.strict).filter((t) => !qSet.has(t))));
  return { page: b.page, text, similarity: Math.max(0, 1 - b.cost / m), differing };
}
