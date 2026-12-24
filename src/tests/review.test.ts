/* Thẩm định đề: máy giải mù rồi MÃ so với đáp án của đề. Mỗi lỗi cài sẵn phải bị bắt, câu đúng không bị báo oan. */
import assert from 'node:assert/strict';
import { blindSheet, findQuote, fingerprint, judge, openReview, pairIssues, readSolved } from '../services/examReview';
import type { ExamSlot } from '../utils/examPlan';
import type { QuestionItem } from '../types/exam';

const slot = (type: string, levels: string[]): ExamSlot => ({ key: `${type}1`, type, number: 1, score: 1, items: levels.map((muc, i) => ({ id: `${type}1_${i}`, noiDungId: 'ND1', dang: type, muc, diem: 0.25, maYCCD: [], ...(type === 'DS' ? { y: 'abcd'[i] } : {}) })) }) as any;
const nlc = { planId: 'NLC1', part: 'part1', type: 'mcq_single', level: 'Hiểu', question: 'Nhóm nào gồm toàn phương pháp xử lí cơ tính?', options: ['Tiện, phay', 'Sơn, mạ', 'Tôi, ram', 'Rèn, cán'], correctAnswer: 'C', explanation: 'LỜI GIẢI BÍ MẬT', score: 0.25 } as any as QuestionItem;
const ds = { planId: 'DS1', part: 'part2', type: 'true_false_group', level: 'Vận dụng', question: 'Xưởng X', score: 1, correctAnswer: '', explanation: '',
  subItems: ['a', 'b', 'c', 'd'].map((label, i) => ({ id: label, label, statement: `ý ${label}`, isCorrect: i % 2 === 0, explanation: 'BÍ MẬT Ý' })) } as any as QuestionItem;
const tln = { planId: 'TLN1', part: 'part3', type: 'short_answer', level: 'Hiểu', question: 'Tính', correctAnswer: '0,5', score: 0.5, explanation: '' } as any as QuestionItem;
const kinds = (r: { issues: { kind: string }[] }) => r.issues.map((i) => i.kind).sort();
const S = (o: object) => readSolved(o)!;
const dsLevels = ['Biet', 'Biet', 'Hieu', 'VanDung'];
const dsOk = { y: { a: true, b: false, c: true, d: false }, muc_y: { a: 'Biết', b: 'Biết', c: 'Hiểu', d: 'Vận dụng' } };

