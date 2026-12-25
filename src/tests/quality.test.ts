/* Chất lượng câu hỏi và cách soạn theo cụm. Dữ liệu lấy từ đề Gemini thật ra ngày 25/12/2026, các lỗi đã đọc thấy phải bị bắt. */
import assert from 'node:assert/strict';
import { countOutcomes, examProfile, spreadAnswers, styleFaults } from '../utils/examQuality';
import { batchSlots, outlineBlock, readOutline, sharedOutcomes } from '../services/examOutline';
import { applyEssayPlan } from '../utils/essayAssessment';
import { fetchGeminiWithFallback, modelTrouble, readStream, resetModelMemory } from '../utils/geminiModels';
import { expertIssues, expertPrompt, pairIssues, readSolved, judge, repairKeys, sourceDocs } from '../services/examReview';
import type { ExamSlot } from '../utils/examPlan';
import type { QuestionItem } from '../types/exam';

const TECH = { technology: true };
const slot = (key: string, levels: string[]): ExamSlot => ({ key, type: key.replace(/\d+/, ''), number: Number(key.replace(/\D+/, '')), score: 1, items: levels.map((muc, i) => ({ id: `${key}_${'abcd'[i]}`, muc, diem: 0.25, dang: key.replace(/\d+/, ''), noiDungId: 'ND1', maYCCD: [], y: levels.length > 1 ? 'abcd'[i] : undefined })) }) as any;
const nlc = (question: string, options: string[], correctAnswer: string, more: object = {}) => ({ planId: 'NLC1', part: 'part1', type: 'mcq_single', level: 'Hiểu', question, options, correctAnswer, explanation: '', score: 0.25, ...more }) as any as QuestionItem;
const ds = (question: string, items: Array<[string, boolean]>, more: object = {}) => ({ planId: 'DS1', part: 'part2', type: 'true_false_group', level: 'Vận dụng', question, correctAnswer: '', explanation: '', score: 1, subItems: items.map(([statement, isCorrect], i) => ({ id: 'abcd'[i], label: 'abcd'[i], statement, isCorrect })), ...more }) as any as QuestionItem;
const GOOD = 'Một xưởng nhận đặt 5 000 nắp bơm bằng gang mỗi tháng. Bản vẽ yêu cầu mặt lắp ghép phẳng, bốn lỗ bu lông cùng kích thước và nắp phải lắp được vào bất kì thân bơm nào trong lô.';

