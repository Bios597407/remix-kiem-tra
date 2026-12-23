/**
 * Tải một Blob về máy với đúng tên tệp (thuộc tính download). Không thu hồi URL ngay sau click:
 * trình duyệt đọc blob không đồng bộ — thu hồi sớm có thể làm tệp tải về mất tên/đuôi hoặc hỏng.
 */
export const REVOKE_DELAY_MS = 1500;

/** Tải Blob về máy; tên tệp được làm sạch bằng safeFileName (bỏ dấu) để mọi trình duyệt giữ đúng tên và đuôi. */
export function saveBlobAs(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFileName(filename);
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, REVOKE_DELAY_MS);
}

/**
 * Tên tệp an toàn cho mọi trình duyệt/hệ điều hành: bỏ dấu tiếng Việt (đ → d), khoảng trắng → "_", chỉ giữ A–Z, 0–9, "_", "-", ".".
 * (Đã kiểm: Chromium ở máy có locale không UTF-8 bỏ tên có dấu và lưu thành "download" không đuôi.)
 */
export function safeFileName(name: string): string {
  return name
    .normalize('NFD').replace(/\p{M}+/gu, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9._-]+/g, '')
    .replace(/_+/g, '_');
}
