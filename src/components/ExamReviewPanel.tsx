import React, { useState } from 'react';
import { AlertTriangle, BookOpen, Database, DraftingCompass, CheckCircle, HelpCircle, Pencil, RotateCw, ShieldCheck, Undo2 } from 'lucide-react';
import type { CauItem, QuestionItem, UploadedDocItem } from '../types/exam';
import { openReview, type QuestionReview } from '../services/examReview';
import { examSlots, slotLabel } from '../utils/examPlan';
import { examProfile } from '../utils/examQuality';
import { LIGHT_MODELS } from '../utils/geminiModels';
import { formatAnswerToString } from '../utils/examShuffler';
import MathRenderer from '../utils/mathRenderer';
import EvidenceModal from './EvidenceModal';

export type Verdict = 'error' | 'warn' | 'ok' | 'kept' | 'none';
export function verdictOf(review?: QuestionReview): Verdict {
  if (!review) return 'none';
  if (!review.issues.length) return 'ok';
  if (review.accepted) return 'kept';
  return review.issues.some((i) => i.severity === 'error') ? 'error' : 'warn';
}

export interface ReviewActions {
  busy?: { key?: string; message: string };
  undoable: Set<string>;
  onReview: () => void;
  onRewrite: (keys: string[], fixing?: boolean) => void;
  onEdit: (key: string) => void;
  onKeep: (key: string) => void;
  onUndo: (key: string) => void;
  onBank: (key: string) => void;         // cất câu vào ngân hàng
  onDraw?: () => void;                 // mở xưởng bản vẽ (chỉ môn Công nghệ)
}
interface Props extends ReviewActions {
  questions: QuestionItem[];
  cauList: CauItem[];
  reviews?: Record<string, QuestionReview>;
  docs: UploadedDocItem[];
  technology?: boolean;
}

const LOOK: Record<Verdict, { name: string; chip: string; icon: typeof CheckCircle }> = {
  error: { name: 'Có lỗi', chip: 'bg-rose-100 text-rose-800 border-rose-300', icon: AlertTriangle },
  warn: { name: 'Cần xem', chip: 'bg-amber-100 text-amber-900 border-amber-300', icon: AlertTriangle },
  ok: { name: 'Đạt', chip: 'bg-emerald-100 text-emerald-800 border-emerald-300', icon: CheckCircle },
  kept: { name: 'Thầy giữ', chip: 'bg-blue-100 text-blue-800 border-blue-300', icon: CheckCircle },
  none: { name: 'Chưa kiểm', chip: 'bg-slate-100 text-slate-700 border-slate-300', icon: HelpCircle },
};
const HOW = { 'chữ': 'đã dò thấy trong tệp', 'ảnh': 'AI đã xem lại trang', 'không thấy': 'không thấy trong tệp', 'chưa dò': 'chưa dò lại' };

