/*
 * Dàn ý của đề: trước khi viết câu, giao cho mỗi vị trí trong ma trận một ý kiến thức, một bối cảnh và dữ liệu riêng.
 * Nhờ vậy các cụm câu viết riêng vẫn không hỏi trùng ý và không nói sẵn đáp án của nhau.
 */
import { strayed } from '../utils/contentCheck';
import type { QuestionItem } from '../types/exam';
import { slotLabel, type ExamSlot } from '../utils/examPlan';

export interface OutlineItem { focus: string; context: string; data: string; figure: string; parts: Record<string, string>; quotes?: Record<string, string>; use?: string; truths?: Record<string, boolean> }
export type Outline = Map<string, OutlineItem>;

const WEIGHT = { NLC: 1, DS: 2, TLN: 1, TL: 2 } as const;
const CAPACITY = 9;            // đề 19 câu chia 3 cụm: mã miễn phí chỉ có ít lượt mỗi ngày nên không chia nhỏ hơn

export function batchSlots(slots: ExamSlot[]): ExamSlot[][] {
  const groups: ExamSlot[][] = [];
  let load = Infinity;
  for (const slot of slots) {
    const weight = WEIGHT[slot.type];
    if (load + weight > CAPACITY) { groups.push([]); load = 0; }
    groups[groups.length - 1].push(slot);
    load += weight;
  }
  return groups;
}

const text = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)).trim();

export function readOutline(raw: unknown, slots: ExamSlot[], figureIds: string[] = []): Outline {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw).find(Array.isArray) ?? [] : [];
  const plan: Outline = new Map();
  for (const row of list as unknown[]) {
    if (!row || typeof row !== 'object') continue;
    const o = row as Record<string, unknown>;
    const id = text(o.id ?? o.positionId).replace(/[[\]]/g, '').toUpperCase();
    if (!slots.some((s) => s.key === id) || plan.has(id)) continue;
    const y = o.y && typeof o.y === 'object' ? o.y as Record<string, unknown> : {};
    const wanted = text(o.hinh);
    const figure = figureIds.includes(wanted) && ![...plan.values()].some((x) => x.figure === wanted) ? wanted : '';     // mỗi hình cho một câu
    const item = { figure, focus: text(o.trong_tam), context: text(o.boi_canh), data: text(o.du_lieu), parts: Object.fromEntries(Object.entries(y).map(([k, v]) => [k.trim().toLowerCase().charAt(0), text(v)]).filter(([, v]) => v)) };
    if (item.focus || Object.keys(item.parts).length) plan.set(id, item);
  }
  return plan;
}

const numbersIn = (s: string) => new Set((s.replace(/(\d)[\s.,\u00a0](?=\d{3}(?!\d))/g, '$1').match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(',', '.')));
/** Số liệu đã chốt trong bảng ý mà câu viết ra bỏ mất quá nửa: học sinh không có gì để đọc, để tính. */
export function missingData(item: OutlineItem | undefined, q: QuestionItem): string | undefined {
  const want = [...numbersIn(item?.data ?? '')];
  if (want.length < 2) return undefined;
  const have = numbersIn([q.passage, q.question, ...(q.options ?? []), ...(q.subItems ?? []).map((s) => s.statement), ...(q.essayParts ?? []).map((p) => p.question)].filter(Boolean).join('\n'));
  return want.filter((n) => have.has(n)).length < want.length * 0.6 ? `Chưa đưa số liệu đã chốt vào câu (${item!.data})` : undefined;
}

/** Ý nào đúng, ý nào sai do app ấn định để cả phần Đúng – Sai cân bằng; câu viết ra khác thì phải viết lại. */
export function truthFault(item: OutlineItem | undefined, q: QuestionItem): string | undefined {
  if (!item?.truths || q.type !== 'true_false_group') return undefined;
  const off = (q.subItems ?? []).filter((s) => s.label in item.truths! && !!s.isCorrect !== item.truths![s.label]);
  return off.length ? off.map((s) => `Ý ${s.label} phải là nhận định ${item.truths![s.label] ? 'ĐÚNG' : 'SAI'}`).join('; ') : undefined;
}

