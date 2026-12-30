/*
 * Bảng ý kiến thức. Trước khi viết câu nào, AI tách bài học thành các ý riêng biệt kèm đoạn SGK; MÃ loại ý trùng rồi xếp
 * mỗi ý vào đúng một vị trí của ma trận; giáo viên xem, sửa và duyệt; sau đó AI chỉ được viết câu cho ý đã giao.
 * Nhờ vậy việc không hỏi trùng do mã bảo đảm từ đầu, không trông vào AI tự nhớ.
 */
import type { CauItem, ChuDeItem, CognitiveLevel, ExamConfig, QuestionItem, QuestionType, UploadedDocItem } from '../types/exam';
import { LEVEL_NAMES, LEVELS, TYPE_NAMES, TYPES, examSlots, slotLabel, yccdItemsAt, type ExamSlot } from '../utils/examPlan';
import { heatFirst, orderFault, rankFaults, strayed } from '../utils/contentCheck';
import { DRAFT_MODELS, REVIEW_MODELS, extractTextFromGeminiResponse, fetchGeminiWithFallback, safeJsonParse } from '../utils/geminiModels';
import { figureLine, figureParts, referenceOf, resolveApiKey, settingOf, subjectOf, technologyOf, translateErrorToVietnamese } from './aiGenerator';
import { findQuote, hasText, keyLabel, sourceDocs, type Evidence, type ReviewIssue } from './examReview';
import { askedParts, type Outline } from './examOutline';

export type IdeaSource = 'sgk' | 'không thấy' | 'mở rộng' | 'chưa dò' | 'thầy ghi';
export interface Idea { id: string; group: string; text: string; quote: string; root: string; forms: QuestionType[]; yc: string; source: IdeaSource; out?: boolean }          // out: đã bị thay ra, app không tự lấy lại
export interface Frame { context: string; data: string; use?: string; figure: string }
/** `field`: chỗ sai là ý, bối cảnh hay số liệu. `fix`: câu viết lại, bấm là thay. */
export interface IdeaFault { field: 'idea' | 'context' | 'data'; text: string; fix?: string }
export interface IdeaTable {
  revision: number;                    // lần dựng ma trận mà bảng này thuộc về
  ideas: Idea[];
  units: Record<string, string>;       // vị trí (NLC1, DS2c, TL1a) → mã ý
  frames: Record<string, Frame>;       // câu → bối cảnh, số liệu, hình
  clash: Record<string, string>;       // vị trí có ý gần trùng chỗ khác mà không còn ý để đổi
  faults?: Record<string, IdeaFault[]>; // vị trí, hoặc câu kèm "#" cho bối cảnh và số liệu → lỗi chuyên môn phải sửa trước khi duyệt
  audited?: boolean;                   // lượt soát chuyên môn bằng AI có chạy được không
  used?: boolean;                      // đề đang có được viết theo bảng này
  model?: string;
}
export interface IdeaUnit { key: string; slot: string; type: QuestionType; y: string; cau: CauItem }
export interface IdeaGroup { id: string; noiDungId: string; lesson: string; level: CognitiveLevel; outcomes: Array<{ ma: string; text: string }>; units: IdeaUnit[] }

/** Ngữ văn (đọc hiểu theo ngữ liệu) và tiểu học soạn theo cách riêng, không tách ý kiểu này. */
export const usesIdeaTable = (config: Pick<ExamConfig, 'subject' | 'customSubject' | 'grade' | 'gradeLevel'>) =>
  !/văn/iu.test(config.customSubject || config.subject || '') && config.gradeLevel !== 'primary' && Number(config.grade) > 5;

export const unitsOf = (slots: ExamSlot[]): IdeaUnit[] => slots.flatMap((s) => {
  const many = s.type === 'DS' || s.items.length > 1;
  return s.items.map((cau, i) => { const y = many ? cau.y ?? 'abcd'[i] : ''; return { key: s.key + y, slot: s.key, type: s.type, y, cau }; });
});
export const unitLabel = (key: string) => { const m = /^((?:NLC|DS|TLN|TL)\d+)([a-d])?$/.exec(key); return m ? `${m[2] ? `ý ${m[2]} của ` : ''}${keyLabel(m[1])}` : key; };

/** Các chỗ cần ý, gom theo bài và mức: mỗi nhóm lấy ý từ đúng yêu cầu cần đạt của nhóm đó. */
export function ideaGroups(cauList: CauItem[], chuDeList: ChuDeItem[]): IdeaGroup[] {
  const lessons = chuDeList.flatMap((c) => c.noiDung);
  const groups = new Map<string, IdeaGroup>();
  for (const unit of unitsOf(examSlots(cauList))) {
    const { noiDungId, muc } = unit.cau, key = `${noiDungId}|${muc}`;
    const lesson = lessons.find((n) => n.id === noiDungId);
    const group = groups.get(key) ?? { id: '', noiDungId, lesson: lesson?.ten ?? noiDungId, level: muc, units: [],
      outcomes: yccdItemsAt(lesson, muc, cauList.filter((c) => c.noiDungId === noiDungId && c.muc === muc)).map((y) => ({ ma: y.ma, text: y.noiDung.trim().replace(/[.;]$/, '') })) };
    group.units.push(unit);
    groups.set(key, group);
  }
  const at = (g: IdeaGroup) => lessons.findIndex((n) => n.id === g.noiDungId) * 10 + LEVELS.indexOf(g.level);
  return [...groups.values()].sort((a, b) => at(a) - at(b)).map((g, i) => ({ ...g, id: `G${i + 1}` }));
}