const tests: Record<string, () => void> = {
  'đề đưa cho người giải không lộ đáp án, lời giải, mức'() {
    const text = blindSheet([nlc, ds, tln]);
    for (const secret of ['BÍ MẬT', 'correctAnswer', 'isCorrect', 'Vận dụng', '0,5']) assert.ok(!text.includes(secret), secret);
    assert.ok(text.includes('C. Tôi, ram') && text.includes('d) ý d'));
  },
  'câu đúng thì không báo oan'() {
    assert.deepEqual(judge(nlc, slot('NLC', ['Hieu']), S({ dung: ['C'], muc: 'Hiểu' })).issues, []);
    assert.deepEqual(judge(ds, slot('DS', dsLevels), S(dsOk)).issues, []);
    assert.deepEqual(judge(tln, slot('TLN', ['Hieu']), S({ dap_an: '0.50', muc: 'Hiểu' })).issues, []);
  },
  'sai đáp án'() {
    const r = judge(nlc, slot('NLC', ['Hieu']), S({ dung: ['A'], muc: 'Hiểu', loi_giai: 'vì thế' }));
    assert.deepEqual(kinds(r), ['answer']);
    assert.match(r.issues[0].text, /đề ghi C.*giải lại ra A.*vì thế/s);
    assert.equal(r.issues[0].severity, 'error');
    assert.deepEqual(kinds(judge(tln, slot('TLN', ['Hieu']), S({ dap_an: '5', muc: 'Hiểu' }))), ['answer']);
  },
  'hai đáp án đúng, không đáp án nào đúng'() {
    assert.deepEqual(kinds(judge(nlc, slot('NLC', ['Hieu']), S({ dung: ['C', 'D'], muc: 'Hiểu' }))), ['multi']);
    assert.deepEqual(kinds(judge(nlc, slot('NLC', ['Hieu']), S({ dung: [], muc: 'Hiểu' }))), ['none']);
  },
  'ý Đúng – Sai sai đáp án: chỉ đúng ý bị sai'() {
    const r = judge(ds, slot('DS', dsLevels), S({ ...dsOk, y: { a: true, b: true, c: true, d: false } }));
    assert.deepEqual(kinds(r), ['answer']);
    assert.match(r.issues[0].text, /ý b/i);
  },
  'sai mức: lệch một bậc là nhắc, lệch hai bậc là lỗi'() {
    const one = judge(nlc, slot('NLC', ['Hieu']), S({ dung: ['C'], muc: 'Biết' }));
    const two = judge(nlc, slot('NLC', ['VanDung']), S({ dung: ['C'], muc: 'Biết' }));
    assert.deepEqual([kinds(one), one.issues[0].severity, kinds(two), two.issues[0].severity], [['level'], 'warn', ['level'], 'error']);
  },
  'thiếu dữ kiện'() {
    assert.deepEqual(kinds(judge(nlc, slot('NLC', ['Hieu']), S({ dung: ['C'], muc: 'Hiểu', du_du_kien: false, thieu: 'không có số liệu' }))), ['data']);
  },
  'người giải bỏ sót câu hoặc trả lời dở dang thì ghi CHƯA giải được, không tính là đạt'() {
    assert.deepEqual(kinds(judge(nlc, slot('NLC', ['Hieu']), undefined)), ['unsolved']);
    assert.deepEqual(kinds(judge(nlc, slot('NLC', ['Hieu']), S({ muc: 'Hiểu' }))), ['unsolved']);
    assert.deepEqual(kinds(judge(ds, slot('DS', dsLevels), S({ ...dsOk, y: { a: true } }))), ['unsolved']);
  },
  'đọc được cách ghi khác của AI'() {
    assert.deepEqual(judge(nlc, slot('NLC', ['Hieu']), S({ dung: 'C. Tôi, ram', muc: 'Thông hiểu' })).issues, []);
    assert.deepEqual(judge(ds, slot('DS', dsLevels), S({ ...dsOk, y: { a: 'Đúng', b: 'Sai', c: 'Đ', d: 'S' } })).issues, []);
  },
  'trùng ý và lộ đáp án: gắn vào đúng câu, bỏ cặp vô nghĩa'() {
    const found = pairIssues({ trung: [['NLC1', 'DS1', 'cùng hỏi tôi, ram'], ['NLC1', 'NLC1', 'x'], ['NLC1', 'XX', 'x']], lo: [['TLN1', 'NLC1', 'nêu sẵn đáp án']] }, ['NLC1', 'DS1', 'TLN1']);
    assert.deepEqual(kinds({ issues: found.DS1 }), ['duplicate']);
    assert.match(found.DS1[0].text, /Câu 1 phần nhiều lựa chọn/);
    assert.deepEqual(kinds({ issues: found.TLN1 }), ['leak']);
    assert.equal(found.NLC1, undefined);
    assert.deepEqual(kinds({ issues: pairIssues({ trung: [['NLC1', 'DS1', '']] }, ['NLC1', 'DS1'], ['NLC1']).NLC1 }), ['duplicate'], 'kiểm lại một câu thì báo ở câu đó');
  },
  'sửa câu thì kết quả kiểm cũ hết hiệu lực; trộn lại dữ liệu y hệt thì còn'() {
    const review = { print: fingerprint(nlc), issues: [] } as any;
    assert.equal(openReview({ NLC1: review }, nlc), review);
    assert.equal(openReview({ NLC1: review }, { ...nlc, id: 'khác' } as any), review);
    assert.equal(openReview({ NLC1: review }, { ...nlc, correctAnswer: 'D' }), undefined);
    assert.equal(openReview({ NLC1: review }, { ...nlc, options: ['x', 'Sơn, mạ', 'Tôi, ram', 'Rèn, cán'] }), undefined);
  },
  'dò căn cứ bằng chữ: đúng trang dù AI ghi sai trang; câu bịa thì không nhận'() {
    const content = '[Trang 1]: Quá trình sản xuất cơ khí gồm nhiều giai đoạn khác nhau.\n\n[Trang 2]: Tôi là phương pháp nung nóng chi tiết đến nhiệt độ tới hạn rồi làm nguội nhanh để tăng độ cứng.';
    assert.equal(findQuote(content, 'nung nóng chi tiết đến nhiệt độ tới hạn, rồi làm nguội nhanh')?.page, 2);
    assert.equal(findQuote(content, 'thấm nitơ giúp chi tiết chống mài mòn rất tốt trong môi trường nước'), undefined);
    assert.equal(findQuote(content, 'phương pháp'), undefined, 'trích quá ngắn không làm căn cứ được');
    assert.equal(findQuote('Bài học.\nRam là nung lại chi tiết đã tôi để giảm giòn.', 'nung lại chi tiết đã tôi để giảm giòn')?.page, 0);
  },
};
for (const [name, run] of Object.entries(tests)) { run(); console.log('✓', name); }
console.log(`${Object.keys(tests).length} bài thử đạt`);