/** Phần chữ của từng chỗ hỏi (cả câu, ý a) b) c) d) hay từng ý tự luận), kèm đáp án đúng. */
export function askedParts(q: QuestionItem): Record<string, string> {
  if (q.type === 'true_false_group') return Object.fromEntries((q.subItems ?? []).map((s) => [s.label, s.statement]));
  const rubric = (q.rubric ?? []).map((r) => r.detail);
  if ((q.essayParts?.length ?? 0) > 1) return Object.fromEntries(q.essayParts!.map((p, i) => ['abcd'[i], [p.question, p.answer].join('\n')]));
  const key = q.type === 'mcq_single' ? q.options?.['ABCD'.indexOf(String(q.correctAnswer).trim().toUpperCase())] : q.type === 'essay' ? '' : String(q.correctAnswer ?? '');
  return { '': [q.question, key, ...rubric, ...(q.essayParts ?? []).flatMap((p) => [p.question, p.answer])].filter(Boolean).join('\n') };
}

/** Câu viết ra hỏi sang điều khác với ý giáo viên đã duyệt. Chỉ xét khi dàn ý lập từ bảng ý đã duyệt. */
export function strayFault(plan: Outline | undefined, key: string, q: QuestionItem): string | undefined {
  const mine = plan?.get(key);
  if (!mine?.quotes) return undefined;
  const ideas = [...plan!].flatMap(([k, o]) => [...(o.focus ? [[k, '', o.focus]] : []), ...Object.entries(o.parts).map(([y, text]) => [k, y, text])]);
  const said = askedParts(q);
  return ideas.filter(([k]) => k === key).flatMap(([, y, idea]) => {
    const other = said[y] && strayed(idea, said[y], ideas.filter(([, , t]) => t !== idea).map(([, , t]) => t));
    return other ? [`${y ? `Ý ${y} v` : 'V'}iết lệch ý được giao. Phải hỏi đúng ý "${idea}", không chuyển sang "${other}"`] : [];
  }).join('; ') || undefined;
}

/** Các vị trí cùng đo một yêu cầu cần đạt (từ hai vị trí trở lên): chỗ dễ hỏi trùng nhất, phải chia khía cạnh. */
export function sharedOutcomes(slots: ExamSlot[]): string[] {
  const groups = new Map<string, string[]>();
  for (const s of slots) s.items.forEach((c, i) => {
    const key = `${c.noiDungId}|${c.muc}|${[...(c.maYCCD ?? [])].sort().join()}`;
    groups.set(key, [...(groups.get(key) ?? []), s.items.length > 1 || s.type === 'DS' ? `${s.key}${c.y ?? 'abcd'[i]}` : s.key]);
  });
  return [...groups.values()].filter((g) => g.length > 1).map((g) => g.join(', '));
}