const text = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)).trim();
const syllables = (s: string) => s.normalize('NFC').toLocaleLowerCase('vi-VN').replace(/kĩ(?!\p{L})/gu, 'kỹ').match(/[\p{L}\d]+/gu) ?? [];
const triples = (list: string[]) => list.slice(0, Math.max(0, list.length - 2)).map((_, i) => list.slice(i, i + 3).join(' '));
const share = (a: string[], b: string[], whole: boolean) => {
  const x = new Set(a), y = new Set(b);
  if (!x.size || !y.size) return 0;
  const both = [...x].filter((w) => y.has(w)).length;
  return both / (whole ? x.size + y.size - both : Math.min(x.size, y.size));
};

/** Bỏ ý trùng với ý đứng trước: cùng gốc, câu chữ gần như nhau (kể cả hai vế ngược của một so sánh), hoặc cùng một đoạn trích. */
export function dropRepeats(ideas: Idea[]): Idea[] {
  const kept: Idea[] = [];
  for (const idea of ideas) {
    const root = syllables(idea.root).join(' ');
    const same = kept.some((k) => (root && root === syllables(k.root).join(' '))
      || share(syllables(idea.text), syllables(k.text), true) >= 0.6
      || share(triples(syllables(idea.quote)), triples(syllables(k.quote)), false) >= 0.8);
    if (!same) kept.push(idea);
  }
  return kept;
}

export function readIdeas(raw: unknown, groups: IdeaGroup[], docs: UploadedDocItem[], from = 1): Idea[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw).find(Array.isArray) ?? [] : [];
  const readable = docs.filter(hasText);
  const ideas: Idea[] = [];
  for (const row of list as unknown[]) {
    if (!row || typeof row !== 'object') continue;
    const o = row as Record<string, unknown>;
    const group = text(o.nhom).toUpperCase(), what = text(o.y);
    if (!what || !groups.some((g) => g.id === group)) continue;
    const quote = text(o.trich);
    const source: IdeaSource = o.mo_rong === true || !quote ? 'mở rộng'
      : !readable.length ? 'chưa dò'
        : readable.some((d) => findQuote(d.content, quote)) ? 'sgk'
          : readable.length < docs.length ? 'chưa dò' : 'không thấy';
    ideas.push({
      id: `K${from + ideas.length}`, group, text: what, quote, source, root: text(o.goc) || what, yc: text(o.yc),
      forms: (Array.isArray(o.hop) ? o.hop.map(text) : []).filter((f): f is QuestionType => (TYPES as string[]).includes(f)),
    });
  }
  return ideas;
}

/** Xếp ý vào vị trí. Tự luận chọn trước (ít ý hợp nhất), rồi Đúng – Sai, trả lời ngắn, nhiều lựa chọn. Hết ý thì để trống, không dùng lại. */
export function placeIdeas(ideas: Idea[], groups: IdeaGroup[], already: Record<string, string> = {}): Record<string, string> {
  const units: Record<string, string> = { ...already };
  const OVERSTATED = /(?<!\p{L})(?:bắt buộc|tối ưu nhất|tốt nhất|duy nhất đúng|luôn luôn|luôn|mọi trường hợp|không bao giờ)(?!\p{L})/iu;       // dễ gây tranh cãi, chỉ dùng khi hết ý khác
  const used = new Set(Object.values(units));
  const order: QuestionType[] = ['TL', 'DS', 'TLN', 'NLC'];
  for (const group of groups) {
    const covered = new Map<string, number>();
    for (const unit of [...group.units].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))) {
      if (units[unit.key]) continue;
      const score = (i: Idea) => (i.forms.includes(unit.type) ? 0 : 10) + (i.source === 'không thấy' ? 5 : 0) + (OVERSTATED.test(i.text) ? 20 : 0) + (covered.get(i.yc) ?? 0)
        + (unit.type === 'TL' ? 0 : i.forms.length === 1 && i.forms[0] === 'TL' ? 3 : 0);
      const best = ideas.filter((i) => i.group === group.id && !used.has(i.id)).sort((a, b) => score(a) - score(b))[0];
      if (!best) continue;
      units[unit.key] = best.id;
      used.add(best.id);
      covered.set(best.yc, (covered.get(best.yc) ?? 0) + 1);
    }
  }
  return units;
}

const groupOf = (groups: IdeaGroup[], unit: string) => groups.find((g) => g.units.some((u) => u.key === unit));
/** Ý cùng bài, cùng mức chưa dùng ở đâu: để đổi khi ý đang có bị trùng hoặc giáo viên không ưng. */
export function spareIdeas(table: IdeaTable, unit: string, groups: IdeaGroup[]): Idea[] {
  const used = new Set(Object.values(table.units)), group = groupOf(groups, unit);
  return table.ideas.filter((i) => i.group === group?.id && !used.has(i.id));
}
export const tableGaps = (table: IdeaTable, groups: IdeaGroup[]) => groups
  .map((g) => ({ lesson: g.lesson, level: LEVEL_NAMES[g.level], units: g.units.map((u) => u.key).filter((k) => !table.units[k]) })).filter((g) => g.units.length);

