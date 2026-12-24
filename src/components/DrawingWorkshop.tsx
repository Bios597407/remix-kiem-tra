import React, { useMemo, useState } from 'react';
import { DraftingCompass, RotateCw, X } from 'lucide-react';
import type { CauItem, ChuDeItem, QuestionItem } from '../types/exam';
import { LEVEL_NAMES, examSlots, slotLabel, yccdItemsAt, type ExamSlot } from '../utils/examPlan';
import { KINDS, asksFor, kindOf, newSpec, paramError, pickStatements, type DrawingSpec, type Params } from '../utils/drawings';
import { drawnContent, type DrawnType } from '../utils/drawingCanvas';

interface Props {
  questions: QuestionItem[];
  cauList: CauItem[];
  chuDeList: ChuDeItem[];
  codes: string[];
  onInsert: (key: string, spec: DrawingSpec) => string | undefined;   // trả về lời báo nếu chưa đưa vào được
  onClose: () => void;
}

const field = 'w-full rounded-lg border border-slate-300 bg-white p-2 text-xs font-medium text-slate-800';
const levelsOf = (slot: ExamSlot) => slot.items.map((c) => c.muc);

function makeSpec(slot: ExamSlot, kindId: string, askId: string, seed: number): DrawingSpec | undefined {
  const kind = kindOf(kindId);
  if (slot.type === 'DS') { const ids = pickStatements(kind, levelsOf(slot), seed); return ids && newSpec(kindId, ids, seed); }
  const list = asksFor(kind, slot.items[0].muc, slot.type as DrawnType);
  const ask = list.find((a) => a.id === askId) ?? list[0];
  return ask && newSpec(kindId, [ask.id], seed);
}