/** Phần dàn ý gửi kèm khi viết một cụm: chi tiết cho câu cần viết, và danh sách ý đã giao cho các câu khác. */
export function outlineBlock(plan: Outline, writing: ExamSlot[]): string {
  const mine = writing.filter((s) => plan.has(s.key));
  if (!mine.length) return '';
  const locked = mine.some((s) => plan.get(s.key)!.quotes);          // dàn ý lập từ bảng ý giáo viên đã duyệt
  const basis = (item: OutlineItem) => Object.entries(item.quotes ?? {}).map(([k, v]) => `${k ? `ý ${k}: ` : ''}"${v}"`).join('; ');
  const parts = (item: OutlineItem) => Object.entries(item.parts).map(([k, v]) => `${k}) ${v}`).join('; ');
  const others = [...plan].filter(([key]) => !writing.some((s) => s.key === key));
  return `
=== DÀN Ý ĐÃ CHỐT CHO CÁC CÂU CẦN VIẾT ===
${mine.map((s) => { const o = plan.get(s.key)!; return `- ${s.key}: trọng tâm: ${o.focus || parts(o)}${o.focus && Object.keys(o.parts).length ? `. Các ý: ${parts(o)}` : ''}${o.context ? `. Bối cảnh: ${o.context}` : ''}${o.data ? `. Dữ liệu phải đưa vào câu: ${o.data}${o.use ? ` (học sinh dùng để ${o.use})` : ''}` : ''}${o.figure ? `. Dùng hình figureId "${o.figure}"` : ''}${o.truths ? `. BẮT BUỘC viết nhận định: ${Object.entries(o.truths).map(([k, v]) => `${k} ${v ? 'ĐÚNG' : 'SAI'}`).join(', ')}` : ''}${basis(o) ? `. Căn cứ trong tài liệu: ${basis(o)}` : ''}`; }).join('\n')}
${locked ? `Các ý trên đã được giáo viên duyệt. Mỗi câu, mỗi ý a) b) c) d) CHỈ hỏi đúng ý được giao: học sinh phải biết chính ý đó mới trả lời đúng. Không thay bằng ý quen thuộc hơn, không ghép thêm ý của câu khác. Ý được giao là điều học sinh phải tự nhớ ra hoặc suy ra, nên KHÔNG viết sẵn ý đó trong lời dẫn. Với Đúng – Sai, viết đúng ý nào ĐÚNG, ý nào SAI như đã ghi; nhận định sai là nói nhầm chính ý được giao theo cách học sinh hay nhầm (nhầm nguyên nhân, nhầm thiết bị, đảo quan hệ), không phải thêm chữ "không".
Với nhiều lựa chọn, ba phương án sai phải CÙNG LOẠI với phương án đúng (cùng là phương pháp, cùng là thiết bị, cùng là lí do...) và là khái niệm có thật trong chính bài học hoặc bài gần kề, đủ gần để học sinh chưa nắm chắc sẽ chọn nhầm. CẤM phương án chưa học bài cũng loại được.
` : ''}Viết đúng dàn ý trên. Dữ liệu ghi trong dàn ý phải xuất hiện trong lời dẫn và phải cần dùng tới mới trả lời được.
${others.length ? `
=== Ý ĐÃ GIAO CHO CÁC CÂU KHÁC TRONG ĐỀ (không hỏi lại, không nói sẵn trong câu dẫn, phương án hay nhận định) ===
${others.map(([key, o]) => `- ${key}: ${[o.focus, parts(o)].filter(Boolean).join('; ')}`).join('\n')}
` : ''}`;
}

