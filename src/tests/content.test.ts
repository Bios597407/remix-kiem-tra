/* Dò lỗi bằng mã trên đề Gemini thật: phải bắt được lỗi giáo viên đã chỉ ra, và không báo oan các câu còn lại. */
import assert from 'node:assert/strict';
import { findLeaks, nearPassage, orderFault, rankFaults } from '../utils/contentCheck';
import { codeIssues, pairIssues } from '../services/examReview';
import { BAI, DE } from './data/deThat2512';
import { BAI as BAI2, DE as DE2, Y } from './data/deThat2612';
import { strayed, heatFirst } from '../utils/contentCheck';
import { strayFault, type Outline } from '../services/examOutline';

const all = (x: (typeof DE)[number]) => [x.question, ...(x.subItems ?? []).map((s) => s.statement), ...(x.rubric ?? []).map((r) => r.detail)].join('\n');
const tests: Record<string, () => void> = {
  'cả đề thật: mã tự bắt đủ bốn chỗ, không báo thêm câu nào'() {
    const keys = DE.map((x) => x.planId!), r = codeIssues(DE, keys, BAI, true);
    assert.deepEqual(Object.keys(r).sort(), ['DS1', 'NLC12', 'TL3']);
    assert.deepEqual(r.TL3.map((i) => i.kind).sort(), ['expert', 'leak']);
    assert.deepEqual(Object.keys(codeIssues(DE, ['NLC10'], BAI, true)), ['NLC10'], 'kiểm riêng câu bị lộ thì ghi vào câu đó');
    assert.equal(codeIssues(DE, keys, BAI, false).DS1, undefined, 'môn khác không xét nhiệt luyện');
  },
  'hai ý trong cùng một câu Đúng – Sai cũng được xét trùng và lộ'() {
    const r = pairIssues({ trung: [['DS3c', 'DS3b', 'cùng nói giám sát thông minh'], ['DS3b', 'DS3b', 'x']], lo: [['DS3c', 'DS3b', 'nói sẵn']] }, ['DS3']);
    assert.deepEqual(r.DS3.map((i) => [i.kind, i.part ?? '']), [['duplicate', 'c'], ['leak', '']]);
  },
  'lời dẫn Tự luận 3 nói sẵn đáp án Câu 10 thì bị bắt'() {
    const hit = findLeaks(DE).find((l) => l.to === 'NLC10');
    assert.equal(hit?.from, 'TL3');
    assert.match(hit!.quote, /IIoT/);
  },
  'không báo oan: cả đề chỉ có đúng một cặp lộ'() { assert.deepEqual(findLeaks(DE).map((l) => `${l.from}${l.part}→${l.to}`), ['TL3→NLC10']); },
  'gán chữ "cốt lõi" cho khái niệm khác với bài thì bị bắt, gán đúng thì không'() {
    const hit = DE.filter((x) => rankFaults(all(x), BAI).length).map((x) => x.planId);
    assert.deepEqual(hit, ['NLC12', 'TL3']);
    assert.equal(rankFaults('Dữ liệu lớn, Kết nối vạn vật và Trí tuệ nhân tạo là những yếu tố cốt lõi của công nghệ số.', BAI).length, 1);
    assert.deepEqual(rankFaults('Kỹ thuật số là công nghệ cốt lõi của dây chuyền sản xuất.', BAI), []);
    assert.deepEqual(rankFaults('Robot là thiết bị then chốt.', BAI), []);
    assert.equal(rankFaults('Các chuyên gia đang thảo luận về các công nghệ cốt lõi cấu thành kỹ thuật số.', BAI).length, 1, 'có nhắc kĩ thuật số nhưng gán chữ cốt lõi cho thứ khác');
    assert.deepEqual(rankFaults('Trình bày tác động cốt lõi của công nghệ kỹ thuật số.', BAI), []);
    assert.deepEqual(rankFaults('Trong ba lĩnh vực, công nghệ kĩ thuật số đóng vai trò là công nghệ cốt lõi.', BAI), []);
  },
  'đạt dung sai rồi mới nhiệt luyện thì bị bắt, nhiệt luyện rồi mài thì không'() {
    assert.deepEqual(DE.filter((x) => orderFault(all(x))).map((x) => x.planId), ['DS1']);
    assert.equal(orderFault('Trục được tôi và ram, sau đó mài đạt dung sai 0,015 mm.'), undefined);
    assert.equal(orderFault('Tiện đạt dung sai 0,1 mm, sau đó nhiệt luyện, cuối cùng mài tinh đạt 0,015 mm.'), undefined);
    assert.equal(orderFault('Bản vẽ yêu cầu dung sai 0,02 mm và độ cứng 55 HRC sau nhiệt luyện.'), undefined);
  },
  'căn cứ đúng ý nhưng khác câu chữ thì vẫn tìm ra đoạn trong bài; căn cứ bịa thì không'() {
    for (const quote of ['Bảo vệ bề mặt bằng các phương pháp như sơn, mạ kim loại.', 'IIoT được sử dụng trong công nghiệp để thu thập các thông số của thiết bị.', 'Dữ liệu lớn có nhiệm vụ tiếp nhận, lưu trữ và phân tích dữ liệu thu nhận được.', 'Mài là phương pháp gia công có phoi bằng dụng cụ mài có lưỡi cắt không xác định.', 'Kiểm tra phôi: kiểm tra ngoại quan hình dáng, kích thước, các khuyết tật như rỗ khí.'])
      assert.ok(nearPassage(BAI, quote), quote);
    assert.equal(nearPassage(BAI, 'Phôi đúc áp lực cao luôn bền hơn phôi rèn tự do trong mọi trường hợp.'), undefined);
    assert.equal(nearPassage(BAI, 'Dây chuyền tự động cứng dùng trí tuệ nhân tạo để đổi mẫu sản phẩm.'), undefined);
  },
  'đề 26/12: bắt lộ đáp án câu tự luận và lộ qua phương án'() {
    assert.deepEqual(findLeaks(DE2).map((l) => `${l.from}${l.part}→${l.to}`).sort(), ['DS2d→TL2', 'DS4c→NLC12', 'NLC12→TL3']);
    const r = codeIssues(DE2, DE2.map((x) => x.planId!), BAI2, true);
    assert.match(r.DS2.map((i) => i.text).join(), /Ý d: làm lộ đáp án Câu 2 phần tự luận/); assert.match(r.NLC12.map((i) => i.text).join(), /phương án/);
  },
  'ý Đúng – Sai bị câu khác nói sẵn thì bị bắt; nhận định SAI của câu khác thì không tính là nói sẵn'() {
    const ds = DE2.find((x) => x.planId === 'DS2')!, other = (isCorrect: boolean) => ({ planId: 'DS9', type: 'true_false_group', question: 'Xét nhà máy khác.', subItems: [{ id: 'a', label: 'a', isCorrect, statement: 'Dây chuyền tự động cứng có các máy tự động được điều khiển chủ yếu bằng các cơ cấu cơ khí như cam.' }] }) as any;
    assert.deepEqual(findLeaks([ds, other(true)]).map((l) => `${l.from}${l.part}→${l.to}${l.toPart ?? ''}`), ['DS9a→DS2c', 'DS2c→DS9a']);
    assert.deepEqual(findLeaks([ds, other(false)]), []);
  },
  'hỏi "công nghệ nào là cốt lõi" mà đáp án đúng như bài thì không báo oan; đáp án khác bài thì vẫn báo'() {
    const q = DE2.find((x) => x.planId === 'NLC10')!;
    assert.equal(codeIssues(DE2, ['NLC10'], BAI2, true).NLC10, undefined);
    assert.equal(codeIssues([{ ...q, correctAnswer: 'B' }], ['NLC10'], BAI2, true).NLC10?.length, 1);
  },
  'nhiệt luyện trước, gia công tinh sau là đúng trình tự'() {
    assert.ok(heatFirst(Y.TL1b)); assert.ok(heatFirst('Mài tinh được thực hiện sau khi nhiệt luyện.')); assert.ok(heatFirst('Trục được tôi và ram, sau đó mài đạt dung sai 0,015 mm.'));
    assert.ok(!heatFirst('Gia công tinh trước khi nhiệt luyện.')); assert.ok(!heatFirst('Mài tinh rồi mới đem tôi.')); assert.ok(!heatFirst('Nhiệt luyện làm tăng độ cứng.'));
  },
  'bản viết lại chuyển sang ý khác thì bị từ chối, đúng ý thì nhận'() {
    const plan: Outline = new Map([...new Set(Object.keys(Y).map((k) => k.replace(/[a-d]$/, '')))].map((k) => [k, { focus: Y[k] ?? '', context: '', data: '', figure: '', quotes: {}, parts: Object.fromEntries('abcd'.split('').filter((y) => Y[k + y]).map((y) => [y, Y[k + y]])) }]));
    const q = (k: string) => DE2.find((x) => x.planId === k)!;
    assert.match(strayFault(plan, 'TL3', q('TL3'))!, /Phải hỏi đúng ý "Sản xuất đắp dần/);
    assert.equal(strayFault(plan, 'TL3', { ...q('TL3'), question: 'Xưởng cần làm 3 mẫu nắp hộp số. Vì sao nên chọn công nghệ sản xuất đắp dần (in 3D)?', rubric: [{ step: '1', point: 1, detail: 'In 3D là công nghệ nổi bật, đắp từng lớp nên không cần khuôn' }] } as any), undefined);
    for (const x of DE2.filter((x) => !['NLC10', 'TL3'].includes(x.planId!))) assert.equal(strayFault(plan, x.planId!, x), undefined, x.planId);
    assert.equal(strayFault(new Map([['TL3', { ...plan.get('TL3')!, quotes: undefined }]]), 'TL3', q('TL3')), undefined, 'dàn ý AI tự lập thì không xét');
  },
  'câu viết lệch ý đã duyệt thì bị bắt, câu vận dụng đúng ý thì không'() {
    const said = (key: string) => { const q = DE2.find((x) => x.planId === key.replace(/[a-d]$/, ''))!, s = q.subItems?.find((x) => key.endsWith(x.label));
      return s ? s.statement : [q.question, q.type === 'mcq_single' ? q.options!['ABCD'.indexOf(String(q.correctAnswer))] : '', ...(q.rubric ?? []).map((r) => r.detail), ...(q.essayParts ?? []).map((x) => `${x.question} ${x.answer}`)].join('\n'); };
    const off = Object.keys(Y).filter((k) => strayed(Y[k], said(k), Object.values(Y).filter((x) => x !== Y[k])));
    assert.deepEqual(off, ['NLC10', 'TL3']);
  },
};
let bad = 0;
for (const [name, run] of Object.entries(tests)) { try { run(); console.log('ĐẠT ', name); } catch (e: any) { bad++; console.log('HỎNG', name, '\n    ', e.message); } }
if (bad) process.exit(1);