const without = <T,>(map: Record<string, T>, ...keys: string[]) => Object.fromEntries(Object.entries(map).filter(([k]) => !keys.includes(k))) as Record<string, T>;
/** Đặt một ý vào vị trí. Ý đang ở chỗ khác thì hai chỗ hoán đổi cho nhau, nên không bao giờ một ý nằm hai chỗ. */
export function swapIdea(table: IdeaTable, unit: string, ideaId: string): IdeaTable {
  const holder = Object.keys(table.units).find((k) => table.units[k] === ideaId), old = table.units[unit];
  const units = { ...table.units, [unit]: ideaId };
  if (holder && holder !== unit) { if (old) units[holder] = old; else delete units[holder]; }
  // Câu chỉ có một ý: bối cảnh, số liệu nghĩ cho ý cũ không còn hợp với ý mới
  const ideas = table.ideas.map((i) => (i.id === ideaId ? { ...i, out: false } : i.id === old && !holder ? { ...i, out: true } : i));
  return { ...table, ideas, units, frames: without(table.frames, unit, holder ?? ''), clash: without(table.clash, unit, holder ?? ''), faults: without(table.faults ?? {}, unit, holder ?? '', `${unit}#`, `${holder}#`) };
}
/** Sửa lời của ý đang ở một vị trí; vị trí còn trống thì tạo ý mới của giáo viên. */
export function editIdea(before: IdeaTable, unit: string, words: string, groups: IdeaGroup[]): IdeaTable {
  const table = { ...before, faults: without(before.faults ?? {}, unit) };
  const what = words.trim(), id = table.units[unit];
  if (!what) return { ...table, units: without(table.units, unit), clash: without(table.clash, unit) };
  if (id) return { ...table, clash: without(table.clash, unit), ideas: table.ideas.map((i) => (i.id === id && i.text !== what ? { ...i, text: what, root: what, source: i.source === 'sgk' ? 'sgk' : 'thầy ghi' } : i)) };
  const next = `K${1 + Math.max(0, ...table.ideas.map((i) => Number(i.id.slice(1)) || 0))}`;
  return { ...table, units: { ...table.units, [unit]: next }, ideas: [...table.ideas, { id: next, group: groupOf(groups, unit)?.id ?? '', text: what, root: what, quote: '', forms: [], yc: '', source: 'thầy ghi' }] };
}

/** Đọc bối cảnh, số liệu AI thêm cho từng câu; cặp ý AI thấy gần trùng thì đổi một chỗ sang ý dự phòng, hết ý thì ghi lại để giáo viên biết. */
export function applyFrames(table: IdeaTable, raw: unknown, slots: ExamSlot[], groups: IdeaGroup[], figureIds: string[] = []): IdeaTable {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : { cau: raw }) as Record<string, unknown>;
  const units = groups.flatMap((g) => g.units.map((u) => u.key));
  const read = (v: unknown) => units.find((u) => u.toUpperCase() === text(v).toUpperCase());
  // AI đề nghị thay ý trùng bằng một ý dự phòng: chỉ nhận khi đúng là ý dự phòng cùng bài, cùng mức
  let next = table;
  for (const row of (Array.isArray(o.doi) ? o.doi : []) as unknown[]) {
    const unit = Array.isArray(row) ? read(row[0]) : undefined, id = Array.isArray(row) ? text(row[1]).toUpperCase() : '';
    if (unit && spareIdeas(next, unit, groups).some((i) => i.id === id)) next = swapIdea(next, unit, id);
  }
  const frames: Record<string, Frame> = { ...next.frames };
  for (const row of (Array.isArray(o.cau) ? o.cau : []) as Array<Record<string, unknown> | null>) {
    const id = text(row?.id).toUpperCase();
    if (!row || !slots.some((s) => s.key === id)) continue;
    const wanted = text(row.hinh);
    const use = text(row.dung_de);
    frames[id] = { context: text(row.boi_canh), data: use ? text(row.du_lieu) : '', use, figure: figureIds.includes(wanted) && !Object.values(frames).some((f) => f.figure === wanted) ? wanted : '' };
  }
  next = { ...next, frames };
  for (const pair of (Array.isArray(o.trung) ? o.trung : []) as unknown[]) {
    if (!Array.isArray(pair)) continue;
    const a = read(pair[0]), b = read(pair[1]);
    if (!a || !b || a === b) continue;
    const order = (k: string) => slots.findIndex((s) => k.replace(/[a-d]$/, '') === s.key) * 10 + 'abcd'.indexOf(k.slice(-1));
    const [first, last] = order(a) < order(b) ? [a, b] : [b, a];
    next = { ...next, clash: { ...next.clash, [last]: `Gần trùng với ${unitLabel(first)}${text(pair[2]) ? `: ${text(pair[2]).replace(/\.+$/, '')}` : ''}. Thầy nên đổi ý khác.` } };
  }
  for (const row of (Array.isArray(o.ngo) ? o.ngo : []) as unknown[]) {
    const unit = Array.isArray(row) ? read(row[0]) : undefined;
    if (unit && Array.isArray(row) && text(row[1])) next = { ...next, clash: { ...next.clash, [unit]: [next.clash[unit], `Chưa chắc đúng: ${text(row[1]).replace(/\.+$/, '')}.`].filter(Boolean).join(' ') } };
  }
  return next;
}

/** Sửa bối cảnh, số liệu của một câu; lỗi đã báo ở đúng ô đó thì gỡ. */
export function editFrame(table: IdeaTable, slot: string, patch: Partial<Frame>): IdeaTable {
  const key = `${slot}#`, left = (table.faults?.[key] ?? []).filter((f) => !(f.field in patch));
  return { ...table, frames: { ...table.frames, [slot]: { ...(table.frames[slot] ?? { context: '', data: '', figure: '' }), ...patch } },
    faults: left.length ? { ...table.faults, [key]: left } : without(table.faults ?? {}, key) };
}
/** Thay chỗ sai bằng câu đã sửa mà lượt soát đề nghị. */
export const takeFix = (table: IdeaTable, key: string, fault: IdeaFault, groups: IdeaGroup[]): IdeaTable => (!fault.fix ? table
  : fault.field === 'idea' ? editIdea(table, key, fault.fix, groups)
    : editFrame(table, key.slice(0, -1), fault.field === 'data' ? { data: fault.fix } : { context: fault.fix }));
export const fixAll = (table: IdeaTable, groups: IdeaGroup[]): IdeaTable =>
  Object.entries(table.faults ?? {}).reduce((t, [key, list]) => list.reduce((x, f) => takeFix(x, key, f, groups), t), table);