export function outlinePrompt({ subject, grade, textbook, minutes, reference, positions, slots, setting, technology, figures }: {
  subject: string; grade: string; textbook: string; minutes: number; reference: string; positions: string; slots: ExamSlot[]; setting: string; technology: boolean; figures: string[];
}): string {
  const count = (type: ExamSlot['type']) => slots.filter((s) => s.type === type).length;
  const hard = slots.filter((s) => s.items.some((c) => c.muc === 'VanDung')).map(slotLabel);
  const shared = sharedOutcomes(slots);
  const dataMin = technology ? Math.max(2, Math.ceil(slots.length / 4)) : 0;
  return `Bạn là tổ trưởng chuyên môn môn ${subject} lớp ${grade}, bộ sách ${textbook}, đang lập DÀN Ý cho một đề kiểm tra ${minutes} phút. Chưa viết câu hỏi, chỉ giao việc cho từng vị trí.
${reference}

=== CÁC VỊ TRÍ CÂU TRONG MA TRẬN (${slots.length} câu) ===
${positions}

=== CÁCH GIAO Ý ===
1. Mỗi vị trí, và mỗi ý a) b) c) d) của câu Đúng – Sai, nhận MỘT ý kiến thức riêng. Không có hai chỗ nào hỏi cùng một ý, kể cả khi khác dạng câu.
2. Nhiều vị trí cùng một yêu cầu cần đạt thì chia thành các khía cạnh khác hẳn nhau của yêu cầu đó, trải đều các mục trong tài liệu, không dồn vào vài ý quen thuộc.${shared.length ? ` Các nhóm vị trí sau cùng một yêu cầu cần đạt, mỗi vị trí trong nhóm phải lấy một khía cạnh khác:
${shared.map((g) => `   · ${g}`).join('\n')}
   Vị trí mức cao cũng không dùng lại kết luận đã hỏi ở vị trí mức thấp cùng bài (ví dụ đã hỏi "loại nào linh hoạt hơn" thì câu Vận dụng phải xoay quanh điều khác: chi phí, độ ổn định, cách bố trí, thứ tự công đoạn...).` : ''}
3. Câu tự luận yêu cầu nêu, kể tên thì các tên đó không được là trọng tâm của câu nào khác. Nếu khó tránh, đổi câu tự luận sang phân tích, xử lí một tình huống cụ thể.
4. Mỗi ý phải kết luận được chắc chắn từ tài liệu hoặc kiến thức phổ thông đã học. Bỏ các ý mà đúng hay sai còn tuỳ điều kiện, tuỳ doanh nghiệp, tuỳ quan điểm.
5. Bối cảnh: ${setting}. Mỗi câu một sản phẩm hoặc nơi làm việc khác nhau, cụ thể, hợp lí về kĩ thuật.${technology ? ' Mọi câu Đúng – Sai, mọi câu mức Hiểu và Vận dụng đều phải có bối cảnh; câu mức Biết nên có bối cảnh ngắn.' : ' Môn có tính toán thì dữ kiện của bài toán được coi là bối cảnh.'}
${technology ? `6. Dữ liệu: ít nhất ${dataMin} câu (trong đó có ít nhất ${Math.min(2, count('DS'))} câu Đúng – Sai) phải có số liệu, thông số hoặc bảng nhỏ 2 đến 4 dòng để học sinh đọc, so sánh, tính đơn giản rồi mới trả lời được. Đây là số liệu giả định của tình huống, phải hợp lí với thực tế sản xuất. Ghi luôn các con số vào "du_lieu".
7. ` : '6. '}Mức độ theo đúng ma trận: Biết là nhận ra điều đã học; Hiểu là giải thích, phân biệt; Vận dụng là xử lí tình huống mới qua ít nhất hai bước suy luận.${hard.length ? ` Trong các câu có mức Vận dụng (${hard.join(', ')}), mỗi dạng câu chọn 1 đến 2 chỗ khó hơn hẳn để phân hoá học sinh giỏi; khó ở lập luận, không đánh đố câu chữ.` : ''}
${figures.length ? `
- Hình SGK đã duyệt (ảnh gửi kèm theo nhãn):
${figures.map((f) => `  ${f}`).join('\n')}
  Giao mỗi hình cho nhiều nhất MỘT vị trí có nội dung hợp với hình, ghi mã vào "hinh"; cố gắng dùng hết, hình không hợp vị trí nào thì bỏ. Câu có hình phải hỏi điều cần quan sát hình mới trả lời được.` : ''}

Trả về JSON, đủ ${slots.length} vị trí theo đúng thứ tự, mỗi mục ngắn gọn:
{"dan_y": [
 {"id": "NLC1", "trong_tam": "một ý kiến thức, dưới 25 từ", "boi_canh": "dưới 20 từ", "du_lieu": "các con số nếu có, không thì để trống"${figures.length ? ', "hinh": "mã hình nếu có"' : ''}},
 {"id": "DS1", "trong_tam": "chủ đề chung", "boi_canh": "...", "du_lieu": "...", "y": {"a": "ý riêng", "b": "ý riêng", "c": "ý riêng", "d": "ý riêng"}}
]}`;
}