/** Kết quả thẩm định từng câu, căn cứ SGK, và các nút sửa, đổi câu. */
export const ExamReviewPanel: React.FC<Props> = ({ questions, cauList, reviews, docs, technology, busy, undoable, onReview, onRewrite, onEdit, onKeep, onUndo, onBank, onDraw }) => {
  const [onlyBad, setOnlyBad] = useState(false);
  const [showing, setShowing] = useState('');
  const rows = examSlots(cauList).flatMap((slot) => {
    const q = questions.find((x) => x.planId === slot.key);
    const review = q && openReview(reviews, q);
    return q ? [{ slot, q, review, verdict: verdictOf(review) }] : [];
  });
  if (!rows.length) return null;
  const count = (v: Verdict) => rows.filter((r) => r.verdict === v).length;
  const bad = rows.filter((r) => r.verdict === 'error').map((r) => r.slot.key);
  const visible = onlyBad ? rows.filter((r) => r.verdict !== 'ok' && r.verdict !== 'kept') : rows;
  const opened = rows.find((r) => r.slot.key === showing);
  const model = rows.find((r) => r.review?.model)?.review?.model;
  const skipped = rows.find((r) => r.review?.model)?.review?.skipped ?? [];
  const light = rows.filter((r) => LIGHT_MODELS.includes(r.q.draftedBy ?? '')).length;
  const writers = [...new Set(rows.map((r) => r.q.draftedBy).filter(Boolean))].join(', ');
  const profile = examProfile(rows.map((r) => r.q));
  const { A, B, C, D } = profile.answers;
  const small = 'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <section aria-label="Kiểm đề" className="no-print rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-blue-600" />
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">Kiểm đề và căn cứ SGK</h3>
          {(['error', 'warn', 'ok', 'kept', 'none'] as const).filter(count).map((v) => (
            <span key={v} data-verdict={v} className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${LOOK[v].chip}`}>{count(v)} {LOOK[v].name.toLowerCase()}</span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-slate-700">
            <input type="checkbox" checked={onlyBad} onChange={(e) => setOnlyBad(e.target.checked)} /> Chỉ hiện câu cần xem
          </label>
          {onDraw && (
            <button type="button" disabled={!!busy} onClick={onDraw} className={`${small} border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700`}>
              <DraftingCompass className="h-3 w-3" /> Thêm câu có bản vẽ
            </button>
          )}
          {bad.length > 0 && (
            <button type="button" disabled={!!busy} onClick={() => onRewrite(bad, true)} className={`${small} border-rose-600 bg-rose-600 text-white hover:bg-rose-700`}>
              <RotateCw className="h-3 w-3" /> Viết lại {bad.length} câu lỗi
            </button>
          )}
          <button type="button" disabled={!!busy} onClick={onReview} className={`${small} border-blue-600 bg-blue-600 text-white hover:bg-blue-700`}>
            <ShieldCheck className="h-3 w-3" /> {count('none') === rows.length ? 'Kiểm đề bằng AI' : 'Kiểm lại cả đề'}
          </button>
        </div>
      </div>
      {busy && <p role="status" className="mt-2 flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900"><RotateCw className="h-3.5 w-3.5 animate-spin" />{busy.message}</p>}
      <p className="mt-2 text-[11px] text-slate-600">
        AI giải lại từng câu khi không được xem đáp án, rồi app so với đề; một lượt riêng soát lỗi chuyên môn (trình tự công nghệ, tên gọi, mâu thuẫn với bài). Số câu theo mã gốc.{writers ? ` Mô hình soạn: ${writers}.` : ''}{model ? ` Mô hình kiểm: ${model}${writers === model ? ' (trùng mô hình soạn nên kém khách quan hơn)' : ''}.` : ''} AI vẫn có thể sai, Thầy quyết định cuối cùng.
      </p>
      {model && skipped.length > 0 && <p data-testid="skipped-models" className="mt-1 text-[11px] text-slate-600">Mô hình không dùng được với mã này: {skipped.map((s) => `${s.model} (${s.why})`).join(', ')}.</p>}
      {LIGHT_MODELS.includes(model ?? '') && <p data-testid="light-checker" role="alert" className="mt-1 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-900">
        Lượt kiểm này do mô hình nhẹ làm nên CHƯA đáng tin: câu ghi "Đạt" vẫn có thể sai đáp án, trùng ý hoặc lộ đáp án. Thầy tự đọc lại cả đề, hoặc bấm Kiểm lại cả đề khi mô hình tốt dùng lại được.
      </p>}
      {light > 0 && <p data-testid="light-model" className="mt-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
        {light} câu trong đề này do mô hình nhẹ viết vì các mô hình tốt đang không dùng được, chất lượng thường kém hơn. Nếu do hết lượt miễn phí trong ngày thì lượt mới có lại vào khoảng 14 đến 15 giờ chiều (giờ Việt Nam); lúc đó nên bấm Đổi câu hoặc tạo lại đề.
      </p>}
      <p data-testid="exam-profile" className="mt-1 text-[11px] font-semibold text-slate-700">
        {technology ? `${profile.context}/${profile.total} câu có lời dẫn từ 20 chữ trở lên, ${profile.data} câu có số liệu, ${profile.figures} câu có hình.` : ''}
        {A + B + C + D > 0 ? ` Đáp án phần nhiều lựa chọn: A ${A}, B ${B}, C ${C}, D ${D}.` : ''}
      </p>

      <ul className="mt-2 max-h-[560px] divide-y divide-slate-100 overflow-y-auto">
        {visible.map(({ slot, q, review, verdict }) => {
          const { chip, name, icon: Icon } = LOOK[verdict];
          const working = busy?.key === slot.key;
          return (
            <li key={slot.key} data-key={slot.key} data-verdict={verdict} className="flex flex-col gap-2 py-2.5 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 flex-1 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${chip}`}><Icon className="h-3 w-3" />{working ? 'Đang làm' : name}</span>
                  <span className="font-bold text-slate-900">{slotLabel(slot)}</span>
                  <span className="text-slate-600">{q.level}{slot.type !== 'TL' ? `. Đáp án ${formatAnswerToString(q)}` : ''}</span>
                </div>
                {q.drawing && <p className="mt-1 font-semibold text-indigo-700">Bản vẽ do app vẽ, đáp án tính bằng công thức; mỗi mã đề một bộ số.</p>}
                <div className="mt-1 line-clamp-2 text-slate-700"><MathRenderer text={q.question} /></div>
                {review?.issues.map((issue, i) => (
                  <p key={i} className={`mt-1 ${issue.severity === 'error' ? 'text-rose-800' : 'text-amber-900'}`}>• {issue.text}</p>
                ))}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {review?.evidence && (
                  <button type="button" onClick={() => setShowing(slot.key)} title={HOW[review.evidence.checked]} className={`${small} ${review.evidence.checked === 'không thấy' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'}`}>
                    <BookOpen className="h-3 w-3" /> {review.evidence.page ? `SGK trang ${review.evidence.page}` : 'Đoạn SGK'}
                    <span className="font-medium">({HOW[review.evidence.checked]})</span>
                  </button>
                )}
                <button type="button" disabled={!!busy} onClick={() => onEdit(slot.key)} className={`${small} border-slate-300 bg-white text-slate-700 hover:bg-slate-100`}><Pencil className="h-3 w-3" /> Sửa câu</button>
                <button type="button" disabled={!!busy} onClick={() => onRewrite([slot.key])} className={`${small} border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100`}><RotateCw className={`h-3 w-3 ${working ? 'animate-spin' : ''}`} /> Đổi câu</button>
                {(verdict === 'error' || verdict === 'warn') && <button type="button" disabled={!!busy} onClick={() => onKeep(slot.key)} className={`${small} border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100`}><CheckCircle className="h-3 w-3" /> Giữ nguyên</button>}
                <button type="button" onClick={() => onBank(slot.key)} className={`${small} border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100`}><Database className="h-3 w-3" /> Lưu vào ngân hàng</button>
                {undoable.has(slot.key) && <button type="button" disabled={!!busy} onClick={() => onUndo(slot.key)} className={`${small} border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200`}><Undo2 className="h-3 w-3" /> Lấy lại câu cũ</button>}
              </div>
            </li>
          );
        })}
        {!visible.length && <li className="py-6 text-center text-xs text-slate-600">Không còn câu nào cần xem.</li>}
      </ul>
      {opened?.review?.evidence && <EvidenceModal title={slotLabel(opened.slot)} evidence={opened.review.evidence} docs={docs} onClose={() => setShowing('')} />}
    </section>
  );
};

export default ExamReviewPanel;
