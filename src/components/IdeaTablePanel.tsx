import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle, ChevronDown, ChevronUp, ListChecks, RotateCw } from 'lucide-react';
import type { CauItem, ChuDeItem } from '../types/exam';
import { LEVEL_NAMES, examSlots, slotLabel } from '../utils/examPlan';
import { editFrame, editIdea, ideaGroups, spareIdeas, swapIdea, tableGaps, unitLabel, unitsOf, fixAll, takeFix, type IdeaSource, type IdeaTable } from '../services/ideaTable';

interface Props {
  table: IdeaTable;
  cauList: CauItem[];
  chuDeList: ChuDeItem[];
  busy: boolean;
  onChange: (change: (table: IdeaTable) => IdeaTable) => void;
  onApprove: () => void;
  onRebuild: () => void;
}

const SOURCE: Record<IdeaSource, { name: string; look: string }> = {
  sgk: { name: 'Có trong tài liệu', look: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
  'mở rộng': { name: 'Mở rộng ngoài tài liệu', look: 'bg-blue-50 text-blue-800 border-blue-300' },
  'không thấy': { name: 'Không dò thấy đoạn trích', look: 'bg-amber-100 text-amber-900 border-amber-300' },
  'chưa dò': { name: 'Chưa dò được (tệp ảnh)', look: 'bg-slate-100 text-slate-700 border-slate-300' },
  'thầy ghi': { name: 'Thầy ghi', look: 'bg-purple-50 text-purple-800 border-purple-300' },
};
const box = 'w-full resize-none rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none disabled:border-transparent disabled:bg-slate-50';

/** Ô chữ tự cao theo nội dung; chỉ ghi vào bảng khi rời ô. */
const Words: React.FC<{ label: string; value: string; placeholder?: string; disabled?: boolean; onCommit: (value: string) => void }> = ({ label, value, placeholder, disabled, onCommit }) => {
  const [text, setText] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setText(value), [value]);
  useEffect(() => { const e = ref.current; if (e) { e.style.height = 'auto'; e.style.height = `${e.scrollHeight + 2}px`; } }, [text]);
  return <textarea ref={ref} rows={1} aria-label={label} title={label} className={box} value={text} placeholder={placeholder} disabled={disabled}
    onChange={(e) => setText(e.target.value)} onBlur={() => text !== value && onCommit(text)} />;
};