const tests: Record<string, () => void | Promise<void>> = {
  'lời dẫn Đúng – Sai chỉ là câu giới thiệu thì bị bắt, có tình huống thì không'() {
    const items: Array<[string, boolean]> = [['Chế tạo phôi đứng trước gia công.', true], ['Lắp chọn là sửa kích thước chi tiết.', false], ['Cần đo mặt lắp ghép.', true], ['Nên rèn.', false]];
    assert.match(styleFaults(ds('Sự kết hợp giữa quy trình cơ khí truyền thống và công nghệ hiện đại.', items), TECH).join(), /tình huống/);
    assert.deepEqual(styleFaults(ds(GOOD, items), TECH), []);
    assert.deepEqual(styleFaults(ds('Cho hàm số y = x^2.', items), { technology: false }), []);
  },
  'ý sai dùng từ tuyệt đối làm lộ đáp án'() {
    const q = ds(GOOD, [['Sản phẩm của quá trình này không bao giờ là phôi của quá trình khác.', false], ['Kiểm tra ngoại quan là phương pháp duy nhất để đánh giá phôi.', false], ['Đúc phù hợp.', true], ['Cần đo.', true]]);
    assert.match(styleFaults(q, TECH).join(), /ý a.*ý b/is);
    assert.match(styleFaults(ds(GOOD, [['Dây chuyền mềm luôn có độ ổn định cao hơn.', false], ['Đúc phù hợp.', true]]), TECH).join(), /luôn/);
  },
  'bốn ý cùng đúng hoặc cùng sai'() {
    assert.match(styleFaults(ds(GOOD, [['A', true], ['B', true], ['C', true], ['D', true]]), TECH).join(), /cả 4 ý/i);
  },
  'phương án đúng dài hơn hẳn'() {
    const q = nlc('Chọn?', ['Dùng dây chuyền tự động mềm, điều khiển bằng kĩ thuật số, kết hợp robot chức năng để lắp ráp', 'Dùng dây chuyền cứng', 'Lắp thủ công', 'Dùng máy vạn năng'], 'A');
    assert.match(styleFaults(q, { technology: false }).join(), /dài hơn hẳn/);
    assert.deepEqual(styleFaults(nlc('Chọn?', ['Đúc', 'Rèn', 'Hàn', 'Tiện'], 'A'), TECH), []);
  },
  'câu Vận dụng không có tình huống'() {
    const short = nlc('Phương pháp nào phù hợp nhất?', ['Đúc', 'Rèn', 'Hàn', 'Tiện'], 'A', { level: 'Vận dụng' });
    assert.match(styleFaults(short, TECH).join(), /Vận dụng/);
    assert.deepEqual(styleFaults({ ...short, question: `${GOOD} Phương pháp tạo phôi nào hợp lí nhất?` }, TECH), []);
  },
  'trải đáp án đều A, B, C, D mà không đổi nội dung đúng'() {
    const before = 'ACBCBBCBBABB'.split('').map((c, i) => nlc(`Câu ${i}`, [`mục a${i}`, `mục b${i}`, `mục c${i}`, `mục d${i}`], c, { id: String(i), explanation: `Chọn phương án ${c} vì đúng.` }));
    const after = spreadAnswers(before);
    const keys = after.map((q) => String(q.correctAnswer));
    assert.deepEqual('ABCD'.split('').map((c) => keys.filter((k) => k === c).length), [3, 3, 3, 3]);
    after.forEach((q, i) => {
      assert.equal(q.options!['ABCD'.indexOf(String(q.correctAnswer))], before[i].options!['ABCD'.indexOf(String(before[i].correctAnswer))]);
      assert.equal(q.explanation, `Chọn phương án ${q.correctAnswer} vì đúng.`);
      assert.deepEqual([...q.options!].sort(), [...before[i].options!].sort());
    });
  },
  'không đảo phương án có thứ tự, có neo, hoặc lời giải nhắc chữ cái theo cách khác'() {
    const keep = [
      nlc('x', ['10 mm', '20 mm', '30 mm', '40 mm'], 'B'), nlc('x', ['Đúc', 'Rèn', 'Cả A và B', 'Hàn'], 'B'),
      nlc('x', ['Đúc', 'Rèn', 'Tiện', 'Hàn'], 'B', { explanation: 'A, C sai vì không tạo phoi.' }),
    ];
    assert.deepEqual(spreadAnswers([...keep, ...keep]), [...keep, ...keep]);
  },
  'thống kê đề: tình huống, số liệu, đáp án'() {
    const p = examProfile([nlc('Phôi là gì?', ['a', 'b', 'c', 'd'], 'B'), ds(`${GOOD} Độ cứng đo được 52, 54, 61 HRC.`, [['x', true]])]);
    assert.deepEqual([p.total, p.context, p.data, p.figures, p.answers], [2, 1, 1, 0, { A: 0, B: 1, C: 0, D: 0 }]);
  },
  'đếm đúng số yêu cầu cần đạt, bỏ dòng tên bài và dòng mức'() {
    assert.equal(countOutcomes('[Bài 11. Quá trình]\nBiết:\n- Nêu được khái niệm.\n- Kể tên được.\nHiểu:\n- Giải thích được.\n\nVận dụng:\n- Phân tích được.'), 4);
    assert.equal(countOutcomes('Nêu được A\nGiải thích được B'), 2);
    assert.equal(countOutcomes(''), 0);
  },
  'chia cụm: đủ mọi vị trí, không cụm nào quá nặng'() {
    const slots = [...Array.from({ length: 12 }, (_, i) => slot(`NLC${i + 1}`, ['Biet'])), ...[1, 2, 3, 4].map((n) => slot(`DS${n}`, ['Biet', 'Biet', 'Hieu', 'VanDung'])), ...[1, 2, 3].map((n) => slot(`TL${n}`, ['Hieu']))];
    const groups = batchSlots(slots);
    assert.deepEqual(groups.flat().map((s) => s.key), slots.map((s) => s.key));
    assert.ok(groups.length >= 3 && groups.length <= 5, String(groups.length));
  },
  'dàn ý: đọc được, câu này thấy ý đã giao cho câu khác'() {
    const slots = [slot('NLC1', ['Biet']), slot('DS1', ['Biet', 'Biet', 'Hieu', 'VanDung'])];
    const plan = readOutline({ dan_y: [{ id: 'NLC1', trong_tam: 'phôi có tính tương đối', boi_canh: 'xưởng trục' }, { id: '[DS1]', trong_tam: 'robot', y: { a: 'ý một', b: 'ý hai', c: 'ý ba', d: 'ý bốn' }, du_lieu: 'nhịp 42 giây' }, { id: 'XX', trong_tam: 'lạc' }] }, slots);
    assert.deepEqual([...plan.keys()], ['NLC1', 'DS1']);
    const block = outlineBlock(plan, [slots[0]]);
    assert.ok(block.includes('xưởng trục') && block.includes('ý ba') && block.indexOf('xưởng trục') < block.indexOf('ý ba'));
    assert.equal(outlineBlock(new Map(), slots), '');
    assert.equal(readOutline('hỏng', slots).size, 0);
  },
  'trùng ý và lộ đáp án ở từng ý Đúng – Sai cũng nhận'() {
    const r = pairIssues({ trung: [['NLC7', 'DS2c', 'cùng ý mềm linh hoạt']], lo: [['DS3a', 'TL3', 'nêu sẵn Big Data']] }, ['NLC7', 'DS2', 'DS3', 'TL3']);
    assert.match(r.DS2[0].text, /ý c.*Câu 7/is);
    assert.match(r.DS3[0].text, /ý a.*tự luận/is);
  },
  'ý gây tranh cãi bị nêu'() {
    const q = ds(GOOD, [['x', true], ['y', false], ['z', true], ['Tự động hoá làm tăng chi phí vận hành.', false]]);
    const s = readSolved({ y: { a: true, b: false, c: true, d: false }, muc_y: {}, tranh_cai: { d: 'tuỳ doanh nghiệp, tài liệu không nói' } });
    const r = judge(q, slot('DS1', ['Biet', 'Biet', 'Hieu', 'VanDung']), s);
    assert.deepEqual(r.issues.map((i) => i.kind), ['contested']);
    assert.match(r.issues[0].text, /Ý d.*tuỳ doanh nghiệp/s);
  },
  'chọn câu cần tự viết lại: lỗi trước, bỏ qua căn cứ và câu khó hơn dự kiến'() {
    const v = (...issues: Array<[string, string, string?]>) => ({ print: '', issues: issues.map(([kind, severity, text = '']) => ({ kind, severity, text })) }) as any;
    assert.deepEqual(repairKeys({ NLC1: v(['evidence', 'warn']), NLC2: v(['level', 'warn', 'thực tế chỉ hỏi ở mức Biết']), NLC3: v(['level', 'warn', 'thực tế khó hơn, ở mức Hiểu']), NLC4: v(['answer', 'error']), NLC5: v(['unsolved', 'warn']), TL1: v(['leak', 'warn']) }), ['NLC4', 'NLC2', 'TL1']);
  },
  'không có tệp thì phần nội dung bài học Thầy dán là căn cứ'() {
    const long = Array(100).fill('chữ').join(' ');
    assert.equal(sourceDocs({ uploadedDocs: [], readingPassage: long } as any)[0].content, long);
    assert.equal(sourceDocs({ uploadedDocs: [], readingPassage: 'ngắn' } as any).length, 0);
    assert.equal(sourceDocs({ uploadedDocs: [{ id: 'x' }], readingPassage: long } as any).length, 1);
  },
  async 'gọi mô hình: ghi lý do bỏ qua, đợi khi quá lượt trong phút, không ép nhiệt độ với Gemini 3'() {
    const real = globalThis.fetch, store: any = { setItem() {}, getItem: () => null };
    (globalThis as any).localStorage ??= store;
    const calls: string[] = [], bodies: any[] = [];
    let minute = 0;
    globalThis.fetch = (async (url: string, init: any) => {
      const model = /models\/([^:]+)/.exec(url)![1];
      calls.push(model); bodies.push(JSON.parse(init.body));
      const no = (status: number, text: string) => ({ ok: false, status, text: async () => text });
      if (model === 'pro') return no(429, 'Quota exceeded, limit: 0');
      if (model === 'gone') return no(404, 'not found');
      if (model === 'het') return no(429, '{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","quotaValue":"20"}');
      if (model === 'gemini-3.8-flash' && !minute++) return no(429, '{"quotaId":"GenerateRequestsPerMinutePerProject","retryDelay":"0.01s"}');
      if (model === 'gemini-3.8-flash') return { ok: true, json: async () => ({ ok: 1 }) };
      return no(503, 'overloaded');
    }) as any;
    try {
      resetModelMemory();
      const r = await fetchGeminiWithFallback({ contents: [] }, 'k', { temperature: 0.1, models: ['pro', 'gone', 'het', 'gemini-3.8-flash'] });
      assert.equal(r.skipped.find((s) => s.model === 'het')!.why, 'đã hết 20 lượt trong ngày');
      assert.equal(r.usedModel, 'gemini-3.8-flash');
      assert.match(r.skipped.find((s) => s.model === 'pro')!.why, /miễn phí/);
      assert.ok(!('temperature' in bodies[calls.indexOf('gemini-3.8-flash')].generationConfig));
      assert.equal(bodies[0].generationConfig.temperature, 0.1);
      assert.ok(!calls.includes('gemini-3.1-flash-lite'), 'chưa đợi đã lùi về mô hình yếu');
      calls.length = 0;
      await fetchGeminiWithFallback({ contents: [] }, 'k', { models: ['pro', 'gone', 'gemini-3.8-flash'] });
      assert.deepEqual(calls, ['gemini-3.8-flash']);
    } finally { globalThis.fetch = real; resetModelMemory(); }
  },
  'soát chuyên môn: chỉ nhận lỗi có trích đúng chữ trong câu, ghi rõ loại lỗi và cách sửa'() {
    const q = { ...ds('Chi tiết đạt dung sai cổ trục 0,015 mm. Sau đó đem tôi và ram.', [['Robot hỗ trợ trực tiếp gia công.', true], ['y', false]]), planId: 'DS1' };
    const tl = { planId: 'TL3', type: 'essay', part: 'part4', question: 'Nêu tên công nghệ cốt lõi.', explanation: '', correctAnswer: '', rubric: [{ step: '1', point: 0.25, detail: 'Dữ liệu lớn' }] } as any;
    const r = expertIssues({ loi: [
      { id: 'DS1', loai: 'trinh_tu', trich: 'đạt dung sai cổ trục 0,015 mm. Sau đó đem tôi', vi_sao: 'nhiệt luyện làm biến dạng', sua: 'mài sau nhiệt luyện.' },
      { id: '[tl3]', loai: 'ten_goi', trich: 'công nghệ cốt lõi', vi_sao: 'bài gọi kĩ thuật số là công nghệ cốt lõi' },
      { id: 'DS1', loai: 'mau_thuan', trich: 'một câu không hề có trong đề', vi_sao: 'bịa' }, { id: 'NLC9', trich: 'x' }, { id: 'DS1', loai: 'trinh_tu', trich: 'Sau đó đem tôi và ram', vi_sao: '' }, 'hỏng'] }, [q, tl]);
    assert.deepEqual(Object.entries(r).map(([k, v]) => [k, v.length]), [['DS1', 1], ['TL3', 1]]);
    assert.match(r.DS1[0].text, /Sai trình tự công nghệ.*0,015 mm.*biến dạng.*Nên sửa: mài sau nhiệt luyện\.$/);
    assert.match(r.TL3[0].text, /Gọi sai tên so với bài/);
    assert.equal(r.DS1[0].severity, 'error');
    assert.deepEqual(repairKeys({ DS1: { print: '', issues: r.DS1 } }), ['DS1']);
    assert.deepEqual(expertIssues('hỏng', [q]), {});
    const sheet = expertPrompt({ subject: 'Công nghệ', grade: '11', textbook: 'KNTT' } as any, [q, tl], true);
    assert.ok(sheet.includes('[DS1]') && sheet.includes('Dữ liệu lớn') && sheet.includes('Robot hỗ trợ trực tiếp gia công. (đề ghi: đúng)'));
  },
  'câu dẫn nói sẵn đáp án thì bị bắt'() {
    const leak = nlc('Công nghệ nào sau đây là công nghệ cốt lõi trong dây chuyền sản xuất tự động thuộc lĩnh vực kĩ thuật số của Cách mạng công nghiệp lần thứ 4?',
      ['Công nghệ sinh học tái tạo vật liệu', 'Công nghệ rèn dập thủ công', 'Kỹ thuật số với các yếu tố IIoT, Dữ liệu lớn và AI', 'Kĩ thuật đúc áp lực'], 'C');
    assert.match(styleFaults(leak, TECH).join(), /nói sẵn/);
    // Cụm từ có ở nhiều phương án thì không phải lộ
    const fine = nlc('Nhà máy cần chọn dây chuyền tự động cho hai loại sản phẩm: bu lông và vỏ bơm. Chọn cách nào?',
      ['Dây chuyền tự động mềm cho cả hai', 'Dây chuyền tự động cứng cho cả hai', 'Dây chuyền tự động cứng cho bu lông', 'Dây chuyền tự động mềm cho bu lông'], 'C');
    assert.deepEqual(styleFaults(fine, TECH), []);
    assert.deepEqual(styleFaults(nlc('Trục có đường kính 40 mm, dung sai 0,1 mm. Đường kính danh nghĩa?', ['40 mm', '41 mm', '39 mm', '42 mm'], 'A'), TECH), []);
  },
  'người giải báo ý chỉ cần chép lại lời dẫn thì ghi vào đúng câu'() {
    const r = pairIssues({ san: [['DS3a', 'lời dẫn đã ghi cảm biến thu thập nhiệt độ'], ['NLC10', 'câu dẫn nêu tên'], ['XX', 'lạc'], 'hỏng'] }, ['NLC10', 'DS3']);
    assert.match(r.DS3[0].text, /ý a.*lời dẫn/is);
    assert.equal(r.DS3[0].kind, 'leak');
    assert.ok(r.NLC10 && Object.keys(r).length === 2);
    assert.equal(pairIssues({ san: [['DS3a', 'x']] }, ['DS3', 'NLC1'], ['NLC1']).DS3, undefined);
  },
  'tự luận chia ý: AI tự ghi nhãn a) thì không in lặp'() {
    const q = { part: 'part4', type: 'essay', question: 'Dữ kiện chung.', score: 1, essayParts: [
      { positionId: 'TL1_a', question: 'a) a) Giải thích.', answer: 'a) Ý một (0,25 điểm)' }, { positionId: 'TL1_b', question: 'Ý b: Đề xuất.', answer: 'Bề mặt cần mài.' }] } as any;
    applyEssayPlan([q], [[{ id: 'TL1_a', y: 'a', cauSo: 1, diem: 0.5, dang: 'TL' }, { id: 'TL1_b', y: 'b', cauSo: 1, diem: 0.5, dang: 'TL' }] as any]);
    assert.equal(q.question, 'Dữ kiện chung.\na) Giải thích.\nb) Đề xuất.');
    assert.deepEqual(q.rubric.map((r: any) => r.detail), ['a) Ý một (0,25 điểm)', 'b) Bề mặt cần mài.']);
  },
  'hướng dẫn chấm chia mốc lẻ hoặc gộp cả 0,5 điểm không chia mốc thì bị bắt'() {
    const tl = (rubric: Array<[number, string]>) => ({ planId: 'TL1', part: 'part4', type: 'essay', level: 'Hiểu', question: GOOD, correctAnswer: '', explanation: '', score: 1, rubric: rubric.map(([point, detail]) => ({ step: '1', point, detail })) }) as any as QuestionItem;
    assert.match(styleFaults(tl([[0.5, 'a) Nêu đúng (0,25 điểm). Giải thích (0,25 điểm)'], [0.5, 'b) Tạo phôi (0,10 điểm), phay (0,15 điểm), mài (0,25 điểm)']]), TECH).join(), /mốc.*0,1/);
    assert.match(styleFaults(tl([[0.5, 'Chọn dây chuyền mềm và giải thích.'], [0.5, 'Nêu robot hàn (0,25 điểm), robot cấp phôi (0,25 điểm).']]), TECH).join(), /chưa chia/);
    assert.deepEqual(styleFaults(tl([[0.25, 'x'], [0.25, 'y'], [0.5, 'z (0,25 đ); t (0.25đ)']]), TECH), []);
    assert.deepEqual(styleFaults(tl([[0.25, 'x'], [0.75, 'z (0,5 điểm); t (0,25 điểm)']]), TECH), []);
  },
  'dàn ý: chỉ ra các vị trí cùng yêu cầu cần đạt để chia khía cạnh'() {
    const at = (key: string, y: string[], ma: string) => ({ ...slot(key, y), items: slot(key, y).items.map((c: any) => ({ ...c, maYCCD: [ma] })) });
    const lines = sharedOutcomes([at('NLC7', ['Hieu'], 'Y1'), at('NLC9', ['VanDung'], 'Y2'), at('DS2', ['Hieu', 'Hieu'], 'Y1'), at('TL2', ['VanDung'], 'Y2'), at('TL3', ['Biet'], 'Y3')]);
    assert.deepEqual(lines, ['NLC7, DS2a, DS2b', 'NLC9, TL2']);
  },
  async 'gọi mô hình: chỉnh mức suy nghĩ, mô hình không nhận thì gọi lại không kèm mức'() {
    const real = globalThis.fetch;
    (globalThis as any).localStorage ??= { setItem() {}, getItem: () => null };
    const sent: Array<[string, any]> = [];
    globalThis.fetch = (async (url: string, init: any) => {
      const model = /models\/([^:]+)/.exec(url)![1], think = JSON.parse(init.body).generationConfig.thinkingConfig;
      sent.push([model, think?.thinkingLevel]);
      return model === 'gemini-3.9-la' && think ? { ok: false, status: 400, text: async () => 'Thinking level is not supported for this model.' } : { ok: true, json: async () => ({ ok: 1 }) };
    }) as any;
    try {
      resetModelMemory();
      await fetchGeminiWithFallback({ contents: [] }, 'k', { models: ['gemini-3.8-flash'], thinking: 'low' });
      await fetchGeminiWithFallback({ contents: [] }, 'k', { models: ['gemini-2.5-pro'], thinking: 'low' });
      const r = await fetchGeminiWithFallback({ contents: [] }, 'k', { models: ['gemini-3.9-la'], thinking: 'low' });
      assert.deepEqual(sent, [['gemini-3.8-flash', 'low'], ['gemini-2.5-pro', undefined], ['gemini-3.9-la', 'low'], ['gemini-3.9-la', undefined]]);
      assert.equal(r.usedModel, 'gemini-3.9-la');
    } finally { globalThis.fetch = real; resetModelMemory(); }
  },
  async 'gọi mô hình: nhận trả lời theo từng đoạn, bỏ phần suy nghĩ, chữ tiếng Việt cắt giữa chừng vẫn đúng'() {
    const raw = new TextEncoder().encode(['data: {"candidates":[{"content":{"parts":[{"text":"đang nghĩ","thought":true}]}}]}', 'data: {"candidates":[{"content":{"parts":[{"text":"{\\"y\\":\\"Tiện"}]}}]}', 'data: {"candidates":[{"content":{"parts":[{"text":" và phay\\"}"}]},"finishReason":"STOP"}]}', ''].join('\r\n\r\n'));
    let signs = 0;
    const body = new ReadableStream({ start(c) { for (let i = 0; i < raw.length; i += 7) c.enqueue(raw.slice(i, i + 7)); c.close(); } });
    const data = await readStream(new Response(body, { headers: { 'content-type': 'text/event-stream' } }), () => { signs++; });
    assert.deepEqual(JSON.parse(data.candidates[0].content.parts[0].text), { y: 'Tiện và phay' });
    assert.ok(signs > 5);
    await assert.rejects(readStream(new Response('data: {"candidates":[{"finishReason":"STOP"}]}\n\n', { headers: { 'content-type': 'text/event-stream' } }), () => {}), /rỗng/);
  },
  async 'gọi mô hình: bản tốt hơn đang trả lời dở thì đợi lấy bài của nó, không lấy vội bài của bản dự phòng'() {
    const real = globalThis.fetch;
    (globalThis as any).localStorage ??= { setItem() {}, getItem: () => null };
    const line = (text: string) => new TextEncoder().encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`);
    globalThis.fetch = (async (url: string) => {
      const model = /models\/([^:]+)/.exec(url)![1];
      if (model === 'phu') return { ok: true, json: async () => ({ ai: 'phu' }) };
      return new Response(new ReadableStream({ async start(c) { await new Promise((r) => setTimeout(r, 60)); c.enqueue(line('{"ai":')); await new Promise((r) => setTimeout(r, 30)); c.enqueue(line('"tot"}')); c.close(); } }), { headers: { 'content-type': 'text/event-stream' } });
    }) as any;
    try {
      resetModelMemory();
      const r = await fetchGeminiWithFallback({ contents: [] }, 'k', { models: ['tot', 'phu'], hedgeMs: 20 });
      assert.equal(r.usedModel, 'tot');
    } finally { globalThis.fetch = real; resetModelMemory(); }
  },
  async 'gọi mô hình: quá lâu không trả lời thì chuyển mô hình khác, lượt sau để cuối'() {
    const real = globalThis.fetch;
    (globalThis as any).localStorage ??= { setItem() {}, getItem: () => null };
    const calls: string[] = [];
    globalThis.fetch = ((url: string, init: any) => {
      const model = /models\/([^:]+)/.exec(url)![1];
      calls.push(model);
      if (model !== 'cham') return Promise.resolve({ ok: true, json: async () => ({ ok: 1 }) });
      return new Promise((_, no) => init.signal?.addEventListener('abort', () => no(init.signal.reason ?? new Error('aborted'))));
    }) as any;
    try {
      resetModelMemory();
      const run = () => Promise.race([fetchGeminiWithFallback({ contents: [] }, 'k', { models: ['cham', 'nhanh'], timeoutMs: 30 }), new Promise<never>((_, no) => setTimeout(() => no(new Error('vẫn treo')), 1500))]);
      const r = await run();
      assert.equal(r.usedModel, 'nhanh');
      assert.match(r.skipped.find((s) => s.model === 'cham')!.why, /không trả lời/);
      await run();
      assert.deepEqual(calls, ['cham', 'nhanh', 'nhanh']);
      assert.ok(modelTrouble().some((s) => s.model === 'cham') && !modelTrouble().some((s) => s.model === 'nhanh'));
    } finally { globalThis.fetch = real; resetModelMemory(); }
  },
};
let bad = 0;
for (const [name, run] of Object.entries(tests)) {
  try { await run(); console.log('ĐẠT ', name); } catch (e: any) { bad++; console.log('HỎNG', name, '\n    ', e.message); }
}
if (bad) process.exit(1);