const FAULTS: Record<string, string> = { trinh_tu: 'Sai trình tự công nghệ', ten_goi: 'Gọi sai tên so với bài', mau_thuan: 'Trái với bài học' };
/** Lời nhắc soát bảng ý: người soát khác người lập, chỉ tìm lỗi chuyên môn và phải đưa câu đã sửa. */
export function auditPrompt({ subject, grade, textbook, reference, table, slots }: { subject: string; grade: string; textbook: string; reference: string; table: IdeaTable; slots: ExamSlot[] }): string {
  const rows = slots.map((slot) => {
    const frame = table.frames[slot.key], units = unitsOf([slot]);
    return [`[${slot.key}]${frame?.context ? ` Bối cảnh: ${frame.context}` : ''}${frame?.data ? ` | Số liệu: ${frame.data}` : ''}`,
      ...units.map((u) => { const i = table.ideas.find((x) => x.id === table.units[u.key]); return i ? `   (${u.key}) ${i.text}` : ''; }).filter(Boolean)].join('\n');
  }).join('\n');
  return `Bạn là chuyên gia trong nghề và là giáo viên lâu năm môn ${subject} lớp ${grade}, bộ sách ${textbook}. Một người khác đã lập BẢNG Ý KIẾN THỨC dưới đây để ra đề. Mỗi ý phải là một khẳng định ĐÚNG. Việc duy nhất của bạn là tìm LỖI CHUYÊN MÔN trước khi đề được viết, vì sai ở đây thì cả câu hỏi sẽ sai.
${reference}

=== BẢNG Ý CẦN SOÁT ===
${rows}

=== TÌM ĐÚNG BA LOẠI LỖI ===
1. "trinh_tu": thứ tự công việc sai thực tế, bỏ sót bước bắt buộc, hoặc phương pháp, máy, vật liệu không hợp sản phẩm. Dựng lại quy trình thành các bước rồi kiểm từng bước (ví dụ kích thước tinh phải đạt SAU nhiệt luyện bằng mài). Nhiệt luyện trước, gia công tinh hoặc mài sau là ĐÚNG thực tế, dù bài học xếp mục gia công tạo hình trước mục xử lí cơ tính: không báo.
2. "ten_goi": gán cho khái niệm cái tên, vai trò, thứ bậc khác với tài liệu. So TỪNG CHỮ các từ "cốt lõi", "chính", "cơ bản", "chủ yếu", "trực tiếp", "hỗ trợ" với tài liệu: tài liệu dùng chữ đó cho khái niệm nào.
3. "mau_thuan": ý hoặc số liệu nói ngược tài liệu, hoặc số liệu không đủ để rút ra kết luận nêu trong ý.
Không nhận xét văn phong, mức độ, độ khó. Chỉ ghi điều chắc chắn sai; không có lỗi thì trả danh sách rỗng.
"sua" là câu viết lại HOÀN CHỈNH để thay thẳng vào ô đó: ý thì 8 đến 25 từ, giữ nguyên điều đang nói, chỉ sửa chỗ sai.

Trả về JSON: {"loi": [{"o": "DS1c", "cho": "y" | "boi_canh" | "so_lieu", "loai": "trinh_tu" | "ten_goi" | "mau_thuan", "vi_sao": "sai ở đâu, bài ghi thế nào, dưới 35 từ", "sua": "câu đã sửa"}]}`;
}

/** Ghi lỗi vào đúng ô. Lỗi do mã dò được thì luôn có, kể cả khi lượt soát bằng AI không chạy được. */
export function applyAudit(table: IdeaTable, raw: unknown, slots: ExamSlot[], lesson: string, technology: boolean): IdeaTable {
  const faults: Record<string, IdeaFault[]> = {};
  const add = (key: string, fault: IdeaFault) => { if (!(faults[key] ?? []).some((f) => f.field === fault.field)) (faults[key] ??= []).push(fault); };
  const units = unitsOf(slots), ideaAt = (key: string) => table.ideas.find((i) => i.id === table.units[key]);
  const list = (raw as { loi?: unknown } | null)?.loi;
  for (const row of (Array.isArray(list) ? list : []) as Array<Record<string, unknown> | null>) {
    if (!row || typeof row !== 'object') continue;
    const at = text(row.o).replace(/[[\]()]/g, ''), reason = text(row.vi_sao).replace(/\.+$/, ''), fix = text(row.sua);
    const field = text(row.cho) === 'boi_canh' ? 'context' : text(row.cho) === 'so_lieu' ? 'data' : 'idea';
    const unit = units.find((u) => u.key.toUpperCase() === at.toUpperCase()), slot = slots.find((s) => s.key === at.toUpperCase().replace(/[A-D]$/, ''));
    const now = field === 'idea' ? unit && ideaAt(unit.key)?.text : slot && table.frames[slot.key]?.[field];
    if (!now || !reason) continue;
    if (/nhiệt luyện|tôi|ram/iu.test(reason) && text(row.loai) === 'trinh_tu' && heatFirst(now)) continue;      // AI hay bắt lỗi oan chỗ này
    add(field === 'idea' ? unit!.key : `${slot!.key}#`, { field, text: `${FAULTS[text(row.loai)] ?? 'Lỗi chuyên môn'}: ${reason}.`, ...(fix && fix !== now ? { fix } : {}) });
  }
  for (const u of units) { const said = ideaAt(u.key)?.text; if (said) rankFaults(said, lesson).forEach((x) => add(u.key, { field: 'idea', text: `Gọi sai tên so với bài: ${x}.` })); }
  if (technology) for (const s of slots) { const f = table.frames[s.key], order = f && orderFault(`${f.context} ${f.data}`); if (order) add(`${s.key}#`, { field: 'context', text: `Sai trình tự công nghệ: ${order}.` }); }
  return { ...table, faults };
}

