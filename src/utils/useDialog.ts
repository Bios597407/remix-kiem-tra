import { useEffect, useRef } from 'react';

const open: Array<{ close: () => void }> = [];      // cửa sổ mở sau cùng là cửa sổ được đóng bằng Esc

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.defaultPrevented) open.at(-1)?.close();
});

/** Gắn vào khung ngoài của cửa sổ: phím Esc đóng cửa sổ trên cùng, mở ra thì con trỏ vào cửa sổ, đóng thì trả về nút cũ. */
export function useDialog(label: string, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const me = { close: () => close.current() }, before = document.activeElement as HTMLElement | null;
    open.push(me);
    if (!ref.current?.contains(before)) ref.current?.focus({ preventScroll: true });
    return () => {
      open.splice(open.indexOf(me), 1);
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  return { ref, role: 'dialog', 'aria-modal': true, 'aria-label': label, tabIndex: -1 } as const;
}
