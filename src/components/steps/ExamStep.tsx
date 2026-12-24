import React, { useMemo, useState } from 'react';
import type { ExamConfig, GradeTabState, QuestionItem, SgkFigure, UploadedDocItem } from '../../types/exam';
import { LEVEL_NAMES, LEVELS, TYPES, bindToSlot, examSlots, type ExamSlot } from '../../utils/examPlan';
import { draftFlaw } from '../../services/aiGenerator';
import { canReadPages } from '../../services/sgkFigures';
import MathRenderer from '../../utils/mathRenderer';
import DeTheoMau from '../DeTheoMau';
import FigureLibrary from '../FigureLibrary';
import QuestionEditor from '../QuestionEditor';
import SgkPage from '../SgkPage';
import { Seg, Stamp } from '../Shell';

const PARTS = { NLC: 'Nhiều lựa chọn', DS: 'Đúng – Sai', TLN: 'Trả lời ngắn', TL: 'Tự luận' };
const vn = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

interface ExamStepProps {
  config: ExamConfig;
  tab: GradeTabState;
  mismatch?: string;
  figures: SgkFigure[];
  apiKey: string;
  progress?: string;
  choosing: boolean;
  onFigures: (update: (list: SgkFigure[]) => SgkFigure[]) => void;
  onAttach: (files: File[]) => void;
  onNeedKey: () => void;
  onSeen: (seen: Record<string, boolean>) => void;
  onQuestions: (list: QuestionItem[], message: string) => void;
  onRewrite: (planId: string) => Promise<void>;
  onSample?: () => void;
}

export const ExamStep: React.FC<ExamStepProps> = (p) => (p.choosing ? <Chooser {...p} /> : <Review {...p} />);

/** Trước khi soạn đề: chọn hình SGK mà AI được phép dùng. */
const Chooser: React.FC<ExamStepProps> = ({ tab, figures, apiKey, progress, onFigures, onAttach, onNeedKey }) => (
  <main className="body slim">
    <section className="card" style={{ padding: 28 }}>
      <h2 style={{ fontSize: '1.25rem' }}>Chọn hình cho đề</h2>
      <p className="hint">AI chỉ được ra câu trên hình Thầy/Cô đã duyệt. Đề 45 phút nên có 3 đến 6 hình. Không cần hình thì bấm Tạo đề luôn.</p>
      {!apiKey && <div className="note row" style={{ marginTop: 14 }}><span className="grow">Tạo đề cần mã Gemini. Mã chỉ lưu trong trình duyệt này.</span><button type="button" className="btn" onClick={onNeedKey}>Nhập mã Gemini</button></div>}
      {progress && <div role="status" style={{ marginTop: 18 }}><p><b>{progress}</b></p><div className="bar run" style={{ marginTop: 8 }}><span /></div></div>}
      <FigureLibrary docs={tab.uploadedDocs} figures={figures} apiKey={apiKey} onChange={onFigures} onAttach={onAttach} />
    </section>
  </main>
);