/** Kiểu đúng/sai cho các câu Đúng – Sai: bốn câu liền nhau có 7 đến 9 ý đúng trên 16, câu nào cũng có cả ý đúng lẫn ý sai. */
const TRUTHS = ['ĐSSĐ', 'SĐĐĐ', 'ĐĐSS', 'SĐSS', 'SSĐĐ', 'ĐSĐĐ', 'SĐĐS', 'SSĐS'];

export function tableOutline(table: IdeaTable, slots: ExamSlot[]): Outline {
  const outline: Outline = new Map();
  const groupsOfFour = slots.filter((s) => s.type === 'DS' && s.items.length === 4).map((s) => s.key);
  for (const slot of slots) {
    const parts: Record<string, string> = {}, quotes: Record<string, string> = {};
    let focus = '';
    for (const unit of unitsOf([slot])) {
      const idea = table.ideas.find((i) => i.id === table.units[unit.key]);
      if (!idea) continue;
      if (unit.y) parts[unit.y] = idea.text; else focus = idea.text;
      if (idea.quote && idea.source !== 'không thấy') quotes[unit.y] = idea.quote;
    }
    const frame = table.frames[slot.key];
    const nth = groupsOfFour.indexOf(slot.key);
    const truths = nth < 0 ? undefined : Object.fromEntries([...TRUTHS[(nth + table.ideas.length) % TRUTHS.length]].map((c, i) => ['abcd'[i], c === 'Đ']));
    if (focus || Object.keys(parts).length) outline.set(slot.key, { focus, parts, quotes, truths, context: frame?.context ?? '', data: frame?.data ?? '', use: frame?.use, figure: frame?.figure ?? '' });
  }
  return outline;
}

/** Đoạn SGK mà bảng ý đã dò thấy cho câu này; dùng khi người kiểm chép trích dẫn không khớp. */
export function tableEvidence(table: IdeaTable, slot: ExamSlot, docs: UploadedDocItem[]): Evidence | undefined {
  for (const unit of unitsOf([slot])) {
    const idea = table.ideas.find((i) => i.id === table.units[unit.key]);
    if (!idea?.quote || idea.source !== 'sgk') continue;
    for (const doc of docs.filter(hasText)) {
      const found = findQuote(doc.content, idea.quote);
      if (found) return { docId: doc.id, docName: doc.name, page: found.page, quote: idea.quote, checked: 'chữ' };
    }
  }
  return undefined;
}

/**
 * Câu đã viết thật ra hỏi ý nào? Hỏi trúng ý đã giao cho chỗ khác tức là trùng, dù lời văn khác. Không khớp ý nào trong bảng
 * tức là câu đã rời ý được duyệt: AI và mã cùng thấy thì là lỗi, chỉ một bên thấy thì nhờ giáo viên xem.
 */
export function ideaDrift(raw: unknown, table: IdeaTable, slots: ExamSlot[], targets = slots.map((s) => s.key), questions: QuestionItem[] = []): Record<string, ReviewIssue[]> {
  const found: Record<string, ReviewIssue[]> = {};
  const answers = (raw as { hoi?: unknown } | null)?.hoi;
  const said = !answers || typeof answers !== 'object' ? {} : Object.fromEntries(Object.entries(answers as Record<string, unknown>).map(([k, v]) => [k.toUpperCase(), text(v).toUpperCase()]));
  for (const unit of unitsOf(slots)) {
    const real = said[unit.key.toUpperCase()], mine = table.units[unit.key];
    if (!targets.includes(unit.slot) || !mine) continue;
    const owner = real && real !== mine ? Object.keys(table.units).find((k) => table.units[k] === real) : undefined;
    if (!owner) {
      const idea = table.ideas.find((i) => i.id === mine)?.text ?? '', q = questions.find((x) => x.planId === unit.slot);
      const off = !!q && !!strayed(idea, askedParts(q)[unit.y] ?? '', Object.values(table.units).filter((id) => id !== mine).map((id) => table.ideas.find((i) => i.id === id)?.text ?? ''));
      const none = !!real && real !== mine && !table.ideas.some((i) => i.id === real);
      if (idea && (off || none)) (found[unit.slot] ??= []).push({ kind: 'duplicate', severity: off && none ? 'error' : 'warn', part: unit.y, drift: true, text: `${unit.y ? `Ý ${unit.y}: ` : ''}${unit.y ? 'v' : 'V'}iết lệch ý đã duyệt ("${idea.replace(/\.$/, '')}").` });
      continue;
    }
    (found[unit.slot] ??= []).push({ kind: 'duplicate', severity: 'error', part: unit.y, drift: true,
      text: `${unit.y ? `Ý ${unit.y}: ` : ''}${unit.y ? 'v' : 'V'}iết lệch ý được giao, hoá ra hỏi lại ý của ${unitLabel(owner)} ("${table.ideas.find((i) => i.id === real)?.text ?? real}").` });
  }
  return found;
}

