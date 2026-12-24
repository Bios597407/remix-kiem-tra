import React, { useRef, useState } from 'react';
import { X, Search, Plus, Trash2, ArrowRight, Database, Pencil, Download, Upload } from 'lucide-react';
import type { BankItem, CauItem, QuestionItem, SgkFigure } from '../types/exam';
import { LEVELS, LEVEL_NAMES, TYPES, TYPE_NAMES, bindToSlot, examSlots, slotLabel, type ExamSlot } from '../utils/examPlan';
import { formatAnswerToString } from '../utils/examShuffler';
import MathRenderer from '../utils/mathRenderer';
import ConfirmModal from './ConfirmModal';
import EditQuestionModal from './EditQuestionModal';
import { useToast } from './Toast';

interface Props {
  onClose: () => void;
  bank: BankItem[];
  subject: string;
  questions: QuestionItem[];                                             // đề đang mở
  cauList: CauItem[];
  onInsert: (key: string, question: QuestionItem) => string | undefined;   // trả về lời báo nếu chưa chèn được
  onDelete: (id: string) => void;
  onSave: (question: QuestionItem, id?: string) => Promise<void>;
  onImport: (raw: unknown) => Promise<number>;
}

type Dang = ExamSlot['type'];
const PART_NAMES = { part1: 'Phần I (TN 4 LC)', part2: 'Phần II (Đ/S)', part3: 'Phần III (Ngắn)', part4: 'Phần IV (Tự luận)' };
const DANG = { mcq_single: 'NLC', true_false_group: 'DS', short_answer: 'TLN', essay: 'TL' } as Record<string, Dang>;
const SCORE: Record<Dang, number> = { NLC: 0.25, DS: 1, TLN: 0.5, TL: 1 };
const field = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800';
const NO_FIGURES: SgkFigure[] = [];

/** Vị trí giả, để câu trong ngân hàng cũng phải đủ phương án, đáp án, hướng dẫn chấm như câu trong đề. */
function looseSlot(q: QuestionItem): ExamSlot {
  const type = DANG[q.type] ?? 'NLC';
  const item = (extra: Partial<CauItem>): CauItem => ({
    id: 'nganhang', noiDungId: '', dang: type, muc: LEVELS.find((m) => LEVEL_NAMES[m] === q.level) ?? 'Biet', diem: q.score, maYCCD: [], ...extra,
  } as CauItem);
  const items = type === 'DS' ? (q.subItems ?? []).map((s) => item({ y: s.label, muc: LEVELS.find((m) => LEVEL_NAMES[m] === s.level) }))
    : q.essayParts?.length ? q.essayParts.map((p, i) => item({ id: p.positionId, y: (['a', 'b', 'c', 'd'] as const)[i], cauSo: 1, diem: q.rubric?.[i]?.point ?? q.score / q.essayParts!.length }))
      : [item({})];
  return { key: '', type, number: 1, score: q.score, items: items.map((c) => ({ ...c, muc: c.muc ?? 'Biet' })) };
}
const blank = (type: Dang, muc: CauItem['muc'], topic: string): QuestionItem => ({
  id: `cau_${Date.now()}`, topic, level: LEVEL_NAMES[muc], question: '', explanation: '', correctAnswer: '', score: SCORE[type],
  part: ({ NLC: 'part1', DS: 'part2', TLN: 'part3', TL: 'part4' } as const)[type],
  type: ({ NLC: 'mcq_single', DS: 'true_false_group', TLN: 'short_answer', TL: 'essay' } as const)[type],
  ...(type === 'NLC' ? { options: ['', '', '', ''] } : {}),
  ...(type === 'DS' ? { subItems: (['a', 'b', 'c', 'd'] as const).map((l) => ({ id: l, label: l, statement: '', isCorrect: false, explanation: '', level: LEVEL_NAMES[muc] })) } : {}),
  ...(type === 'TL' ? { rubric: [{ step: '1', point: 0.5, detail: '' }, { step: '2', point: 0.5, detail: '' }] } : {}),
} as QuestionItem);