/** Xưởng bản vẽ: chọn vị trí câu, dạng hình, bộ số; xem trước hình và đáp án của từng mã đề rồi đưa vào đề. */
export const DrawingWorkshop: React.FC<Props> = ({ questions, cauList, chuDeList, codes, onInsert, onClose }) => {
  const slots = useMemo(() => examSlots(cauList).filter((s) => s.type !== 'TL'), [cauList]);
  const [state, setState] = useState(() => {
    const seed = Math.floor(Math.random() * 1e6);
    return { key: slots[0]?.key ?? '', kindId: KINDS[0].id, seed, spec: slots[0] && makeSpec(slots[0], KINDS[0].id, '', seed) };
  });
  const [error, setError] = useState('');
  const slot = slots.find((s) => s.key === state.key);
  const kind = kindOf(state.kindId);
  const change = (next: { key?: string; kindId?: string; askId?: string; seed?: number }) => {
    const key = next.key ?? state.key, kindId = next.kindId ?? state.kindId, seed = next.seed ?? state.seed;
    const target = slots.find((s) => s.key === key)!;
    setError('');
    setState({ key, kindId, seed, spec: makeSpec(target, kindId, next.askId ?? state.spec?.asks[0] ?? '', seed) });
  };
  const { spec } = state;
  const invalid = spec && paramError(kind, spec.params, spec.asks);
  const names = codes.length ? codes : ['101'];
  const shown = useMemo(() => {
    if (!spec || !slot || invalid) return [];
    return names.map((code, i) => ({ code, ...drawnContent(spec, slot.type as DrawnType, i) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, slot, invalid, names.join()]);
  if (!slot) return null;

  const units = chuDeList.flatMap((c) => c.noiDung);
  const about = [...new Set(slot.items.map((c) => `${c.noiDungId}|${c.muc}`))].map((x) => {
    const [id, muc] = x.split('|') as [string, CauItem['muc']], nd = units.find((n) => n.id === id);
    return { ten: nd?.ten ?? id, muc: LEVEL_NAMES[muc], yccd: yccdItemsAt(nd, muc, cauList.filter((c) => c.noiDungId === id && c.muc === muc)).map((y) => y.noiDung) };
  });
  const base = shown[0];
  const answer = (q: (typeof shown)[number]) => (slot.type === 'NLC' ? `${q.correctAnswer} (${q.options?.['ABCD'.indexOf(String(q.correctAnswer))]?.replace(/\.$/, '')})` : String(q.correctAnswer));
  const setParam = (name: string, value: string) => { setError(''); setState({ ...state, spec: { ...spec!, params: { ...spec!.params, [name]: Number(value.replace(',', '.')) } as Params } }); };

  return (
    <div role="dialog" aria-modal="true" aria-label="Xưởng bản vẽ" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div className="flex items-center gap-2">
            <DraftingCompass className="h-5 w-5 text-indigo-600" />
            <div>
              <h3 className="font-bold text-slate-800">Xưởng bản vẽ cơ khí</h3>
              <p className="text-xs text-slate-600">App vẽ hình theo thông số và tính đáp án bằng công thức. Mỗi mã đề một bộ số.</p>
            </div>
          </div>
          <button type="button" autoFocus aria-label="Đóng" onClick={onClose} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>

        <div className="grid gap-4 overflow-y-auto p-5 lg:grid-cols-[300px_1fr]">
          <div className="space-y-3 text-xs">
            <label className="block font-bold text-slate-700">Thay vào câu
              <select className={`${field} mt-1`} value={state.key} onChange={(e) => change({ key: e.target.value })}>
                {slots.map((s) => <option key={s.key} value={s.key}>{slotLabel(s)} ({[...new Set(levelsOf(s))].map((m) => LEVEL_NAMES[m]).join(', ')})</option>)}
              </select>
            </label>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-700">
              {about.map((a, i) => <p key={i}><b>{a.ten}, {a.muc}:</b> {a.yccd.join('; ') || 'chưa có yêu cầu cần đạt'}</p>)}
              <p className="mt-1 text-amber-800">Thầy xem câu có đo đúng yêu cầu này không; app chỉ giữ đúng dạng, mức và điểm.</p>
            </div>
            <fieldset>
              <legend className="mb-1 font-bold text-slate-700">Dạng hình</legend>
              <div className="grid grid-cols-2 gap-1.5">
                {KINDS.map((k) => (
                  <button key={k.id} type="button" aria-pressed={k.id === state.kindId} onClick={() => change({ kindId: k.id, askId: '' })}
                    className={`rounded-lg border px-2 py-2 text-left text-[11px] font-bold cursor-pointer ${k.id === state.kindId ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'}`}>{k.name}</button>
                ))}
              </div>
            </fieldset>
            {spec && slot.type !== 'DS' && (
              <label className="block font-bold text-slate-700">Hỏi về
                <select className={`${field} mt-1`} value={spec.asks[0]} onChange={(e) => change({ askId: e.target.value })}>
                  {asksFor(kind, slot.items[0].muc, slot.type as DrawnType).map((a) => <option key={a.id} value={a.id}>{a.name(spec.params)}</option>)}
                </select>
              </label>
            )}
            {spec && (
              <fieldset>
                <legend className="mb-1 font-bold text-slate-700">Thông số của mã gốc (mm)</legend>
                <div className="grid grid-cols-2 gap-1.5">
                  {kind.fields.map((f) => (
                    <label key={f.key} className="text-[11px] text-slate-600">{f.name}
                      <input type="number" step={f.step} value={Number.isFinite(spec.params[f.key]) ? spec.params[f.key] : ''} onChange={(e) => setParam(f.key, e.target.value)} className={`${field} p-1.5`} />
                    </label>
                  ))}
                </div>
                <button type="button" onClick={() => change({ seed: state.seed + 1 })} className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1.5 text-[11px] font-bold text-purple-700 hover:bg-purple-100"><RotateCw className="h-3 w-3" /> Bộ số khác</button>
              </fieldset>
            )}
          </div>

          <div className="min-w-0 space-y-3">
            {!spec && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">Dạng hình này chưa đủ câu hỏi ở các mức của câu đang chọn. Hãy chọn câu khác hoặc dạng hình khác.</p>}
            {(invalid || error) && <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs font-semibold text-rose-800">{invalid || error}</p>}
            {base && (
              <>
                <div className="rounded-xl border border-slate-200 p-3 text-sm text-slate-900">
                  <p className="mb-2">{base.question}</p>
                  <img data-testid="drawing" src={base.figure!.dataUrl} alt={kind.name} className="mx-auto max-h-80 max-w-full" />
                  {base.options && <ol className="mt-2 grid gap-1 sm:grid-cols-2">{base.options.map((o, i) => <li key={i} className={'ABCD'[i] === base.correctAnswer ? 'font-bold text-emerald-700' : ''}>{'ABCD'[i]}. {o}</li>)}</ol>}
                  {base.subItems?.map((s) => <p key={s.label} className="mt-1">{s.label}) {s.statement} <b className={s.isCorrect ? 'text-emerald-700' : 'text-rose-700'}>{s.isCorrect ? 'Đúng' : 'Sai'}</b></p>)}
                  {slot.type === 'TLN' && <p className="mt-1 font-bold text-emerald-700">Đáp án: {String(base.correctAnswer)}</p>}
                  <p className="mt-2 text-xs text-slate-600">Lời giải: {base.explanation}</p>
                </div>
                {shown.length > 1 && (
                  <div>
                    <p className="mb-1 text-xs font-bold text-slate-700">Các mã đề khác</p>
                    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {shown.slice(1).map((v) => (
                        <li key={v.code} className="rounded-lg border border-slate-200 p-2 text-[11px] text-slate-700">
                          <img src={v.figure!.dataUrl} alt={`${kind.name}, mã ${v.code}`} className="mx-auto h-24 object-contain" />
                          <b>Mã {v.code}:</b> {slot.type === 'NLC' ? v.options?.['ABCD'.indexOf(String(v.correctAnswer))]?.replace(/\.$/, '') : answer(v)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3">
          <p className="min-w-0 flex-1 truncate text-xs text-slate-600">Câu bị thay: {questions.find((q) => q.planId === slot.key)?.question}</p>
          <button type="button" onClick={onClose} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Hủy</button>
          <button type="button" disabled={!base} onClick={() => { const problem = onInsert(slot.key, spec!); if (problem) setError(problem); else onClose(); }}
            className="cursor-pointer rounded-lg bg-indigo-600 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40">Đưa vào {slotLabel(slot)}</button>
        </div>
      </div>
    </div>
  );
};

export default DrawingWorkshop;
