/* Bảng ý kiến thức: mỗi ý một vị trí, ý trùng bị loại, app tự chia điểm hướng dẫn chấm. Lỗi mẫu lấy từ đề Gemini thật chiều 25/12/2026. */
import assert from 'node:assert/strict';
import { applyAudit, auditPrompt, fixAll, editFrame, editIdea, applyFrames, dropRepeats, ideaDrift, ideaGroups, placeIdeas, readIdeas, spareIdeas, retarget, swapIdea, tableEvidence, tableGaps, tableOutline, unitsOf, usesIdeaTable, type Idea, type IdeaTable } from '../services/ideaTable';
import { repairKeys } from '../services/examReview';
import { missingData, outlineBlock, truthFault } from '../services/examOutline';
import { allotMarks } from '../utils/essayAssessment';
import { styleFaults } from '../utils/examQuality';
import { examSlots } from '../utils/examPlan';
import type { CauItem, ChuDeItem, QuestionItem } from '../types/exam';

const chuDe = [{ id: 'CD1', ten: 'Chương IV', noiDung: [
  { id: 'ND1', ten: 'Bài 11', trongSo: 1, yccd: [{ ma: 'Y1', noiDung: 'Nêu được các bước', mucToiDa: 'Biet' }, { ma: 'Y2', noiDung: 'Giải thích được yêu cầu', mucToiDa: 'Hieu' }] },
  { id: 'ND2', ten: 'Bài 12', trongSo: 1, yccd: [{ ma: 'Y3', noiDung: 'Phân biệt được dây chuyền', mucToiDa: 'Hieu' }] },
] }] as any as ChuDeItem[];
const cau = (id: string, dang: string, cauSo: number, muc: string, noiDungId: string, y?: string, diem = 0.25) => ({ id, dang, cauSo, muc, noiDungId, y, diem, maYCCD: [] }) as any as CauItem;
const plan = [
  cau('NLC1', 'NLC', 1, 'Biet', 'ND1'), cau('NLC2', 'NLC', 2, 'Hieu', 'ND2'),
  cau('DS1_a', 'DS', 1, 'Biet', 'ND1', 'a'), cau('DS1_b', 'DS', 1, 'Biet', 'ND1', 'b'), cau('DS1_c', 'DS', 1, 'Hieu', 'ND1', 'c'), cau('DS1_d', 'DS', 1, 'Hieu', 'ND1', 'd'),
  cau('TL1_a', 'TL', 1, 'Hieu', 'ND2', 'a', 0.5), cau('TL1_b', 'TL', 1, 'Hieu', 'ND2', 'b', 0.5), cau('TL2', 'TL', 2, 'Hieu', 'ND2', undefined, 1),
];
const slots = examSlots(plan), groups = ideaGroups(plan, chuDe);
const idea = (id: string, group: string, text: string, more: Partial<Idea> = {}): Idea => ({ id, group, text, quote: '', root: text, forms: ['NLC', 'DS', 'TL'], yc: '', source: 'sgk', ...more });
const table = (ideas: Idea[]): IdeaTable => ({ revision: 1, ideas, units: placeIdeas(ideas, groups), frames: {}, clash: {} });
const full = [
  idea('K1', 'G1', 'Chế tạo phôi là bước đầu'), idea('K2', 'G1', 'Đúc thuộc nhóm tạo phôi'), idea('K3', 'G1', 'Sơn chống gỉ bảo vệ bề mặt'), idea('K4', 'G1', 'Đóng gói sau kiểm tra'),
  idea('K5', 'G2', 'Ram sau tôi để giảm giòn'), idea('K6', 'G2', 'Lắp lẫn cần dung sai chặt'),
  idea('K7', 'G3', 'Cam cơ khí khó đổi sản phẩm', { forms: ['NLC'] }), idea('K8', 'G3', 'Robot hỗ trợ khác robot chức năng', { forms: ['TL'] }), idea('K9', 'G3', 'Nhịp dây chuyền do trạm chậm nhất quyết định', { forms: ['TL'] }), idea('K10', 'G3', 'Kho trung gian giữ dây chuyền chạy khi một trạm dừng'),
];

