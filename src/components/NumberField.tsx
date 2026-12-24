import React, { useState } from 'react';

interface Props {
  value: number;
  min: number;
  max: number;
  step?: number;
  onCommit: (value: number) => void;
  className?: string;
  ariaLabel?: string;
}

const show = (value: number) => String(value).replace('.', ',');

/** Ô số: gõ, xóa thoải mái; chỉ nhận khi rời ô, bấm Enter hoặc phím mũi tên. Ngoài khoảng thì đưa về giới hạn, để trống thì giữ số cũ. */
export const NumberField: React.FC<Props> = ({ value, min, max, step = 1, onCommit, className, ariaLabel }) => {
  const [text, setText] = useState<string>();
  const round = (v: number) => Math.round(Math.min(max, Math.max(min, v)) * 1000) / 1000;
  const parse = (raw: string) => {
    const v = Number(raw.trim().replace(',', '.'));
    return raw.trim() && Number.isFinite(v) ? round(Number.isInteger(step) ? Math.round(v) : v) : value;
  };
  const commit = (v: number) => { setText(undefined); if (v !== value) onCommit(v); };
  return (
    <input
      type="text" inputMode={Number.isInteger(step) ? 'numeric' : 'decimal'} role="spinbutton"
      aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} aria-label={ariaLabel}
      title={`Từ ${show(min)} đến ${show(max)}. Phím mũi tên lên, xuống để tăng, giảm.`}
      max={max}
      value={text ?? show(value)}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { if (text !== undefined) commit(parse(text)); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit(parse(text ?? show(value)));
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          commit(round(parse(text ?? show(value)) + (e.key === 'ArrowUp' ? step : -step)));
        }
      }}
      className={className}
    />
  );
};

export default NumberField;