/** Bảng ý và các câu kèm đáp án, để hỏi mô hình kiểm: mỗi chỗ thật ra đang hỏi ý nào. */
export function driftPrompt(table: IdeaTable, questions: QuestionItem[], slots: ExamSlot[]): string {
  const lines = slots.flatMap((slot) => {
    const q = questions.find((x) => x.planId === slot.key);
    if (!q) return [];
    if (slot.type === 'DS') return [`Tình huống ${slot.key}: ${q.question}`, ...(q.subItems ?? []).map((s) => `[${slot.key}${s.label}] ${s.statement} (${s.isCorrect ? 'đúng' : 'sai'})`)];
    if (q.essayParts?.length && slot.items.length > 1) return q.essayParts.map((p, i) => `[${slot.key}${slot.items[i]?.y ?? 'abcd'[i]}] ${p.question} → ${p.answer}`);
    const key = slot.type === 'NLC' ? q.options?.['ABCD'.indexOf(String(q.correctAnswer).trim().toUpperCase())] : slot.type === 'TL' ? (q.rubric ?? []).map((r) => r.detail).join('; ') : String(q.correctAnswer);
    return [`[${slot.key}] ${q.question} → ${key ?? ''}`];
  });
  return `Dưới đây là một BẢNG Ý KIẾN THỨC và các CÂU HỎI kèm đáp án của một đề kiểm tra. Với mỗi mã trong ngoặc vuông, hãy xác định: để trả lời đúng, học sinh chủ yếu phải biết ý NÀO trong bảng? Chỉ xét nội dung câu, đừng đoán ý người ra đề. Chọn đúng một mã ý khớp nhất; không ý nào khớp thì ghi "khác".

=== BẢNG Ý ===
${table.ideas.map((i) => `${i.id}: ${i.text}`).join('\n')}

=== CÂU HỎI ===
${lines.join('\n')}

Trả về JSON, đủ mọi mã: {"hoi": {"NLC1": "K3", "DS1a": "K7", "TL2": "khác"}}`;
}

export function ideaPrompt({ subject, grade, textbook, reference, groups, have }: {
  subject: string; grade: string; textbook: string; reference: string; groups: IdeaGroup[]; have: Idea[];
}): string {
  const need = (g: IdeaGroup) => TYPES.filter((t) => g.units.some((u) => u.type === t)).map((t) => `${g.units.filter((u) => u.type === t).length} ${t === 'DS' ? 'ý Đúng – Sai' : TYPE_NAMES[t]}`).join(', ');
  return `Bạn là tổ trưởng chuyên môn môn ${subject} lớp ${grade}, bộ sách ${textbook}. Việc này là lập BẢNG Ý KIẾN THỨC cho một đề kiểm tra. Chưa viết câu hỏi, chỉ tách bài học thành các ý riêng biệt để sau đó mỗi câu nhận một ý.
${reference}

=== CÁC NHÓM CẦN Ý ===
${groups.map((g) => `- ${g.id}: "${g.lesson}", mức ${LEVEL_NAMES[g.level]}. Yêu cầu cần đạt: ${g.outcomes.map((o, i) => `(${i + 1}) ${o.text}`).join('; ') || 'chưa có'}. Cần ${g.units.length} ý (cho ${need(g)}), viết dư thêm ${g.units.length > 3 ? 2 : 1} ý dự phòng.`).join('\n')}
${have.length ? `
=== CÁC Ý ĐÃ CÓ (không viết lại, không viết ý gần giống) ===
${have.map((i) => `- ${i.text}`).join('\n')}
` : ''}
=== THẾ NÀO LÀ MỘT Ý ===
1. Một ý là MỘT kết luận cụ thể học sinh phải biết hoặc phải rút ra, viết thành một câu khẳng định 8 đến 25 từ, đúng tài liệu và đúng chuyên môn. Không viết tên mục chung chung ("các phương pháp gia công"), mà viết hẳn nội dung ("Tiện, phay, khoan tạo hình bằng cách cắt bỏ phoi khỏi phôi").
2. Hai ý phải khác nhau thật: học sinh biết ý này KHÔNG suy ra ngay ý kia. Hai vế ngược của một so sánh ("mềm dễ đổi sản phẩm" và "cứng khó đổi sản phẩm") chỉ là MỘT ý. Cùng một ý nói ở hai mức cũng chỉ là MỘT ý.
3. "goc": tên ngắn của điều cốt lõi mà ý nói tới (3 đến 6 từ). Hai ý có cùng gốc thì chỉ giữ một, kể cả khi khác nhóm.
4. Đi hết các mục trong tài liệu, kể cả chi tiết ít ai để ý; đừng dồn vào vài ý quen thuộc. Nhóm nào tài liệu không đủ ý khác nhau thì viết ít hơn, KHÔNG chế ý gần giống cho đủ số.
5. Dùng đúng chữ của tài liệu cho tên gọi và thứ bậc: tài liệu gọi A là "cốt lõi", B là "yếu tố chính" thì không được đổi chỗ. Ý về quy trình phải đúng thứ tự và đủ bước (chi tiết cần chính xác cao thì nhiệt luyện xong mới mài tinh).
6. Theo mức: Biết là một điều tài liệu nêu rõ. Hiểu là lí do, sự khác nhau, mối quan hệ. Vận dụng là kết luận rút ra khi dùng kiến thức xử lí một kiểu tình huống (chọn phương án theo điều kiện, tìm khâu gây lỗi, tính nhịp, so chi phí, sắp lại thứ tự), ghi rõ kiểu tình huống đó.
7. Ý dành cho tự luận phải viết được thành nhiều gạch đầu dòng chấm điểm và KHÔNG bao trùm các ý khác. Ý kiểu "kể tên bốn thành phần" thì từng thành phần đó không được là ý riêng ở chỗ khác.
8. "trich": chép NGUYÊN VĂN 8 đến 25 từ liền nhau trong tài liệu làm căn cứ cho đúng ý đó. Được có tối đa một phần tư số ý mở rộng ngoài tài liệu mà học sinh giải được bằng kiến thức đã học; ý đó ghi "mo_rong": true và để "trich" trống. Không bịa trích dẫn.
9. Không lấy ý mà đúng sai còn tuỳ điều kiện, tuỳ doanh nghiệp, tuỳ quan điểm. Không khẳng định quá tay: tránh "bắt buộc", "phải", "tối ưu nhất", "luôn"; ý Vận dụng thì ghi rõ điều kiện dẫn tới kết luận ("sản lượng lớn, một mẫu ổn định nhiều năm thì dây chuyền cứng có giá thành mỗi sản phẩm thấp hơn").
10. Ý phải đáng hỏi: bỏ các ý hiển nhiên ai cũng đoán được dù chưa học bài.

Trả về JSON:
{"y": [{"nhom": "G1", "y": "câu khẳng định", "goc": "tên ngắn", "yc": "số thứ tự yêu cầu cần đạt trong nhóm", "trich": "nguyên văn", "mo_rong": false, "hop": ["NLC", "DS", "TL"]}]}
"hop" là các dạng câu hợp với ý: NLC nhiều lựa chọn, DS một nhận định Đúng – Sai, TLN trả lời ngắn (đáp án là số hoặc từ ngắn), TL tự luận.`;
}

