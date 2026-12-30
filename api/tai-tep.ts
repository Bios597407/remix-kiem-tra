/* Tải hộ một tài liệu công khai để app đọc được (trình duyệt không cho app tải thẳng từ trang khác). Chỉ phục vụ chính app này. */
import { directLink, fileNameOf, MAX_LINK_BYTES } from '../src/utils/linkSource';

export const config = { runtime: 'edge' };
const refuse = (status: number, loi: string) => new Response(JSON.stringify({ loi }), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== 'GET') return refuse(405, 'Không dùng được.');
  if (request.headers.get('sec-fetch-site') !== 'same-origin') return refuse(403, 'Chỉ dùng được trong app.');
  try {
    let url = directLink(new URL(request.url).searchParams.get('url') ?? '');
    let answer: Response | undefined;
    for (let hop = 0; hop < 5; hop++) {
      answer = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; RaDeKiemTra/1.0)' } });
      const next = answer.status >= 300 && answer.status < 400 ? answer.headers.get('location') : null;
      if (!next) break;
      url = directLink(new URL(next, url).toString());          // mỗi lần chuyển hướng đều xét lại địa chỉ
      answer = undefined;
    }
    if (!answer) return refuse(502, 'Đường dẫn chuyển hướng quá nhiều lần.');
    if (!answer.ok || !answer.body) return refuse(502, `Trang chứa tệp từ chối cho tải (mã ${answer.status}). Tệp phải để công khai.`);
    const type = answer.headers.get('content-type') ?? '', name = fileNameOf(type, answer.headers.get('content-disposition') ?? '', url.toString());
    if (!name) return refuse(415, /html/i.test(type) ? 'Đường dẫn này là một trang web, không phải tệp. Hãy dùng đường dẫn tới tệp PDF, ảnh, Word hoặc tệp Google Drive để công khai.' : 'Chỉ nạp được PDF, ảnh (PNG, JPG, WEBP) và Word (.docx).');
    if (Number(answer.headers.get('content-length')) > MAX_LINK_BYTES) return refuse(413, `Tệp lớn hơn ${MAX_LINK_BYTES / 1024 / 1024} MB.`);
    let size = 0;
    const body = answer.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(part, out) { size += part.byteLength; if (size > MAX_LINK_BYTES) out.error(new Error('quá lớn')); else out.enqueue(part); } }));
    return new Response(body, { headers: { 'content-type': type.split(';')[0], 'x-ten-tep': encodeURIComponent(name), 'content-disposition': 'attachment', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
  } catch (error) {
    return refuse(400, error instanceof Error && /[À-ỹ]/.test(error.message) ? error.message : 'Trang chứa tệp không trả lời.');
  }
}
