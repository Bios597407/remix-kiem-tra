import React, { useState } from 'react';
import { BrainCircuit, CheckCircle2, Pencil, RotateCw, XCircle } from 'lucide-react';
import {
  ANSWER_VERIFY_TITLE, AnswerVerifyItem, AnswerVerifyReport, MIN_CONFIRM_REASON_CHARS, normalizeReason,
} from '../utils/answerVerification';
import { PrincipleReviewState } from '../types/exam';

interface Props {
  report: AnswerVerifyReport;
  state?: PrincipleReviewState;
  onOpenQuestion?: (questionId: string) => void;
  onRerun?: () => void;
  onRerunChanged?: () => void;
  onConfirm?: (questionId: string, reason: string) => boolean;
}

/** Ô xác nhận "Tôi đã kiểm, đáp án đề đúng" — lí do bắt buộc. */
function ConfirmBox({ item, onConfirm }: { item: AnswerVerifyItem; onConfirm: (id: string, reason: string) => boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const len = normalizeReason(reason).length;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-0.5 rounded border border-emerald-400 bg-white px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
      >
        Tôi đã kiểm, đáp án đề đúng
      </button>
    );
  }
  return (
    <div className="mt-1 w-full space-y-1 rounded-lg border border-emerald-300 bg-emerald-50/60 p-2">
      <label className="block text-[11px] font-bold text-emerald-900">
        Lí do đáp án đề đúng (bắt buộc, ≥ {MIN_CONFIRM_REASON_CHARS} kí tự) — vd: AI đọc sai bảng/hình, AI dùng kiến thức ngoài chương trình…
      </label>
      <textarea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        rows={2}
        className="w-full rounded border border-emerald-300 bg-white p-1.5 text-[11px] text-slate-800"
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={len < MIN_CONFIRM_REASON_CHARS}
          onClick={() => { if (onConfirm(item.questionId, reason)) { setOpen(false); setReason(''); } }}
          className="rounded border border-emerald-500 bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
        >
          Xác nhận ({len}/{MIN_CONFIRM_REASON_CHARS})
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-[10px] font-bold text-slate-600 hover:underline cursor-pointer">Hủy</button>
        <span className="text-[10px] text-slate-600">Sửa câu/đáp án sau khi xác nhận thì xác nhận mất hiệu lực.</span>
      </div>
    </div>
  );
}