export function framePrompt({ subject, grade, setting, technology, table, groups, slots, figures }: {
  subject: string; grade: string; setting: string; technology: boolean; table: IdeaTable; groups: IdeaGroup[]; slots: ExamSlot[]; figures: string[];
}): string {
  const dataMin = technology ? Math.max(3, Math.ceil(slots.length / 4)) : 0;
  const spares = groups.map((g) => ({ g, list: spareIdeas({ ...table }, g.units[0].key, groups) })).filter((x) => x.list.length);
  const levelOf = (unit: string) => LEVEL_NAMES[groupOf(groups, unit)!.level];
  const idea = (unit: string) => table.ideas.find((i) => i.id === table.units[unit])?.text ?? '(chưa có ý)';
  const list = slots.map((s) => {
    const units = unitsOf([s]);
    return units.length === 1 && !units[0].y ? `- ${s.key} (${TYPE_NAMES[s.type]}, ${levelOf(s.key)}): ${idea(s.key)}`
      : `- ${s.key} (${TYPE_NAMES[s.type]}), một tình huống chung cho các ý:\n${units.map((u) => `    ${u.key} (${levelOf(u.key)}): ${idea(u.key)}`).join('\n')}`;
  }).join('\n');
  return `Bạn là tổ trưởng chuyên môn môn ${subject} lớp ${grade}. Mỗi câu của đề kiểm tra đã được giao ý kiến thức dưới đây. Ý đã khoá, KHÔNG đổi lời, chỉ được thay bằng ý dự phòng khi trùng hoặc sai. Việc của bạn là soát ý trước, rồi nghĩ bối cảnh và số liệu cho từng câu.

=== Ý ĐÃ GIAO CHO TỪNG CÂU ===
${list}
${spares.length ? `
=== Ý DỰ PHÒNG (mỗi ý chỉ thay được vào các vị trí ghi cạnh nhóm) ===
${spares.map(({ g, list: s }) => `- Thay vào ${g.units.map((u) => u.key).join(', ')}:\n${s.map((i) => `    ${i.id}: ${i.text}`).join('\n')}`).join('\n')}
` : ''}
=== CÁCH LÀM ===
1. Soát trước. Xét mọi cặp vị trí (kể cả hai ý trong cùng một câu): cặp nào mà học sinh biết chỗ này là trả lời được ngay chỗ kia, hoặc chỗ này kể ra đúng điều chỗ kia hỏi, thì là trùng. Cùng bài mà hỏi điều khác nhau thì KHÔNG phải trùng. Đồng thời xét từng ý có đúng chuyên môn, có chắc chắn không.
   - Có ý dự phòng thay được mà không trùng chỗ nào khác thì ghi vào "doi": [vị trí, mã ý dự phòng, lí do ngắn]. Mỗi ý dự phòng dùng một lần.
   - Không thay được thì ghi cặp trùng vào "trung": [vị trí, vị trí, lí do ngắn]; ý sai hoặc còn tuỳ điều kiện thì ghi vào "ngo": [vị trí, sai hoặc chưa chắc ở đâu].
2. Bối cảnh, nghĩ theo ý SAU KHI đã thay: ${setting}. Mỗi câu một sản phẩm hoặc nơi làm việc khác nhau, cụ thể, đúng thực tế kĩ thuật (đúng vật liệu, đúng máy, đúng trình tự công nghệ của sản phẩm đó), dưới 25 từ. Bối cảnh KHÔNG được nói ra ý kiến thức mà câu sẽ hỏi. Câu Đúng – Sai cần một tình huống nối được cả các ý của câu.
${technology ? `3. Số liệu: ít nhất ${dataMin} câu, trong đó có ít nhất ${Math.min(3, slots.filter((s) => s.type === 'DS').length)} câu Đúng – Sai và các câu có mức Vận dụng, phải có từ 3 con số trở lên (sản lượng, thời gian mỗi nguyên công, kích thước đo được, dung sai, độ cứng, tỉ lệ phế phẩm, chi phí...). Số phải hợp lí, tự khớp nhau, và học sinh phải đọc, so sánh hoặc tính từ các số đó mới trả lời được ý đã giao. Ghi đủ các số kèm đơn vị vào "du_lieu", và ghi vào "dung_de" học sinh dùng các số đó để làm gì ("so nhịp hai trạm để tìm trạm chậm nhất"). Số mà bỏ đi học sinh vẫn trả lời được như thường là số trang trí: KHÔNG ghi. Câu không cần số thì để trống cả hai.` : '3. Câu nào cần dữ kiện số thì ghi đủ các số kèm đơn vị vào "du_lieu" và ghi "dung_de" là dùng để làm gì; không cần thì để trống.'}
${figures.length ? `4. Hình SGK đã duyệt (ảnh gửi kèm theo nhãn):
${figures.map((f) => `   ${f}`).join('\n')}
   Giao mỗi hình cho nhiều nhất MỘT câu có ý cần quan sát hình mới trả lời được, ghi mã vào "hinh"; hình không hợp câu nào thì bỏ.
` : ''}
Trả về JSON, đủ ${slots.length} câu:
{"doi": [["DS1c", "K40", "lí do"]], "trung": [["NLC2", "DS1c", "lí do"]], "ngo": [["TL1b", "lí do"]], "cau": [{"id": "NLC1", "boi_canh": "...", "du_lieu": "", "dung_de": ""${figures.length ? ', "hinh": ""' : ''}}]}`;
}

