/* Nạp tài liệu bằng đường dẫn: chỉ nhận địa chỉ công khai, đúng loại tệp, cắt đúng trang. */
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import handler from '../../api/tai-tep';
import { cutPages, directLink, fileNameOf, pageRange } from '../utils/linkSource';

const call = (url: string, site = 'same-origin') => handler(new Request(`https://app.test/api/tai-tep?url=${encodeURIComponent(url)}`, { headers: { 'sec-fetch-site': site } }));
const real = globalThis.fetch;
const web = (reply: (url: string) => Response) => { globalThis.fetch = (async (u: URL | string) => reply(String(u))) as typeof fetch; };
const tests: Record<string, () => void | Promise<void>> = {
  'đường dẫn Google Drive, Google Docs đổi sang đường dẫn tải'() {
    assert.equal(directLink('https://drive.google.com/file/d/1YqUH2P9QS4jsFXmYSvWw_R95n0bUGCD7/view?usp=sharing').toString(), 'https://drive.usercontent.google.com/download?id=1YqUH2P9QS4jsFXmYSvWw_R95n0bUGCD7&export=download&confirm=t');
    assert.match(directLink('https://docs.google.com/document/d/1GiBlerouMhyst0vGAhR6PIMParYuXNtD/edit').toString(), /export\?format=docx$/);
    assert.throws(() => directLink('https://drive.google.com/drive/folders/abc'), /không phải của một tệp/);
  },
  'chặn địa chỉ nội bộ, địa chỉ số, http, cổng lạ'() {
    for (const bad of ['http://a.vn/x.pdf', 'https://localhost/x.pdf', 'https://127.0.0.1/x.pdf', 'https://2130706433/', 'https://[::1]/x', 'https://169.254.169.254/', 'https://a.internal/x', 'https://a.vn:8080/x.pdf', 'https://u:p@a.vn/x', 'file:///etc/passwd', 'abc']) assert.throws(() => directLink(bad), Error, bad);
  },
  'tên tệp theo loại; trang web thì không nhận'() {
    assert.equal(fileNameOf('application/pdf', '', 'https://a.vn/tai?id=1'), 'tai.pdf');
    assert.equal(fileNameOf('application/octet-stream', `attachment; filename="x.pdf"; filename*=UTF-8''C%C3%B4ng%20ngh%E1%BB%87%2011.pdf`, 'https://a.vn/'), 'Công nghệ 11.pdf');
    assert.equal(fileNameOf('text/html', '', 'https://a.vn/x.pdf'), undefined);
    assert.equal(fileNameOf('application/octet-stream', '', 'https://a.vn/x.exe'), undefined);
  },
  'khoảng trang'() { assert.deepEqual(pageRange('57-72'), { from: 57, to: 72 }); assert.deepEqual(pageRange('5'), { from: 5, to: 5 }); assert.equal(pageRange(' '), undefined); assert.throws(() => pageRange('9-2')); assert.throws(() => pageRange('a')); },
  async 'cắt đúng trang'() {
    const doc = await PDFDocument.create(); for (let i = 1; i <= 9; i++) doc.addPage([100 + i, 200]);
    const cut = await cutPages(new File([await doc.save() as BlobPart], 'S.pdf'), { from: 3, to: 5 }), back = await PDFDocument.load(await cut.arrayBuffer());
    assert.deepEqual(back.getPages().map((p) => p.getWidth()), [103, 104, 105]); assert.equal(cut.name, 'S (trang 3-5).pdf');
    await assert.rejects(cutPages(new File([await doc.save() as BlobPart], 'S.pdf'), { from: 20, to: 21 }), /chỉ có 9 trang/);
  },
  async 'máy chủ: trả tệp, từ chối trang khác gọi, từ chối web, chặn chuyển hướng vào địa chỉ nội bộ'() {
    web(() => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }));
    const ok = await call('https://a.vn/x.pdf'); assert.equal(ok.status, 200); assert.equal(await ok.text(), '%PDF'); assert.equal(ok.headers.get('x-ten-tep'), 'x.pdf');
    assert.equal((await call('https://a.vn/x.pdf', 'cross-site')).status, 403);
    web(() => new Response('<html>', { headers: { 'content-type': 'text/html' } })); assert.equal((await call('https://a.vn/x')).status, 415);
    web(() => new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/' } })); assert.equal((await call('https://a.vn/x')).status, 400);
    web(() => new Response('no', { status: 404 })); assert.equal((await call('https://a.vn/x.pdf')).status, 502);
  },
};
let bad = 0;
for (const [name, run] of Object.entries(tests)) { try { await run(); console.log('ĐẠT ', name); } catch (e: any) { bad++; console.log('HỎNG', name, '\n    ', e.message); } finally { globalThis.fetch = real; } }
if (bad) process.exit(1);