function Rows({ item }: { item: AnswerVerifyItem }) {
  if (!item.rows.length) return null;
  return (
    <table className="mt-1 w-full border-collapse text-[11px]">
      <thead>
        <tr className="text-left text-slate-600">
          <th className="border border-slate-200 px-1 py-0.5 font-bold">Ý</th>
          <th className="border border-slate-200 px-1 py-0.5 font-bold">Đáp án đề</th>
          <th className="border border-slate-200 px-1 py-0.5 font-bold">AI giải</th>
        </tr>
      </thead>
      <tbody>
        {item.rows.map((row, i) => (
          <tr key={i} className={row.ok ? '' : 'bg-rose-50 text-rose-900'}>
            <td className="border border-slate-200 px-1 py-0.5">{row.label}</td>
            <td className="border border-slate-200 px-1 py-0.5">{row.expected}</td>
            <td className="border border-slate-200 px-1 py-0.5">{row.ai}{row.noteOnly ? ' (chỉ ghi nhận)' : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Mục "AI giải lại đề" trong bảng kiểm định — còn câu lệch/chưa giải thì mọi đường xuất bị khóa. */
export const AnswerVerifySection: React.FC<Props> = ({ report, state, onOpenQuestion, onRerun, onRerunChanged, onConfirm }) => {
  const running = state?.status === 'running';
  const pending = report.items.filter((i) => i.state === 'unsolved' || i.state === 'stale').length;
  const mismatches = report.blocking.filter((i) => i.state === 'mismatch');
  const confirmed = report.items.filter((i) => i.state === 'confirmed');
  const noted = report.items.filter((i) => i.state === 'ok' && i.notes.length);
  return (
    <div
      data-testid="answer-verify"
      data-passed={report.passed ? 'true' : 'false'}
      className={`mt-3 rounded-xl border p-2.5 text-xs ${report.passed ? 'border-emerald-200 bg-emerald-50/50' : 'border-rose-200 bg-rose-50/60'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-start gap-1.5 font-bold text-slate-800">
          {report.passed ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> : <XCircle className="h-4 w-4 shrink-0 text-rose-600" />}
          <BrainCircuit className="h-4 w-4 shrink-0 text-indigo-600" />
          <span>{ANSWER_VERIFY_TITLE} — <span className={report.passed ? 'text-emerald-700' : 'text-rose-700'}>{report.passed ? 'Đạt' : 'Không đạt'}</span></span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {onRerunChanged && (pending > 0 || state?.status === 'failed') && (
            <button
              type="button"
              onClick={onRerunChanged}
              disabled={running}
              className="flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
            >
              <RotateCw className={`h-3.5 w-3.5 ${running ? 'animate-spin' : ''}`} />
              Giải lại các câu đã sửa ({pending})
            </button>
          )}
          {onRerun && (
            <button
              type="button"
              onClick={onRerun}
              disabled={running}
              className="flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
            >
              <RotateCw className={`h-3.5 w-3.5 ${running ? 'animate-spin' : ''}`} />
              {running ? 'AI đang giải…' : 'Giải lại đề'}
            </button>
          )}
        </div>
      </div>
      <p className="mt-1 text-[11px] text-slate-600">
        Một lượt AI riêng tự giải từng câu, KHÔNG được xem đáp án, giải thích, barem hay đoạn trích SGK; app so lời giải với đáp án đề.
        Lệch đáp án, có ≥ 2 phương án đúng, thiếu dữ kiện, hoặc kết quả số tự luận lệch quá 1% → khóa xuất.
      </p>
      {report.globalIssue && <p className="mt-1.5 font-semibold text-rose-900">{report.globalIssue}</p>}
      {!running && report.blocking.length > 0 && (
        <ul className="mt-1.5 space-y-2">
          {report.blocking.map((item) => (
            <li key={item.questionId} data-question={item.questionId} className="rounded-lg border border-rose-200 bg-white p-2 text-rose-900">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold">{item.where}:</span>
                <span>{item.problems.join('; ')}</span>
                {onOpenQuestion && (
                  <button
                    type="button"
                    onClick={() => onOpenQuestion(item.questionId)}
                    className="inline-flex items-center gap-0.5 rounded border border-rose-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    <Pencil className="h-2.5 w-2.5" /> Sửa
                  </button>
                )}
                {item.state === 'mismatch' && onConfirm && <ConfirmBox item={item} onConfirm={onConfirm} />}
              </div>
              <Rows item={item} />
              {item.aiReason && <p className="mt-1 text-[11px] text-slate-700"><span className="font-bold">Lí do của AI:</span> {item.aiReason}</p>}
            </li>
          ))}
        </ul>
      )}
      {!running && mismatches.length === 0 && report.blocking.length === 0 && !report.globalIssue && (
        <p className="mt-1.5 text-emerald-800">AI giải khớp đáp án đề ở mọi câu được so tự động.</p>
      )}
      {confirmed.length > 0 && (
        <details className="mt-1.5 text-slate-700">
          <summary className="cursor-pointer font-semibold">Giáo viên đã xác nhận đáp án đề đúng ({confirmed.length} câu)</summary>
          <ul className="mt-1 space-y-1 pl-4">
            {confirmed.map((item) => (
              <li key={item.questionId}>{item.where}: {item.problems.join('; ')} — <span className="font-semibold">Lí do GV:</span> {item.confirmReason}</li>
            ))}
          </ul>
        </details>
      )}
      {noted.length > 0 && (
        <details className="mt-1.5 text-slate-700">
          <summary className="cursor-pointer font-semibold">Ý không so tự động — chỉ ghi nhận, không khóa ({noted.length} câu)</summary>
          <ul className="mt-1 space-y-1 pl-4">
            {noted.map((item) => (
              <li key={item.questionId}>{item.where}: {item.notes.join('; ')}<Rows item={item} /></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
};

export default AnswerVerifySection;