/** Lập bảng ý: tách ý, loại trùng, bổ sung một lượt nếu thiếu, xếp vào ma trận, rồi thêm bối cảnh và số liệu. */
export async function buildIdeaTable(config: ExamConfig, apiKey: string | undefined, cauList: CauItem[], chuDeList: ChuDeItem[], revision: number,
  onProgress?: (step: number, message: string) => void): Promise<IdeaTable> {
  const key = resolveApiKey(apiKey);
  if (!key) throw new Error('Chưa có mã Gemini API Key. Bấm “Cấu hình AI” ở đầu trang để dán mã.');
  const slots = examSlots(cauList), groups = ideaGroups(cauList, chuDeList), docs = sourceDocs(config);
  const total = groups.reduce((n, g) => n + g.units.length, 0);
  const subject = subjectOf(config), grade = String(config.grade);
  // Hai lượt này quyết định cả đề nên cho mô hình tốt thêm thời gian suy nghĩ
  const call = async (parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>, checker?: string) => {
    const { data, usedModel } = await fetchGeminiWithFallback({ contents: [{ parts }] }, key,
      { responseMimeType: 'application/json', maxOutputTokens: 65536, models: checker ? REVIEW_MODELS : DRAFT_MODELS, avoid: checker, thinking: 'high' });
    return { json: safeJsonParse(extractTextFromGeminiResponse(data)), model: usedModel };
  };
  try {
    onProgress?.(2, `Đang tách bài học thành các ý riêng cho ${total} chỗ hỏi...`);
    const { text: reference, parts } = await referenceOf(config);
    const ask = (wanted: IdeaGroup[], have: Idea[]) => call([{ text: ideaPrompt({ subject, grade, textbook: config.textbook, reference, groups: wanted, have }) }, ...parts]);
    const first = await ask(groups, []);
    let ideas = dropRepeats(readIdeas(first.json, groups, docs));
    if (!ideas.length) throw new Error('AI chưa tách được ý nào từ tài liệu. Hãy bấm lập lại, hoặc kiểm tra nội dung bài học đã dán');
    const short = groups.map((g) => ({ ...g, units: g.units.slice(ideas.filter((i) => i.group === g.id).length) })).filter((g) => g.units.length);
    if (short.length) {
      onProgress?.(3, `Còn thiếu ${short.reduce((n, g) => n + g.units.length, 0)} ý sau khi loại ý trùng, đang tìm thêm...`);
      try { ideas = dropRepeats([...ideas, ...readIdeas((await ask(short, ideas)).json, groups, docs, ideas.length + 1000)]); } catch (error) { console.warn('Chưa bổ sung được ý:', error); }
    }
    ideas = ideas.map((i, n) => ({ ...i, id: `K${n + 1}` }));
    const table: IdeaTable = { revision, ideas, units: placeIdeas(ideas, groups), frames: {}, clash: {}, model: first.model };
    onProgress?.(3, 'Đã xếp mỗi ý vào một vị trí. Đang thêm bối cảnh, số liệu và soát ý trùng...');
    const figures = config.figures ?? [];
    let framed = table;
    try {
      const { json } = await call([{ text: framePrompt({ subject, grade, setting: settingOf(subject, grade), technology: technologyOf(config), table, groups, slots, figures: figures.map(figureLine) }) }, ...figures.flatMap(figureParts)]);
      framed = applyFrames(table, json, slots, groups, figures.map((f) => f.id));
    } catch (error) {
      if (/API key not valid/i.test(error instanceof Error ? error.message : '')) throw error;
      console.warn('Chưa thêm được bối cảnh:', error);
    }
    onProgress?.(3, 'Đang soát chuyên môn cả bảng ý: tên gọi, trình tự công nghệ, chỗ trái với bài...');
    const lesson = docs.filter(hasText).map((d) => d.content).join('\n');
    let checked: unknown;
    try { checked = (await call([{ text: auditPrompt({ subject, grade, textbook: config.textbook, reference, table: framed, slots }) }, ...parts], first.model)).json; }
    catch (error) { console.warn('Chưa soát được bảng ý bằng AI:', error); }
    return { ...applyAudit(framed, checked, slots, lesson, technologyOf(config)), audited: Array.isArray((checked as { loi?: unknown } | undefined)?.loi) };
  } catch (error) {
    throw new Error(translateErrorToVietnamese(error instanceof Error ? error.message : String(error)));
  }
}

/** Trước khi viết lại một câu: chỗ bị báo trùng (mà không phải do viết lệch ý) thì đổi sang ý dự phòng. `fresh`: giáo viên bấm Đổi câu, muốn hỏi điều khác. */
export function retarget(table: IdeaTable, slot: ExamSlot, issues: ReviewIssue[], groups: IdeaGroup[], fresh = false): IdeaTable {
  const units = unitsOf([slot]);
  const wanted = units.filter((u) => issues.some((i) => i.kind === 'duplicate' && !i.drift && (i.part ?? '') === u.y));
  return (wanted.length || !fresh || units.length > 1 ? wanted : units).reduce((t, u) => {
    const spare = spareIdeas(t, u.key, groups).find((i) => !i.out);
    return spare ? swapIdea(t, u.key, spare.id) : t;
  }, table);
}
/** Lấy các ý của riêng một câu từ bảng đã thử sang bảng đang dùng, khi câu viết lại được nhận. */
export const adoptSlot = (table: IdeaTable, trial: IdeaTable, slot: ExamSlot): IdeaTable =>
  unitsOf([slot]).reduce((t, u) => (trial.units[u.key] && trial.units[u.key] !== t.units[u.key] ? swapIdea(t, u.key, trial.units[u.key]) : t), table);