const tests: Record<string, () => void> = {
  'soát bảng ý: lỗi vào đúng ô, bấm sửa thì thay đúng chỗ và hết báo đỏ; ý bịa vị trí thì bỏ'() {
    const lesson = 'Kĩ thuật số là công nghệ cốt lõi trong dây chuyền sản xuất. Yếu tố chính của kĩ thuật số: dữ liệu lớn.';
    const base = { ...table(full), frames: { DS1: { context: 'Trục khuỷu tiện đạt dung sai 0,015 mm sau đó đem tôi và ram', data: '55 HRC', figure: '' }, NLC1: { context: 'Xưởng rèn', data: '', figure: '' } } };
    const wrong = { ...base, ideas: base.ideas.map((i) => (i.id === base.units.TL2 ? { ...i, text: 'Dữ liệu lớn là yếu tố cốt lõi của công nghệ số' } : i)) };
    const t = applyAudit(wrong, { loi: [
      { o: '(DS1c)', cho: 'y', loai: 'trinh_tu', vi_sao: 'thiếu bước mài.', sua: 'Ram ngay sau khi tôi rồi mài tinh' },
      { o: 'NLC1', cho: 'boi_canh', loai: 'mau_thuan', vi_sao: 'xưởng rèn không hợp', sua: 'Xưởng đúc gang' },
      { o: 'NLC9', cho: 'y', vi_sao: 'không có câu này', sua: 'x' }, { o: 'DS1a', cho: 'y', vi_sao: '', sua: 'x' }, null] }, slots, lesson, true);
    assert.deepEqual(Object.keys(t.faults!).sort(), ['DS1#', 'DS1c', 'NLC1#', 'TL2']);
    assert.match(t.faults!.DS1c[0].text, /^Sai trình tự công nghệ: thiếu bước mài\.$/);
    assert.match(t.faults!['DS1#'][0].text, /biến dạng/);
    assert.match(t.faults!.TL2[0].text, /cốt lõi/);
    const done = fixAll(t, groups);
    assert.deepEqual(Object.keys(done.faults!).sort(), ['DS1#', 'TL2']);
    assert.equal(done.frames.NLC1.context, 'Xưởng đúc gang');
    assert.equal(done.ideas.find((i) => i.id === done.units.DS1c)!.text, 'Ram ngay sau khi tôi rồi mài tinh');
    assert.deepEqual(Object.keys(editIdea(editFrame(done, 'DS1', { context: 'Trục bơm' }), 'TL2', 'Dữ liệu lớn là yếu tố chính', groups).faults!), []);
    assert.deepEqual(Object.keys(applyAudit(wrong, 'hỏng', slots, lesson, true).faults!).sort(), ['DS1#', 'TL2'], 'AI không chạy thì mã vẫn dò được');
    assert.ok(auditPrompt({ subject: 'Công nghệ', grade: '11', textbook: 'KNTT', reference: '', table: wrong, slots }).includes('(TL2) Dữ liệu lớn là yếu tố cốt lõi'));
  },
  'nhiệt luyện trước gia công tinh là đúng: AI bắt lỗi oan thì bỏ qua, ngược lại thì vẫn báo'() {
    const at = (idea: string) => { const t = table(full); return applyAudit({ ...t, ideas: t.ideas.map((i) => (i.id === t.units.TL1b ? { ...i, text: idea } : i)) }, { loi: [{ o: 'TL1b', cho: 'y', loai: 'trinh_tu', vi_sao: 'nhiệt luyện là bước 3', sua: 'x' }] }, slots, '', true).faults!.TL1b; };
    assert.equal(at('Chi tiết cần độ chính xác cao và độ cứng bề mặt thì cần nhiệt luyện trước khi gia công tinh.'), undefined);
    assert.equal(at('Chi tiết cần độ cứng thì gia công tinh trước khi nhiệt luyện.')?.length, 1);
  },
  'nhóm theo bài và mức, đếm đủ chỗ cần ý kể cả từng ý Đúng – Sai và từng ý tự luận'() {
    assert.deepEqual(groups.map((g) => [g.id, g.lesson, g.level, g.units.map((u) => u.key).join()]), [
      ['G1', 'Bài 11', 'Biet', 'NLC1,DS1a,DS1b'], ['G2', 'Bài 11', 'Hieu', 'DS1c,DS1d'], ['G3', 'Bài 12', 'Hieu', 'NLC2,TL1a,TL1b,TL2']]);
    assert.equal(unitsOf(slots).length, 9);
  },
  'mỗi ý chỉ vào đúng một vị trí, đúng bài đúng mức, ưu tiên đúng dạng câu'() {
    const t = table(full);
    assert.equal(Object.keys(t.units).length, 9);
    assert.equal(new Set(Object.values(t.units)).size, 9);
    groups.forEach((g) => g.units.forEach((u) => assert.equal(t.ideas.find((i) => i.id === t.units[u.key])!.group, g.id)));
    assert.equal(t.units.NLC2, 'K7');
    assert.deepEqual(spareIdeas(t, 'NLC1', groups).map((i) => i.id), ['K1', 'K2', 'K3', 'K4'].filter((k) => !Object.values(t.units).includes(k)));
  },
  'thiếu ý thì để trống và nói rõ, không dùng lại ý cũ'() {
    const t = table(full.filter((i) => i.group !== 'G2'));
    assert.deepEqual(tableGaps(t, groups).map((g) => [g.lesson, g.units]), [['Bài 11', ['DS1c', 'DS1d']]]);
    assert.ok(!t.units.DS1c);
  },
  'ý trùng gốc, trùng câu chữ hoặc trùng đoạn trích bị loại'() {
    const kept = dropRepeats([
      idea('K1', 'G3', 'Dây chuyền tự động mềm dễ thay đổi mẫu mã', { root: 'độ linh hoạt cứng – mềm', quote: 'thay đổi được chương trình điều khiển nên linh hoạt khi đổi sản phẩm' }),
      idea('K2', 'G3', 'Cơ cấu cam phải chế tạo lại', { root: 'Độ linh hoạt: cứng, mềm' }),
      idea('K3', 'G3', 'Dây chuyền tự động cứng khó thay đổi mẫu mã', { root: 'x' }),
      idea('K4', 'G2', 'Lập trình lại máy tính', { root: 'y', quote: 'thay đổi được chương trình điều khiển nên linh hoạt khi đổi sản phẩm.' }),
      idea('K5', 'G2', 'Robot hỗ trợ chuyển phôi', { root: 'z' }),
    ]);
    assert.deepEqual(kept.map((i) => i.id), ['K1', 'K5']);
  },
  'đọc ý AI trả về: dò đoạn trích trong tài liệu, ý bịa trích dẫn bị đánh dấu'() {
    const doc = { id: 'd', name: 'SGK', content: `${'chữ '.repeat(90)}\nChế tạo phôi là bước đầu tiên của quá trình sản xuất cơ khí.` } as any;
    const got = readIdeas({ y: [
      { nhom: 'G1', y: 'Phôi có trước', goc: 'phôi', trich: 'Chế tạo phôi là bước đầu tiên của quá trình sản xuất', hop: ['NLC', 'XX'] },
      { nhom: 'g1', y: 'Bịa', goc: 'bịa', trich: 'một đoạn hoàn toàn không hề có trong sách này' },
      { nhom: 'G2', y: 'Ram sau tôi', goc: 'ram', mo_rong: true }, { nhom: 'G9', y: 'lạc nhóm' }, { nhom: 'G1', y: '' }, 'hỏng'] }, groups, [doc], 5);
    assert.deepEqual(got.map((i) => [i.id, i.group, i.source, i.forms.join()]), [['K5', 'G1', 'sgk', 'NLC'], ['K6', 'G1', 'không thấy', ''], ['K7', 'G2', 'mở rộng', '']]);
    assert.equal(readIdeas({ y: [{ nhom: 'G1', y: 'a b c', trich: 'x y z t' }] }, groups, [], 1)[0].source, 'chưa dò');
  },
  'bối cảnh và số liệu gắn theo câu; ý trùng đổi theo ý dự phòng AI chọn; đổi không hợp lệ thì bỏ; hết ý thì báo'() {
    const t = table(full);
    const spare = spareIdeas(t, 'NLC1', groups)[0].id, old = t.units.DS1a;
    const next = applyFrames(t, { doi: [['DS1a', spare, 'cùng hỏi phôi'], ['NLC2', spare], ['TL2', 'K99'], ['ZZ', 'K1']],
      cau: [{ id: 'DS1', boi_canh: 'xưởng bánh răng', du_lieu: '300 chiếc, 42 HRC', dung_de: 'so độ cứng' }, { id: 'NLC2', boi_canh: 'nhà máy số', du_lieu: '50 km, trễ 10 ms' }, { id: 'XX' }], ngo: [['DS1c', 'còn tuỳ vật liệu']], trung: [['NLC2', 'TL1b', 'cùng nói cam'], ['DS1a', 'DS1a'], ['ZZ', 'NLC1']] }, slots, groups);
    assert.deepEqual(next.frames.DS1, { context: 'xưởng bánh răng', data: '300 chiếc, 42 HRC', use: 'so độ cứng', figure: '' });
    assert.equal(next.frames.NLC2.data, '', 'số liệu không dùng vào việc gì thì bỏ');
    assert.equal(next.units.NLC2, t.units.NLC2);
    assert.equal(next.units.DS1a, spare);
    assert.notEqual(old, spare);
    assert.equal(new Set(Object.values(next.units)).size, 9);
    assert.match(next.clash.TL1b, /Câu 2 phần nhiều lựa chọn.*cùng nói cam/);
    assert.match(next.clash.DS1c, /tuỳ vật liệu/);
    assert.deepEqual(Object.keys(next.clash).sort(), ['DS1c', 'NLC1', 'TL1b'].filter((k) => next.clash[k]).sort());
  },
  'ý khẳng định quá tay (bắt buộc, tối ưu nhất) chỉ dùng khi hết ý khác'() {
    const t = table([idea('K0', 'G2', 'Bề mặt bóng thì bắt buộc phải mài'), ...full]);
    assert.ok(!Object.values(t.units).includes('K0'));
  },
  'giáo viên đổi ý của câu một ý thì bỏ bối cảnh, số liệu của ý cũ; câu nhiều ý giữ tình huống chung'() {
    const f = { context: 'x', data: '1; 2', use: 'y', figure: '' };
    const t = { ...table(full), frames: { NLC1: f, DS1: f } }, spare = spareIdeas(t, 'NLC1', groups)[0].id;
    assert.equal(swapIdea(t, 'NLC1', spare).frames.NLC1, undefined);
    assert.deepEqual(swapIdea(t, 'DS1a', spare).frames.DS1, f);
  },
  'đổi ý bằng tay: ý đang ở chỗ khác thì hai chỗ hoán đổi, không bao giờ một ý hai chỗ'() {
    const t = table(full), a = t.units.NLC1, b = t.units.DS1a;
    const s = swapIdea(t, 'NLC1', b);
    assert.deepEqual([s.units.NLC1, s.units.DS1a], [b, a]);
  },
  'bảng ý thành dàn ý cho từng câu, kèm đoạn SGK; câu khác chỉ thấy tên ý'() {
    const t = { ...table(full.map((i) => (i.id === 'K7' ? { ...i, quote: 'cơ cấu cam' } : i))), frames: { NLC2: { context: 'xưởng lon', data: 'nhịp 2 giây; 400 lon', use: 'tính nhịp', figure: '' } } };
    const o = tableOutline(t, slots);
    assert.equal(o.get('NLC2')!.focus, 'Cam cơ khí khó đổi sản phẩm');
    assert.deepEqual(Object.keys(o.get('DS1')!.parts), ['a', 'b', 'c', 'd']);
    assert.deepEqual(Object.keys(o.get('TL1')!.parts), ['a', 'b']);
    const block = outlineBlock(o, slots.filter((s) => s.key === 'NLC2'));
    assert.match(block, /cơ cấu cam/);
    assert.match(block, /tính nhịp/);
    assert.match(outlineBlock(o, slots.filter((s) => s.key === 'DS1')), /NLC2: Cam cơ khí khó đổi sản phẩm\n/);
  },
  'câu viết ra bỏ mất số liệu đã chốt thì bị bắt'() {
    const item = { focus: 'x', context: '', data: 'Sản lượng 5 000 chiếc; nhịp 42 giây; phế phẩm 1,5%', figure: '', parts: {} };
    assert.match(missingData(item, { question: 'Xưởng làm nhiều chiếc.' } as any)!, /5 000/);
    assert.equal(missingData(item, { question: 'Xưởng làm 5.000 chiếc, nhịp 42 giây, phế phẩm 1.5%.' } as any), undefined);
    assert.equal(missingData({ ...item, data: '' }, { question: 'x' } as any), undefined);
  },
  'câu trả về lệch sang ý của câu khác thì bị bắt là trùng'() {
    const t = table(full), r = ideaDrift({ hoi: { NLC1: t.units.DS1a, DS1b: t.units.DS1b, DS1c: 'khác', TL2: t.units.NLC2, ZZ: 'K1' } }, t, slots);
    assert.deepEqual(Object.keys(r).sort(), ['DS1', 'NLC1', 'TL2']);
    assert.deepEqual([r.DS1[0].severity, r.DS1[0].part, r.DS1[0].drift], ['warn', 'c', true], 'AI trả "khác" thì phải báo');
    assert.match(r.DS1[0].text, /lệch ý đã duyệt/);
    assert.deepEqual(repairKeys({ DS1: { issues: r.DS1 } as any }), ['DS1']);
    assert.match(r.NLC1[0].text, /ý a của Câu 1 phần Đúng – Sai/);
    assert.equal(r.NLC1[0].severity, 'error');
    assert.deepEqual(Object.keys(ideaDrift({ hoi: { NLC1: t.units.DS1a, TL2: t.units.NLC2 } }, t, slots, ['TL2'])), ['TL2']);
  },
  'app tự chia điểm: bốn mốc cho ý 0,5 điểm thì gộp còn hai mốc 0,25, tổng luôn khớp'() {
    const q = { part: 'part4', type: 'essay', question: 'Dữ kiện', essayParts: [
      { positionId: 'TL1_a', question: 'x', answer: '- Bản chất: đo (0,25 điểm)\n- Kích thước lỗ (0,25 điểm)\n- Độ song song (0,25 điểm)\n- Độ nhẵn (0,25 điểm)' },
      { positionId: 'TL1_b', question: 'y', answer: '', steps: ['Cơ tính cao, hàn 6 điểm (0,5 điểm)', 'Năng suất cao: 0,5 điểm'] }] } as any as QuestionItem;
    allotMarks(q, slots.find((s) => s.key === 'TL1')!);
    assert.deepEqual(q.essayParts!.map((p) => (p.answer.match(/0,25 điểm/g) ?? []).length), [2, 2]);
    assert.match(q.essayParts![0].answer, /Bản chất: đo; Kích thước lỗ \(0,25 điểm\)\n- Độ song song; Độ nhẵn \(0,25 điểm\)/);
    assert.match(q.essayParts![1].answer, /hàn 6 điểm \(0,25 điểm\)/);
    const w = { type: 'essay', question: 'x', rubric: [{ step: '1', point: 1, detail: 'Chọn mềm (0,5 điểm). Giải thích nhiều mẫu (0,5 điểm)' }, { step: '2', point: 1, detail: 'Robot hàn' }, { step: '3', point: 1, detail: 'Robot sơn' }] } as any as QuestionItem;
    allotMarks(w, slots.find((s) => s.key === 'TL2')!);
    assert.deepEqual(w.rubric!.map((r) => [r.point, r.detail]), [[0.25, 'Chọn mềm'], [0.25, 'Giải thích nhiều mẫu'], [0.25, 'Robot hàn'], [0.25, 'Robot sơn']]);
  },
  'ít mốc hơn số điểm thì không tự bịa thêm mốc, tổng vẫn khớp và bị nhắc'() {
    const w = { type: 'essay', part: 'part4', level: 'Hiểu', question: 'x', rubric: [{ step: '1', point: 1, detail: 'Một ý' }, { step: '2', point: 1, detail: 'Hai ý' }] } as any as QuestionItem;
    allotMarks(w, slots.find((s) => s.key === 'TL2')!);
    assert.deepEqual(w.rubric!.map((r) => r.point), [0.5, 0.5]);
    assert.match(styleFaults(w, { technology: true }).join(), /chưa chia/);
  },
  'mốc bên trong cộng lại khác điểm của ý thì bị bắt'() {
    const q = { type: 'essay', part: 'part4', level: 'Hiểu', question: 'x', rubric: [{ step: 'a', point: 0.5, detail: 'a) đo (0,25 điểm); kích thước (0,25 điểm); song song (0,25 điểm); nhẵn (0,25 điểm)' }] } as any as QuestionItem;
    assert.match(styleFaults(q, { technology: true }).join(), /cộng lại 1 điểm.*0,5 điểm/);
  },
  'phương án chú thích trong ngoặc làm lộ đáp án'() {
    const q = { type: 'mcq_single', part: 'part1', level: 'Vận dụng', correctAnswer: 'D', question: 'Doanh nghiệp nhận đơn hàng chốt piston bằng thép C45 với sản lượng 50.000 sản phẩm một năm, xưởng nên chọn cách tạo phôi nào cho hợp lí?', options: ['Đúc trong khuôn cát (sản xuất đơn chiếc).', 'Rèn tự do (sản xuất thủ công).', 'Hàn ghép các chi tiết rời.', 'Gia công áp lực theo loạt lớn.'] } as any as QuestionItem;
    assert.match(styleFaults(q, { technology: true }).join(), /trong ngoặc/);
    assert.deepEqual(styleFaults({ ...q, options: ['Internet vạn vật (IIoT)', 'Dữ liệu lớn (Big Data)', 'In 3D', 'Robot'] }, { technology: true }), []);
  },
  'app ấn định ý nào đúng, ý nào sai để cả phần Đúng – Sai cân bằng, câu viết khác thì bị bắt'() {
    const four = [1, 2, 3, 4].flatMap((n) => 'abcd'.split('').map((y) => cau(`DS${n}_${y}`, 'DS', n, 'Biet', 'ND1', y)));
    const s = examSlots(four), g = ideaGroups(four, chuDe), ideas = Array.from({ length: 20 }, (_, i) => idea(`K${i + 1}`, 'G1', `ý ${i} ${i * 7}`));
    for (const extra of [0, 1, 2, 3, 4, 5]) {
      const o = tableOutline({ revision: 1, ideas: [...ideas, ...ideas.slice(0, extra).map((x) => ({ ...x, id: `${x.id}0` }))], units: placeIdeas(ideas, g), frames: {}, clash: {} }, s);
      const truths = [...o.values()].map((x) => Object.values(x.truths!));
      const right = truths.flat().filter(Boolean).length;
      assert.ok(right >= 7 && right <= 9, String(right));
      truths.forEach((t) => assert.ok(new Set(t).size === 2));
      const item = o.get('DS1')!, q = (flip: boolean) => ({ type: 'true_false_group', subItems: 'abcd'.split('').map((label) => ({ label, isCorrect: item.truths![label] !== (flip && label === 'b') })) }) as any;
      assert.equal(truthFault(item, q(false)), undefined);
      assert.match(truthFault(item, q(true))!, /Ý b phải/);
      assert.match(outlineBlock(o, [s[0]]), /a (?:ĐÚNG|SAI), b (?:ĐÚNG|SAI)/);
    }
  },
  'ý đã bị loại khỏi một chỗ thì app không tự lấy lại khi viết lại câu'() {
    const t0 = table(full), spare = spareIdeas(t0, 'NLC1', groups)[0].id, old = t0.units.NLC1;
    const t1 = swapIdea(t0, 'NLC1', spare);
    assert.ok(spareIdeas(t1, 'NLC1', groups).some((i) => i.id === old), 'giáo viên vẫn chọn lại được');
    const dup = [{ kind: 'duplicate', severity: 'error', text: '', part: '' }] as any;
    assert.equal(retarget(t1, slots.find((s) => s.key === 'NLC1')!, dup, groups).units.NLC1, spare);
    assert.ok(!swapIdea(t1, 'NLC1', old).ideas.find((i) => i.id === old)!.out);
  },
  'đoạn SGK đã dò được trong bảng ý thì dùng làm căn cứ của câu'() {
    const doc = { id: 'd', name: 'SGK', content: `${'chữ '.repeat(90)}\nChế tạo phôi là bước đầu tiên của quá trình sản xuất cơ khí.` } as any;
    const t = table(full.map((i) => (i.group === 'G1' ? { ...i, quote: 'Chế tạo phôi là bước đầu tiên của quá trình' } : i)));
    assert.equal(tableEvidence(t, slots.find((s) => s.key === 'NLC1')!, [doc])!.checked, 'chữ');
    assert.equal(tableEvidence(t, slots.find((s) => s.key === 'NLC2')!, [doc]), undefined);
  },
  'Ngữ văn và tiểu học giữ cách soạn cũ'() {
    assert.ok(usesIdeaTable({ subject: 'Công nghệ', grade: '11', gradeLevel: 'high' } as any));
    assert.ok(!usesIdeaTable({ subject: 'Ngữ văn', grade: '11' } as any) && !usesIdeaTable({ subject: 'Toán', grade: '4', gradeLevel: 'primary' } as any));
  },
};
let bad = 0;
for (const [name, run] of Object.entries(tests)) {
  try { run(); console.log('ĐẠT ', name); } catch (e: any) { bad++; console.log('HỎNG', name, '\n    ', e.message); }
}
if (bad) process.exit(1);
