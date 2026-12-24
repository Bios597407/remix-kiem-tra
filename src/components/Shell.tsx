import React, { useEffect, useRef, useState } from 'react';

export const Tick: React.FC<{ size?: number; bad?: boolean }> = ({ size = 16, bad }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke={bad ? '#b3202a' : 'currentColor'} strokeWidth="2.6" aria-hidden="true">
    <path d={bad ? 'M4 4l8 8M12 4l-8 8' : 'M3 8.5l3.4 3.4L13 4.6'} />
  </svg>
);

export const Stamp: React.FC<{ date?: string; flat?: boolean }> = ({ date, flat }) => (
  <div className={`stamp${flat ? ' flat' : ''}`}>ĐÃ DUYỆT{date && <small>{date}</small>}</div>
);

export const Seg: React.FC<{ label: string; value: string; options: Array<[string, string]>; onChange: (v: string) => void }> = ({ label, value, options, onChange }) => (
  <div className="seg" role="group" aria-label={label}>
    {options.map(([id, text]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>)}
  </div>
);

export interface MenuItem { label: string; run: () => void }
interface TopBarProps {
  exam: string;
  saved: string;
  saveFailed: boolean;
  items: MenuItem[];
  scale: 'compact' | 'standard' | 'relaxed';
  onScale: (scale: 'compact' | 'standard' | 'relaxed') => void;
}

export const TopBar: React.FC<TopBarProps> = ({ exam, saved, saveFailed, items, scale, onScale }) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <header className="top">
      <h1>Ra đề kiểm tra</h1>
      <p className="hint desk">{exam}</p>
      <p className="hint" role="status" aria-live="off" style={{ marginLeft: 'auto', ...(saveFailed ? { color: 'var(--red)', whiteSpace: 'normal' } : {}) }}>{saved}</p>
      <button ref={button} type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>Thêm</button>
      {open && (
        <div className="menu" ref={box}>
          {items.map((item) => <button key={item.label} type="button" onClick={() => { setOpen(false); item.run(); }}>{item.label}</button>)}
          <fieldset>
            <legend>Cỡ chữ</legend>
            <Seg label="Cỡ chữ" value={scale} options={[['compact', 'Nhỏ'], ['standard', 'Vừa'], ['relaxed', 'Lớn']]} onChange={(v) => onScale(v as typeof scale)} />
          </fieldset>
        </div>
      )}
    </header>
  );
};

export const STEPS = ['Tài liệu', 'Ma trận', 'Đặc tả', 'Đề', 'Đáp án'];

export const StepNav: React.FC<{ step: number; done: boolean[]; onStep: (i: number) => void }> = ({ step, done, onStep }) => {
  const open = done.includes(false) ? done.indexOf(false) : 4;
  return (
    <nav className="steps" aria-label="Các bước ra đề">
      {STEPS.map((name, i) => {
        const now = i === step, locked = i > open;
        const note = done[i] ? (i ? 'Đã duyệt' : 'Đã đủ') : now ? 'Đang làm' : locked ? 'Chưa tới' : 'Chờ duyệt';
        return (
          <button key={name} type="button" disabled={locked} aria-current={now ? 'step' : undefined} aria-label={`Bước ${i + 1}, ${name}, ${note.toLowerCase()}`}
            className={`step${now && !done[i] ? ' now' : ''}${done[i] ? ' done' : ''}`} onClick={() => onStep(i)}>
            <span className="dot">{done[i] ? <Tick /> : i + 1}</span>
            <span><b>{name}</b><small>{note}</small></span>
          </button>
        );
      })}
    </nav>
  );
};

/** Ô nhập chỉ ghi khi rời ô hoặc nhấn Enter, để gõ dở không làm đổi ma trận và đề. */
export const BlurInput: React.FC<Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onCommit: (v: string) => void }> = ({ value, onCommit, ...rest }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => { if (draft.trim() !== value) onCommit(draft.trim()); };
  return <input {...rest} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />;
};
