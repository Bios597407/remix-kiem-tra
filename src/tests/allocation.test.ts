/* Chạy: bun run test. Quy luật chia ma trận lấy từ file mẫu RÚT GỌN của giáo viên. */
import assert from 'node:assert/strict';
import { PRESETS, generateCauAllocation } from '../utils/cv7991Engine';
import { runCv7991Audit } from '../utils/cv7991Audit';
import { bindToSlot, examPlanError, examSlots, planPrompt } from '../utils/examPlan';
import { essayReleaseError } from '../utils/essayAssessment';
import { SAMPLE_CHUDE_LIST, SAMPLE_QUESTIONS_CV7991 } from '../data/sampleExamCv7991';
import type { CauItem, ChuDeItem, CognitiveLevel, QuestionItem } from '../types/exam';

const L: CognitiveLevel[] = ['Biet', 'Hieu', 'VanDung'];
const topics = (weights: number[], levels: (i: number) => CognitiveLevel[] = () => L): ChuDeItem[] => [{
  id: 'CD', ten: 'Chương', noiDung: weights.map((trongSo, i) => ({
    id: `ND${i + 1}`, ten: `Bài ${i + 1}`, trongSo,
    yccd: levels(i).map((mucToiDa, k) => ({ ma: `ND${i + 1}.${k + 1}`, noiDung: `${mucToiDa} ${i + 1}`, mucToiDa })),
  })),
}];
const plan = (t: ChuDeItem[], preset = '3-4-3') => generateCauAllocation(t, PRESETS[preset].luat).cauList;
const pts = (l: CauItem[]) => Math.round(l.reduce((s, c) => s + c.diem, 0) * 100) / 100;
const perUnit = (l: CauItem[], n: number) => Array.from({ length: n }, (_, i) => pts(l.filter((c) => c.noiDungId === `ND${i + 1}`)));
const count = (l: CauItem[], dang: string) => L.map((m) => l.filter((c) => c.dang === dang && c.muc === m).length).join('/');