/** Bảng ý kiến thức: mỗi chỗ hỏi một ý, giáo viên sửa hoặc đổi rồi duyệt, sau đó AI mới viết câu. */
export const IdeaTablePanel: React.FC<Props> = ({ table, cauList, chuDeList, busy, onChange, onApprove, onRebuild }) => {
  const [open, setOpen] = useState(!table.used);
  useEffect(() => setOpen(!table.used), [table.used]);
  const slots = examSlots(cauList), groups = ideaGroups(cauList, chuDeList), units = unitsOf(slots);
  const gaps = tableGaps(table, groups), missing = gaps.reduce((n, g) => n + g.units.length, 0);
  const placed = units.flatMap((u) => table.ideas.find((i) => i.id === table.units[u.key]) ?? []);
  const withData = slots.filter((s) => (table.frames[s.key]?.data.match(/\d+/g) ?? []).length >= 2).length;
  const groupFor = (unit: string) => groups.find((g) => g.units.some((u) => u.key === unit))!;
  const locked = !!table.used || busy;
  const faults = table.used ? [] : Object.values(table.faults ?? {}).flat(), fixable = faults.filter((f) => f.fix).length;
  const Faults = (key: string) => (table.used ? [] : table.faults?.[key] ?? []).map((f, i) => (
    <div key={i} data-fault={key} className="mt-1.5 rounded-lg border border-rose-300 bg-rose-50 px-2 py-1.5 text-[11px] font-semibold text-rose-900">
      <p>{f.text}</p>
      {f.fix && <p className="mt-0.5 font-normal text-slate-800">Nên sửa thành: “{f.fix}” <button type="button" disabled={busy} onClick={() => onChange((t) => takeFix(t, key, f, groups))} className="ml-1 rounded border border-rose-600 bg-white px-1.5 py-0.5 font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-40 cursor-pointer">Dùng câu này</button></p>}
    </div>));
  const small = 'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';
  const approve = <button type="button" disabled={busy} onClick={onApprove} className={`${small} border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700`}><CheckCircle className="h-3.5 w-3.5" /> Duyệt bảng ý và viết đề</button>;

  return (
    <section id="idea-table" aria-label="Bảng ý kiến thức" className="no-print scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <ListChecks className="h-4 w-4 text-blue-600" />
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">Bảng ý kiến thức</h3>
          <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800">{placed.length}/{units.length} chỗ có ý</span>
          <span className="rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">{table.ideas.length - placed.length} ý dự phòng</span>
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${table.used ? SOURCE.sgk.look : SOURCE['không thấy'].look}`}>{table.used ? 'Đề đang có viết theo bảng này' : 'Chờ Thầy duyệt'}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {!table.used && <button type="button" disabled={busy} onClick={onRebuild} className={`${small} border-slate-300 bg-white text-slate-700 hover:bg-slate-100`}><RotateCw className="h-3.5 w-3.5" /> Lập lại bảng ý</button>}
          {!table.used && approve}
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`${small} border-slate-300 bg-white text-slate-700 hover:bg-slate-100`}>{open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />} {open ? 'Thu gọn' : 'Xem bảng'}</button>
        </div>
      </div>
      {open && <>
        <p className="mt-2 text-[11px] text-slate-600">
          Mỗi chỗ hỏi trong đề nhận một ý khác nhau. {table.used ? 'Muốn làm đề mới thì bấm TẠO ĐỀ VỚI AI để lập bảng khác.' : 'Thầy sửa thẳng vào ô, hoặc chọn ý khác; duyệt xong AI mới viết câu, và chỉ viết đúng ý đã giao.'}
          {' '}{placed.filter((i) => i.source === 'sgk').length} ý dò thấy trong tài liệu, {placed.filter((i) => i.source === 'mở rộng').length} ý mở rộng, {withData} câu có số liệu.{table.model ? ` Mô hình tách ý: ${table.model}.` : ''}
        </p>
        {missing > 0 && !table.used && <p role="alert" className="mt-2 flex gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Tài liệu chưa đủ ý khác nhau cho {missing} chỗ: {gaps.map((g) => `${g.lesson}, mức ${g.level} (${g.units.map(unitLabel).join(', ')})`).join('; ')}. Thầy ghi thêm ý vào ô trống, nạp thêm nội dung bài, hoặc bớt câu ở ma trận. Để trống thì AI tự chọn ý, dễ bị trùng.</span>
        </p>}
        {faults.length > 0 && <div role="alert" data-testid="idea-faults" className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-900">
          <span>Soát chuyên môn thấy {faults.length} chỗ sai. Sửa ở đây thì câu hỏi viết ra mới đúng.</span>
          {fixable > 0 && <button type="button" disabled={busy} onClick={() => onChange((t) => fixAll(t, groups))} className={`${small} border-rose-600 bg-rose-600 text-white hover:bg-rose-700`}>Sửa cả {fixable} chỗ theo đề nghị</button>}
        </div>}
        {table.audited === false && !table.used && <p role="alert" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">Lượt soát chuyên môn bằng AI chưa chạy được, mới chỉ có phần dò bằng mã. Thầy đọc kĩ các ý trước khi duyệt.</p>}
        <ul className="mt-2 max-h-[620px] divide-y divide-slate-200 overflow-y-auto pr-1">
          {slots.map((slot) => {
            const frame = table.frames[slot.key] ?? { context: '', data: '', figure: '' };
            const setFrame = (patch: Partial<typeof frame>) => onChange((t) => editFrame(t, slot.key, patch));
            return (
              <li key={slot.key} data-slot={slot.key} className="py-3">
                <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-bold text-slate-900">{slotLabel(slot)}</span>
                  <span className="text-slate-600">{[...new Set(unitsOf([slot]).map((u) => groupFor(u.key).lesson))].join('; ')}</span>
                  {frame.figure && <span className="font-semibold text-indigo-700">Dùng hình SGK</span>}
                </div>
                <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                  <label className="block text-[11px] font-semibold text-slate-600">Bối cảnh<Words label={`Bối cảnh ${slotLabel(slot)}`} value={frame.context} placeholder="AI tự chọn" disabled={locked} onCommit={(context) => setFrame({ context })} /></label>
                  <label className="block text-[11px] font-semibold text-slate-600">Số liệu<Words label={`Số liệu ${slotLabel(slot)}`} value={frame.data} placeholder="Không có" disabled={locked} onCommit={(data) => setFrame({ data, use: undefined })} />{frame.use && <span className="font-normal">Dùng để: {frame.use}</span>}</label>
                </div>
                {Faults(`${slot.key}#`)}
                <div className="mt-2 space-y-2">
                  {unitsOf([slot]).map((unit) => {
                    const idea = table.ideas.find((i) => i.id === table.units[unit.key]);
                    const spares = locked ? [] : spareIdeas(table, unit.key, groups);
                    return (
                      <div key={unit.key} data-unit={unit.key} className={`rounded-lg border p-2 ${idea ? 'border-slate-200 bg-slate-50' : 'border-amber-300 bg-amber-50'}`}>
                        <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-bold text-slate-900">{unit.y ? `Ý ${unit.y}` : 'Ý hỏi'}</span>
                          <span className="text-slate-600">{LEVEL_NAMES[unit.cau.muc]}</span>
                          {idea ? <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${SOURCE[idea.source].look}`}>{SOURCE[idea.source].name}</span> : <span className="font-bold text-amber-900">Chưa có ý</span>}
                          {spares.length > 0 && (
                            <select aria-label={`Đổi ý cho ${unitLabel(unit.key)}`} value="" onChange={(e) => e.target.value && onChange((t) => swapIdea(t, unit.key, e.target.value))} className="max-w-full rounded-lg border border-purple-200 bg-white px-1.5 py-1 text-[11px] font-semibold text-purple-700 sm:max-w-[260px]">
                              <option value="">Chọn ý khác ({spares.length})</option>
                              {spares.map((s) => <option key={s.id} value={s.id}>{s.text}</option>)}
                            </select>
                          )}
                        </div>
                        <Words label={`Ý kiến thức của ${unitLabel(unit.key)}`} value={idea?.text ?? ''} placeholder="Thầy ghi ý muốn hỏi ở đây" disabled={locked} onCommit={(words) => onChange((t) => editIdea(t, unit.key, words, groups))} />
                        {idea?.quote && <p className="mt-1 text-[11px] text-slate-600">Tài liệu: “{idea.quote}”</p>}
                        {Faults(unit.key)}
                        {table.clash[unit.key] && !table.used && <p className="mt-1 text-[11px] font-semibold text-amber-900">{table.clash[unit.key]}</p>}
                      </div>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ul>
        {!table.used && <div className="mt-3 flex justify-end border-t border-slate-100 pt-3">{approve}</div>}
      </>}
    </section>
  );
};

export default IdeaTablePanel;
