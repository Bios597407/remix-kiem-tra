import { useEffect, useRef } from 'react';

type Page = 'A4' | 'Letter';
interface Sheet { element: () => HTMLElement | null; page: () => Page }
const sheets: Sheet[] = [];       // tờ mở sau cùng (cửa sổ trên cùng) là tờ được in

const drop = () => {
  document.getElementById('print-root')?.remove();
  delete document.documentElement.dataset.printing;
};

// Cửa sổ xem trước cao đúng bằng màn hình nên in thẳng sẽ mất phần cuộn: lúc in, chép tờ giấy ra ngoài cửa sổ.
window.addEventListener('beforeprint', () => {
  drop();
  const sheet = sheets.at(-1), element = sheet?.element();
  if (!sheet || !element) return;
  const root = document.createElement('div');
  root.id = 'print-root';
  if (sheet.page() === 'Letter') root.append(Object.assign(document.createElement('style'), { textContent: '@page { size: Letter; }' }));
  root.append(element.cloneNode(true));
  document.body.append(root);
  document.documentElement.dataset.printing = '';
});
window.addEventListener('afterprint', drop);

/** Gắn vào tờ giấy đang xem: nút In và Ctrl+P đều in trọn tờ này, không lẫn khung app. */
export function usePrintSheet<T extends HTMLElement>(page: Page = 'A4') {
  const ref = useRef<T>(null), size = useRef(page);
  size.current = page;
  useEffect(() => {
    const sheet: Sheet = { element: () => ref.current, page: () => size.current };
    sheets.push(sheet);
    return () => { sheets.splice(sheets.indexOf(sheet), 1); };
  }, []);
  return ref;
}
