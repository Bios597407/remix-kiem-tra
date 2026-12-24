import React, { useEffect, useRef, useState } from 'react';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onCommit: (value: string) => void };

/** Ô chữ gõ không bị khựng: app chỉ dựng lại đề khi ngừng gõ một chút, rời ô hoặc đóng cửa sổ. */
export const TextField: React.FC<Props> = ({ value, onCommit, onBlur, ...rest }) => {
  const [text, setText] = useState<string>();
  const latest = useRef({ text, onCommit });
  latest.current = { text, onCommit };
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flush = () => {
    clearTimeout(timer.current);
    const now = latest.current;
    if (now.text === undefined) return;
    latest.current = { ...now, text: undefined };
    now.onCommit(now.text);
    setText(undefined);
  };
  const last = useRef(flush);
  last.current = flush;
  useEffect(() => () => last.current(), []);
  return (
    <input type="text" {...rest} value={text ?? value}
      onChange={(e) => { setText(e.target.value); clearTimeout(timer.current); timer.current = setTimeout(() => last.current(), 400); }}
      onBlur={(e) => { flush(); onBlur?.(e); }} />
  );
};

export default TextField;
