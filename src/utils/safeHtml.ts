/**
 * Chỉ giữ thẻ định dạng an toàn, không thuộc tính: b, i, u, strong, em, sub, sup, mark, br.
 * Mọi ký tự HTML khác bị escape, nên không chạy được script/onerror/... khi đổ vào innerHTML.
 */
const ALLOWED_TAGS = 'b|i|u|strong|em|sub|sup|mark';

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeInlineHtml(text: string): string {
  return escapeHtml(text)
    // Giữ thực thể HTML có sẵn (&nbsp;, &le;, &#8804;...) — vô hại
    .replace(/&amp;(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/gi, '&$1;')
    .replace(new RegExp(`&lt;(/?)(${ALLOWED_TAGS})\\s*&gt;`, 'gi'), (_, slash: string, tag: string) => `<${slash}${tag.toLowerCase()}>`)
    .replace(/&lt;br\s*\/?\s*&gt;/gi, '<br>');
}