/** Chỉ những vị trí cùng dạng, cùng số ý thì câu này mới thay vào được. */
const fits = (q: QuestionItem, slot: ExamSlot) => slot.type === DANG[q.type]
  && (slot.type !== 'DS' || slot.items.length === q.subItems?.length)
  && (slot.type !== 'TL' || !slot.items.some((c) => c.y) || slot.items.length === q.essayParts?.length);

export const QuestionBankModal: React.FC<Props> = ({ onClose, bank, subject, questions, cauList, onInsert, onDelete, onSave, onImport }) => {
  const toast = useToast();
  const [term, setTerm] = useState('');
  const [type, setType] = useState('all');
  const [onlySubject, setOnlySubject] = useState(false);
  const [placing, setPlacing] = useState<{ id: string; key: string; error?: string }>();
  const [making, setMaking] = useState<{ type: Dang; muc: CauItem['muc']; topic: string }>();
  const [editing, setEditing] = useState<{ id?: string; question: QuestionItem }>();
  const [removing, setRemoving] = useState<BankItem>();
  const slots = questions.length ? examSlots(cauList).filter((s) => questions.some((q) => q.planId === s.key)) : [];
  const shown = bank.filter(({ question: q, subject: s }) => (type === 'all' || q.type === type) && (!onlySubject || s === subject)
    && [q.question, q.topic, s].join(' ').toLowerCase().includes(term.trim().toLowerCase())).sort((a, b) => b.savedAt - a.savedAt);

  const backupInput = useRef<HTMLInputElement>(null);
  const exportBackup = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'ra-de-kiem-tra', bank })], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: `Sao_luu_ngan_hang_cau_hoi_${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const importBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const count = await onImport(JSON.parse(await file.text()));
      if (count) toast.success(`Đã nạp ${count} câu vào Ngân hàng.`);
      else toast.error('Tệp này không phải bản sao lưu Ngân hàng của app.');
    } catch { toast.error('Không đọc được tệp sao lưu này.'); }
  };

  const startPlacing = ({ id, question: q }: BankItem) => {
    const list = slots.filter((s) => fits(q, s));
    if (!questions.length) { toast.info('Chưa có đề đang mở để chèn vào. Hãy tạo đề hoặc mở một đề trong Lịch sử trước.'); return; }
    if (!list.length) { toast.info('Đề đang mở không có câu nào cùng dạng và cùng số ý với câu này.'); return; }
    const best = list.find((s) => questions.find((x) => x.planId === s.key)?.level === q.level) ?? list[0];
    setPlacing({ id, key: best.key });
  };
  const place = (q: QuestionItem) => {
    const error = onInsert(placing!.key, q);
    if (error) setPlacing({ ...placing!, error }); else onClose();
  };
  const saveDraft = (draft: QuestionItem): string | undefined => {
    try {
      const q = bindToSlot(draft, looseSlot(draft), []);
      void onSave(q, editing?.id).then(() => toast.success('Đã lưu câu vào ngân hàng.'), () => undefined);
      return undefined;
    } catch (error) { return `Câu ${(error instanceof Error ? error.message : String(error)).replace(/^[^:]*: /, '')}.`; }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Ngân hàng câu hỏi" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between border-b px-6 py-4">
          <div className="flex items-center space-x-3">
            <div className="rounded-xl bg-blue-100 p-2.5 text-blue-700"><Database className="h-6 w-6" /></div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="font-bold text-slate-800 text-lg">Ngân hàng Câu hỏi Cá nhân</h3>
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800">{bank.length} câu hỏi</span>
              </div>
              <p className="text-xs text-slate-600">Cất câu hay để dùng lại, chèn vào đề đang soạn. Lưu trên trình duyệt này; đổi máy hoặc xóa dữ liệu trình duyệt thì mất, nên xuất sao lưu.</p>
            </div>
          </div>
          <button type="button" autoFocus aria-label="Đóng" onClick={onClose} className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b bg-slate-50 px-6 py-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input type="text" aria-label="Tìm câu hỏi" placeholder="Tìm theo nội dung, chủ đề..." value={term} onChange={(e) => setTerm(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs focus:border-blue-500 focus:outline-hidden" />
          </div>
          <select aria-label="Lọc dạng câu" value={type} onChange={(e) => setType(e.target.value)} className={field}>
            <option value="all">Tất cả dạng câu</option>
            {Object.entries(DANG).map(([id, d]) => <option key={id} value={id}>{TYPE_NAMES[d]}</option>)}
          </select>
          <label className="flex cursor-pointer items-center gap-1 text-xs font-semibold text-slate-700"><input type="checkbox" checked={onlySubject} onChange={(e) => setOnlySubject(e.target.checked)} /> Chỉ môn {subject}</label>
          <button type="button" onClick={() => setMaking({ type: 'NLC', muc: 'Biet', topic: '' })} className="flex cursor-pointer items-center space-x-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-blue-700">
            <Plus className="h-3.5 w-3.5" /><span>Thêm câu mới</span>
          </button>
        </div>

        {making && (
          <div className="flex flex-wrap items-end gap-2 border-b border-blue-200 bg-blue-50 px-6 py-3 text-[11px] font-bold text-slate-700">
            <label>Dạng câu<select className={`${field} mt-1 block`} value={making.type} onChange={(e) => setMaking({ ...making, type: e.target.value as Dang })}>{TYPES.map((t) => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}</select></label>
            <label>Mức<select className={`${field} mt-1 block`} value={making.muc} onChange={(e) => setMaking({ ...making, muc: e.target.value as CauItem['muc'] })}>{LEVELS.map((m) => <option key={m} value={m}>{LEVEL_NAMES[m]}</option>)}</select></label>
            <label className="min-w-[180px] flex-1">Bài / chủ đề<input className={`${field} mt-1 block w-full`} value={making.topic} onChange={(e) => setMaking({ ...making, topic: e.target.value })} /></label>
            <button type="button" onClick={() => { setEditing({ question: blank(making.type, making.muc, making.topic.trim() || subject) }); setMaking(undefined); }} className="cursor-pointer rounded-lg bg-blue-600 px-3.5 py-2 text-xs text-white hover:bg-blue-700">Soạn câu</button>
            <button type="button" onClick={() => setMaking(undefined)} className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">Thôi</button>
          </div>
        )}

        <div className="overflow-y-auto p-6 space-y-3">
          {!shown.length && (
            <div className="py-12 text-center text-slate-600">
              <Database className="mx-auto mb-2 h-12 w-12 text-slate-300" />
              <p className="text-sm font-medium">{bank.length ? 'Không có câu nào khớp.' : 'Chưa có câu hỏi nào trong ngân hàng.'}</p>
              {!bank.length && <p className="mt-1 text-xs">Ở tab ĐỀ KIỂM TRA, mục “Kiểm đề và căn cứ SGK”, bấm “Lưu vào ngân hàng” ở câu muốn giữ.</p>}
            </div>
          )}
          {shown.map((item) => {
            const { id, question: q } = item, list = slots.filter((s) => fits(q, s));
            const target = placing?.id === id ? list.find((s) => s.key === placing.key) : undefined;
            const replaced = target && questions.find((x) => x.planId === target.key);
            return (
              <div key={id} data-bank={id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700">{PART_NAMES[q.part]}</span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">{q.level}</span>
                    <span className="text-xs font-medium text-slate-600">{item.subject} {item.grade}. {q.topic}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => startPlacing(item)} title="Chèn câu này vào đề đang mở" className="flex cursor-pointer items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100"><span>Chèn vào đề</span><ArrowRight className="h-3 w-3" /></button>
                    <button type="button" onClick={() => setEditing({ id, question: q })} title="Sửa câu trong ngân hàng" className="cursor-pointer rounded-lg p-1 text-slate-500 hover:bg-slate-100"><Pencil className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => setRemoving(item)} title="Xóa khỏi ngân hàng" className="cursor-pointer rounded-lg p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
                <div className="mt-2 text-xs font-medium leading-relaxed text-slate-900 font-exam whitespace-pre-line"><MathRenderer text={q.question} /></div>
                {q.figure && <img src={q.figure.dataUrl} alt={q.figure.label || 'Hình kèm câu'} className="mt-2 max-h-32 rounded border border-slate-200" />}
                {q.options?.length === 4 && <div className="mt-2 grid grid-cols-1 gap-1 text-xs text-slate-700 sm:grid-cols-2">{q.options.map((o, i) => <div key={i} className={q.correctAnswer === 'ABCD'[i] ? 'font-bold text-emerald-700' : ''}><b>{'ABCD'[i]}.</b> <MathRenderer text={o} /></div>)}</div>}
                {q.subItems?.map((s) => <p key={s.label} className="mt-1 text-xs text-slate-700">{s.label}) <MathRenderer text={s.statement} /> <b className={s.isCorrect ? 'text-emerald-700' : 'text-rose-700'}>{s.isCorrect ? 'Đúng' : 'Sai'}</b></p>)}
                {q.type === 'short_answer' && <p className="mt-1 text-xs font-bold text-emerald-700">Đáp án: {formatAnswerToString(q)}</p>}
                {target && (
                  <div className="mt-3 space-y-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-slate-800">
                    <label className="block font-bold">Thay vào câu nào trong đề đang mở?
                      <select aria-label="Vị trí thay" className={`${field} mt-1 block w-full`} value={target.key} onChange={(e) => setPlacing({ id, key: e.target.value })}>
                        {list.map((s) => <option key={s.key} value={s.key}>{slotLabel(s)} (mức {questions.find((x) => x.planId === s.key)?.level})</option>)}
                      </select>
                    </label>
                    <p>Câu bị thay: <MathRenderer text={(replaced?.question ?? '').slice(0, 160)} /></p>
                    {replaced && target.type !== 'DS' && replaced.level !== q.level && <p className="font-semibold text-amber-900">Câu này soạn ở mức {q.level}, vị trí này cần mức {replaced.level}. Thầy xem lại trước khi thay.</p>}
                    {placing?.error && <p role="alert" className="font-semibold text-rose-800">{placing.error}</p>}
                    <div className="flex gap-2">
                      <button type="button" onClick={() => place(q)} className="cursor-pointer rounded-lg bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800">Thay câu này</button>
                      <button type="button" onClick={() => setPlacing(undefined)} className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold">Thôi</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-2xl border-t bg-slate-50 px-6 py-3">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={exportBackup} disabled={!bank.length} title="Tải toàn bộ câu trong ngân hàng thành một tệp" className="flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"><Download className="h-3.5 w-3.5" />Xuất sao lưu (JSON)</button>
            <button type="button" onClick={() => backupInput.current?.click()} title="Nạp lại câu từ tệp sao lưu, gộp với câu đang có" className="flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"><Upload className="h-3.5 w-3.5" />Nạp sao lưu</button>
            <input ref={backupInput} type="file" accept=".json" aria-label="Tệp sao lưu ngân hàng" onChange={(e) => void importBackup(e)} className="hidden" />
          </div>
          <button type="button" onClick={onClose} className="cursor-pointer rounded-lg border px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-white">Đóng</button>
        </div>
      </div>
      {editing && <div onKeyDown={(e) => e.stopPropagation()}><EditQuestionModal title="câu trong ngân hàng" note={`${editing.question.topic}. Mức ${editing.question.level}.`} question={editing.question} figures={NO_FIGURES} onSave={saveDraft} onClose={() => setEditing(undefined)} /></div>}
      <ConfirmModal isOpen={!!removing} title="Xóa câu này khỏi ngân hàng?" message={<p>{removing?.question.question.slice(0, 160)}</p>} confirmLabel="Xóa" cancelLabel="Hủy" isDestructive
        onConfirm={() => removing && onDelete(removing.id)} onClose={() => setRemoving(undefined)} />
    </div>
  );
};

export default QuestionBankModal;