const tests: Record<string, () => void> = {
  'ba bài cùng số tiết: chênh nhau không quá 0,5 điểm (trước đây 62,5% – 30% – 7,5%)'() {
    const p = perUnit(plan(topics([1, 1, 1])), 3);
    assert.ok(Math.max(...p) - Math.min(...p) <= 0.5, p.join(' / '));
  },
  'điểm theo số tiết: 2 – 1 – 1 tiết được khoảng 5 – 2,5 – 2,5 điểm'() {
    const p = perUnit(plan(topics([2, 1, 1])), 3);
    [5, 2.5, 2.5].forEach((t, i) => assert.ok(Math.abs(p[i] - t) <= 0.25, p.join(' / ')));
  },
  'bài thiếu YCCĐ Vận dụng: vẫn cân điểm và không bị giao câu Vận dụng'() {
    const l = plan(topics([1, 1, 1], (i) => (i === 2 ? ['Biet', 'Hieu'] : L)));
    const p = perUnit(l, 3);
    assert.ok(Math.max(...p) - Math.min(...p) <= 0.5, p.join(' / '));
    assert.equal(l.filter((c) => c.noiDungId === 'ND3' && c.muc === 'VanDung').length, 0);
  },
  'cấu trúc 3-4-3 đúng file mẫu: nhiều lựa chọn 6/4/2, ý Đúng – Sai 6/6/4, tự luận 1/1/2, điểm 4 – 3 – 3'() {
    const l = plan(topics([1, 1, 1]));
    assert.equal(count(l, 'NLC'), '6/4/2');
    assert.equal(count(l, 'DS'), '6/6/4');
    assert.equal(count(l, 'TL'), '1/1/2');
    assert.deepEqual(L.map((m) => pts(l.filter((c) => c.muc === m))), [4, 3, 3]);
    const split = l.filter((c) => c.dang === 'TL' && c.y);
    assert.deepEqual(split.map((c) => [c.y, c.muc, c.diem]), [['a', 'Hieu', 0.5], ['b', 'VanDung', 0.5]]);
    assert.equal(new Set(split.map((c) => c.cauSo)).size, 1);
  },
  'mọi cấu trúc: câu Đúng – Sai nào cũng trộn mức, từ dễ đến khó, đủ 10 điểm và đúng tỉ lệ mức'() {
    for (const [name, { luat }] of Object.entries(PRESETS)) {
      const l = plan(topics([1, 2, 1, 1]), name);
      examSlots(l).filter((s) => s.type === 'DS').forEach((s) => {
        const order = s.items.map((c) => L.indexOf(c.muc));
        assert.ok(new Set(order).size > 1, `${name} ${s.key} chỉ một mức`);
        assert.deepEqual(order, [...order].sort(), `${name} ${s.key}`);
      });
      assert.deepEqual(L.map((m) => pts(l.filter((c) => c.muc === m))), [luat.bietTarget, luat.hieuTarget, luat.vanDungTarget], name);
      const errors = runCv7991Audit(topics([1, 2, 1, 1]), l, luat, { grade: '11', subject: 'Công nghệ' }).checks.filter((c) => !c.passed && c.type === 'ERROR');
      assert.deepEqual(errors.map((c) => c.id), [], name);
    }
  },
  'như file mẫu: ba bài thì Đúng – Sai Câu 1–3 mỗi câu một bài, Câu 4 ghép ý a của bài trước với ý b, c, d của bài sau'() {
    for (const t of [topics([1, 1, 1]), topics([2, 1, 1]), topics([1, 1, 2]), topics([1, 2, 3]), topics([1, 1]), topics([1, 1, 1], (i) => (i === 2 ? ['Biet', 'Hieu'] : L))]) {
      const l = plan(t), n = t[0].noiDung.length;
      const ds = examSlots(l).filter((s) => s.type === 'DS');
      const unit = (c: CauItem) => Number(c.noiDungId.slice(2));
      assert.deepEqual(ds.map((s) => new Set(s.items.map(unit)).size), [1, 1, 1, 2]);
      const [a, ...rest] = ds[3].items;
      assert.equal(new Set(rest.map(unit)).size, 1);
      assert.ok(unit(a) < unit(rest[0]), 'ý a ở bài đứng trước');
      assert.deepEqual(ds[3].items.map((c) => c.muc), ['Biet', 'Hieu', 'VanDung', 'VanDung']);
      assert.equal(count(l, 'DS'), '6/6/4');
      assert.deepEqual(L.map((m) => pts(l.filter((c) => c.muc === m))), [4, 3, 3]);
      const w = t[0].noiDung.map((x) => x.trongSo), sum = w.reduce((x, y) => x + y, 0);
      perUnit(l, n).forEach((x, i) => assert.ok(Math.abs(x - (10 * w[i]) / sum) <= 0.5, perUnit(l, n).join(' / ')));
      assert.deepEqual(new Set(ds.flatMap((s) => s.items.map(unit))).size, n, 'bài nào cũng có ý Đúng – Sai');
    }
  },
  'từ bốn bài trở lên, một bài, hoặc cấu trúc khác mẫu: mỗi câu Đúng – Sai vẫn một bài'() {
    for (const l of [plan(topics([1])), plan(topics([1, 1, 1, 1])), plan(topics([1, 1, 1, 1, 1, 1])), plan(topics([1, 1, 1]), '3-2-2-3')])
      examSlots(l).filter((s) => s.type === 'DS').forEach((s) => assert.equal(new Set(s.items.map((c) => c.noiDungId)).size, 1));
  },
  'câu ghép hai bài: đề ghi đủ hai bài, khớp ma trận, và đề lưu từ trước vẫn mở được'() {
    const t = topics([1, 1, 1]); const l = plan(t);
    const slot = examSlots(l).find((s) => s.key === 'DS4')!;
    const q = { id: 'x', part: 'part2', type: 'true_false_group', level: '', topic: '', question: 'X', score: 1, correctAnswer: '', explanation: '',
      subItems: 'abcd'.split('').map((y) => ({ id: y, label: y, statement: y, isCorrect: true })) } as any as QuestionItem;
    const names = [...new Set(slot.items.map((c) => c.noiDungId.replace('ND', 'Bài ')))];
    const bound = bindToSlot(q, slot, t);
    assert.equal(bound.topic, names.join('; '));
    const only = l.filter((c) => c.dang === 'DS' && c.cauSo === 4);
    assert.equal(examPlanError([bound], only, t), undefined);
    assert.equal(examPlanError([{ ...bound, topic: names[0] }], only, t), undefined);
    assert.match(examPlanError([{ ...bound, topic: 'Bài 99' }], only, t)!, /sai nội dung/);
    assert.match(planPrompt([slot], l, t), /hai bài/);
  },
  'số câu đi liên tục theo thứ tự bài, trong bài từ Biết đến Vận dụng (như mẫu)'() {
    const l = plan(topics([1, 1, 1])).filter((c) => c.dang === 'NLC');
    assert.deepEqual(l.map((c) => c.cauSo), Array.from({ length: 12 }, (_, i) => i + 1));
    const key = l.map((c) => Number(c.noiDungId.slice(2)) * 10 + L.indexOf(c.muc));
    assert.deepEqual(key, [...key].sort((a, b) => a - b));
  },
  'bài nào cũng có câu nhiều lựa chọn mức Biết khi số tiết bằng nhau'() {
    const l = plan(topics([1, 1, 1], (i) => (i === 2 ? ['Biet', 'Hieu'] : L)));
    ['ND1', 'ND2', 'ND3'].forEach((id) => assert.ok(l.some((c) => c.noiDungId === id && c.dang === 'NLC' && c.muc === 'Biet'), id));
  },
  'dạng câu trải đều: ba bài bằng tiết thì bài nào cũng có Đúng – Sai và tự luận, kể cả khi một bài thiếu Vận dụng'() {
    [() => L, (i: number): CognitiveLevel[] => (i === 2 ? ['Biet', 'Hieu'] : L)].forEach((levels) => {
      const l = plan(topics([1, 1, 1], levels));
      ['ND1', 'ND2', 'ND3'].forEach((id) => ['DS', 'TL'].forEach((dang) =>
        assert.ok(l.some((c) => c.noiDungId === id && c.dang === dang), `${id} thiếu ${dang}`)));
    });
  },
  'câu ở mức nào gắn YCCĐ đúng mức đó khi có'() {
    const t = topics([1, 1, 1]);
    const level = new Map(t[0].noiDung.flatMap((n) => n.yccd.map((y) => [y.ma, y.mucToiDa] as const)));
    plan(t).forEach((c) => assert.equal(level.get(c.maYCCD[0]), c.muc, c.id));
  },
  'không bài nào bị bỏ trống khi đủ câu (12 bài)'() {
    assert.ok(perUnit(plan(topics(Array(12).fill(1))), 12).every((x) => x > 0));
  },
  'đề mẫu trong app đi đúng thứ tự vị trí của ma trận (đổi cách chia thì phải sắp lại đề mẫu)'() {
    const slots = examSlots(plan(SAMPLE_CHUDE_LIST));
    assert.equal(slots.map((s) => s.items[0].noiDungId.slice(3) + s.items.map((c) => c.muc[0]).join('')).join(' '),
      '1B 1B 1B 1H 1H 2V 3B 3B 3B 3H 3H 4V 1BBHH 2BHVV 4BBHV 4BHHV 2HV 3B 4V');
    const q = slots.map((s, i) => bindToSlot(SAMPLE_QUESTIONS_CV7991[i], s, SAMPLE_CHUDE_LIST));
    assert.equal(q.length, SAMPLE_QUESTIONS_CV7991.length);
  },
  'cùng dữ liệu cho cùng một ma trận'() {
    assert.deepEqual(plan(topics([3, 2, 1])), plan(topics([3, 2, 1])));
  },
  'tự luận vừa có câu nguyên vừa có câu chia ý: đề gắn được vào ma trận và được phép xuất'() {
    const t = topics([1, 1, 1]);
    const l = plan(t);
    const make = (key: string, items: CauItem[]): QuestionItem => {
      const base = { id: key, part: 'part1', type: 'mcq_single', level: '', topic: '', question: `Câu ${key}`, score: 0, correctAnswer: 'A', explanation: '' } as QuestionItem;
      if (key.startsWith('NLC')) return { ...base, options: ['một', 'hai', 'ba', 'bốn'] };
      if (key.startsWith('DS')) return { ...base, subItems: 'abcd'.split('').map((y) => ({ id: y, label: y as 'a', statement: `ý ${y}`, isCorrect: true })) };
      return items[0].y
        ? { ...base, essayParts: items.map((c) => ({ positionId: c.id, question: `hỏi ${c.y}`, answer: `đáp ${c.y}` })) }
        : { ...base, rubric: [{ step: '1', point: 0.5, detail: 'một' }, { step: '2', point: 0.5, detail: 'hai' }] };
    };
    const slots = examSlots(l);
    const q = slots.map((s) => bindToSlot(make(s.key, s.items), s, t));
    assert.equal(examPlanError(q, l, t), undefined);
    assert.equal(essayReleaseError(q, l), undefined);
    assert.equal(q.reduce((s, x) => s + x.score, 0), 10);
    const bad = q.map((x) => (x.essayParts ? { ...x, essayParts: undefined } : x));
    assert.ok(essayReleaseError(bad, l), 'thiếu ý phải bị chặn');
  },
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try { run(); console.log('✓', name); } catch (e) { failed++; console.log('✗', name, '\n   ', String((e as Error).message).split('\n').slice(0, 3).join(' | ')); }
}
console.log(`${Object.keys(tests).length - failed}/${Object.keys(tests).length} đạt`);
if (failed) process.exitCode = 1;