const Review: React.FC<ExamStepProps> = ({ config, tab, mismatch, onSeen, onQuestions, onRewrite }) => {
  const questions = tab.generatedQuestions;
  const seen = tab.seen ?? {};
  const slots = useMemo(() => new Map(examSlots(tab.cauList).map((s) => [s.key, s])), [tab.cauList]);
  const [view, setView] = useState('all');
  const [selected, setSelected] = useState(questions[0]?.planId ?? '');
  const [editing, setEditing] = useState<{ id: string; draft: QuestionItem; notice?: string }>();
  const [rewriting, setRewriting] = useState('');
  const [code, setCode] = useState(tab.activeExamCode ?? '101');
  const left = questions.filter((q) => !seen[q.planId!]).length;
  // Câu vừa đánh dấu xong vẫn nằm lại tới khi đổi bộ lọc, để danh sách không nhảy dưới tay
  const [pending, setPending] = useState<string[]>([]);
  const list = view === 'left' ? questions.filter((q) => pending.includes(q.planId!)) : questions;
  const parts = TYPES.filter((type) => [...slots.values()].some((s) => s.type === type));
  const current = questions.find((q) => q.planId === selected) ?? questions[0];
  const name = (q: QuestionItem) => { const s = slots.get(q.planId!); return s ? `Câu ${s.number} phần ${['I', 'II', 'III', 'IV'][parts.indexOf(s.type)]}` : 'Câu này'; };
  const docs = tab.uploadedDocs.filter(canReadPages);
  const variant = tab.shuffledCodes?.find((c) => c.code === code) ?? tab.shuffledCodes?.[0];

  const save = (q: QuestionItem): string | undefined => {
    try {
      const next = bindToSlot(q, slots.get(q.planId!)!, tab.chuDeList);
      const flaw = draftFlaw(next, questions.filter((x) => x.planId !== q.planId));
      if (flaw) return `Chưa lưu được: ${flaw}.`;
      onQuestions(questions.map((x) => (x.planId === q.planId ? next : x)), `Đã lưu ${name(q)}, các mã đề cập nhật theo.`);
      setEditing(undefined);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
  const dropFigure = (q: QuestionItem) => {
    const bare = { ...q, figure: undefined };
    if (draftFlaw(bare, [])) setEditing({ id: q.planId!, draft: bare, notice: 'Câu đang nhắc tới hình. Ghi dữ kiện thành lời rồi lưu thì hình mới được bỏ.' });
    else onQuestions(questions.map((x) => (x.planId === q.planId ? bare : x)), `Đã bỏ hình của ${name(q)}.`);
  };
  const swap = async (q: QuestionItem) => {
    setRewriting(q.planId!);
    try { await onRewrite(q.planId!); } finally { setRewriting(''); }
  };

  const main = (
    <section className="stack" style={{ gap: 12 }} aria-label="Đề kiểm tra">
      {mismatch && <p className="warn" role="alert">{mismatch}</p>}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <Seg label="Cách xem đề" value={view} options={[['all', `Cả đề (${questions.length})`], ['left', `Chưa xem (${left})`], ['print', 'Bản in']]}
          onChange={(v) => { setView(v); if (v === 'left') setPending(questions.filter((q) => !seen[q.planId!]).map((q) => q.planId!)); }} />
        {left > 0 && view !== 'print' && <button type="button" className="link" onClick={() => onSeen(Object.fromEntries(questions.map((q) => [q.planId!, true])))}>Đánh dấu đã xem hết</button>}
      </div>
      {tab.examApprovedAt && <Stamp flat date={tab.examApprovedAt} />}
      {view === 'print' && variant ? (
        <div className="sheet">
          {(tab.shuffledCodes?.length ?? 0) > 1 && <Seg label="Mã đề" value={variant.code} options={tab.shuffledCodes!.map((c) => [c.code, `Mã ${c.code}`])} onChange={setCode} />}
          <div className="scroll" style={{ marginTop: 16 }}><DeTheoMau config={config} questions={variant.questions} examCode={variant.code} phan="examOnly" /></div>
        </div>
      ) : list.length === 0 ? (
        <div className="card"><b>Đã xem hết {questions.length} câu.</b><p className="hint">Bấm Duyệt đề để sang phần đáp án.</p></div>
      ) : list.map((q) => {
        const slot = slots.get(q.planId!);
        const first = slot && slot.number === 1;
        const on = q.planId === current?.planId;
        return (
          <article key={q.planId} className={`q${on ? ' on' : ''}`} onClick={() => setSelected(q.planId!)}>
            {first && <h2 style={{ fontSize: '1rem', fontWeight: 700, padding: '10px 0 2px' }}>Phần {['I', 'II', 'III', 'IV'][parts.indexOf(slot.type)]}. {PARTS[slot.type]} ({vn([...slots.values()].filter((s) => s.type === slot.type).reduce((n, s) => n + s.score, 0))} điểm)</h2>}
            <div className="qh">
              <button type="button" className="pick" aria-pressed={on} onClick={() => setSelected(q.planId!)}>
                <b>Câu {slot?.number}</b>
                {slot && <Levels slot={slot} />}
                <span className="hint" title={q.topic}>{vn(q.score)} điểm. {q.topic}</span>
              </button>
              <label className="chk" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!!seen[q.planId!]} onChange={(e) => onSeen({ ...seen, [q.planId!]: e.target.checked })} />Đã xem</label>
            </div>
            <Question q={q} open={on} />
            {editing && editing.id === q.planId ? <QuestionEditor question={editing.draft} notice={editing.notice} onSave={save} onCancel={() => setEditing(undefined)} /> : on && (
              <div className="row" style={{ marginTop: 12 }}>
                <button type="button" className="btn" disabled={!!rewriting} onClick={() => setEditing({ id: q.planId!, draft: q })}>Sửa câu</button>
                <button type="button" className="btn" disabled={!!rewriting} onClick={() => swap(q)}>{rewriting === q.planId ? 'Đang viết câu khác...' : 'Đổi câu khác'}</button>
                {q.figure && <button type="button" className="btn" disabled={!!rewriting} onClick={() => dropFigure(q)}>Bỏ hình</button>}
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
  return docs.length && view !== 'print'
    ? <main className="body read"><SgkPage docs={docs} question={current} label={current ? name(current) : ''} />{main}</main>
    : <main className="body slim">{main}</main>;
};

const Levels: React.FC<{ slot: ExamSlot }> = ({ slot }) => <>
  {LEVELS.filter((l) => slot.items.some((c) => c.muc === l)).map((l) => <span key={l} className={`lv ${l}`}>{LEVEL_NAMES[l]}</span>)}
</>;

/** Nội dung một câu; mở ra thì thấy đáp án, lời giải và cách chấm. */
const Question: React.FC<{ q: QuestionItem; open: boolean }> = ({ q, open }) => (
  <>
    {q.passage && <p className="qt"><MathRenderer text={q.passage} /></p>}
    {q.question && <p className="qt"><MathRenderer text={q.question} /></p>}
    {q.figure && <img className="fig" src={q.figure.dataUrl} alt={q.figure.caption || q.figure.label || 'Hình của câu'} />}
    {q.type === 'mcq_single' && (
      <ul className={`opts${q.options?.some((o) => o.length > 44) ? ' one' : ''}`}>
        {q.options?.map((o, i) => <li key={i} className={open && 'ABCD'[i] === q.correctAnswer ? 'yes' : ''}>{'ABCD'[i]}. <MathRenderer text={o} /></li>)}
      </ul>
    )}
    {q.subItems?.length ? (
      <ul className="opts one">{q.subItems.map((s) => <li key={s.label}>{s.label}) <MathRenderer text={s.statement} />{open && <span className="yes"> ({s.isCorrect ? 'Đúng' : 'Sai'}, mức {s.level})</span>}</li>)}</ul>
    ) : null}
    {q.essayParts?.map((p, i) => <p key={p.positionId} className="qt">{'abcd'[i]}) <MathRenderer text={p.question} /></p>)}
    {open && (
      <div className="why">
        {q.type === 'short_answer' && <p><b>Đáp án: </b><MathRenderer text={String(q.correctAnswer)} /></p>}
        {q.essayParts?.length ? q.essayParts.map((p, i) => <p key={p.positionId}><b>{'abcd'[i]}) </b><MathRenderer text={p.answer} /></p>)
          : q.type === 'essay' && q.rubric?.length ? <ul>{q.rubric.map((r, i) => <li key={i}><span><MathRenderer text={r.detail} /></span><b>{vn(r.point)} điểm</b></li>)}</ul>
            : <p><b>Lời giải: </b><MathRenderer text={q.explanation || 'chưa có'} /></p>}
        {q.subItems?.some((s) => s.explanation) && <ul>{q.subItems.map((s) => s.explanation && <li key={s.label}><span>{s.label}) <MathRenderer text={s.explanation} /></span></li>)}</ul>}
      </div>
    )}
  </>
);

export default ExamStep;
