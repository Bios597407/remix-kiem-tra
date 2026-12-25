/* Dò lỗi bằng mã trên đề Gemini thật: phải bắt được lỗi giáo viên đã chỉ ra, và không báo oan các câu còn lại. */
import assert from 'node:assert/strict';
import { findLeaks, nearPassage, orderFault, rankFaults } from '../utils/contentCheck';
import { codeIssues, pairIssues } from '../services/examReview';
import { BAI, DE } from './data/deThat2512';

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
};
let bad = 0;
for (const [name, run] of Object.entries(tests)) { try { run(); console.log('ĐẠT ', name); } catch (e: any) { bad++; console.log('HỎNG', name, '\n    ', e.message); } }
if (bad) process.exit(1);
