import React, { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { ChuDeItem, ExamConfig, StudyGuideData } from '../types/exam';
import MathRenderer from '../utils/mathRenderer';
import { generateAIStudyGuide, lessonsToReview } from '../utils/studyGuideBuilder';
import { usePrintSheet } from '../utils/usePrintSheet';
import { useToast } from './Toast';

const box = 'p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2';
const title = 'font-bold text-indigo-900';

/** Đề cương AI đã viết trong phiên này, theo lớp và phạm vi bài; đổi bài thì không dùng lại bản cũ. */
const written = new Map<string, StudyGuideData>();

/** Đề cương ôn tập: bài và yêu cầu cần đạt thật của đề, thêm phần AI viết khi giáo viên bấm. */
export const StudyGuideView: React.FC<{ config: ExamConfig; chuDeList: ChuDeItem[] }> = ({ config, chuDeList }) => {
  const toast = useToast();
  const sheet = usePrintSheet<HTMLDivElement>();
  const lessons = useMemo(() => lessonsToReview(config, chuDeList), [config, chuDeList]);
  const scope = JSON.stringify([config.grade, config.subject, lessons]);
  const [busy, setBusy] = useState('');
  const [, refresh] = useState(0);
  const guide = written.get(scope);

  const write = async () => {
    setBusy(scope);
    try {
      written.set(scope, await generateAIStudyGuide(config, lessons.map((l) => ({ ten: l.ten, yccd: l.levels.flatMap((v) => v.yccd.map((y) => `(${v.name}) ${y}`)) }))));
      refresh((n) => n + 1);
      toast.success('AI đã viết xong đề cương. Thầy đọc lại trước khi phát.');
    } catch (error) {
      toast.error(`Chưa viết được đề cương: ${error instanceof Error ? error.message : String(error)}`);
    } finally { setBusy(''); }
  };

  return (
    <div ref={sheet} className="print-sheet rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4 text-xs print:text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div>
          <h3 className="font-bold text-slate-800 text-sm uppercase">Đề Cương Ôn Tập môn {config.customSubject || config.subject} {config.grade}</h3>
          <p className="no-print text-slate-600">Bài học và yêu cầu cần đạt lấy từ ma trận đang soạn. Phần giảng giải do AI viết khi Thầy bấm nút.</p>
        </div>
        <button type="button" onClick={() => void write()} disabled={!!busy}
          className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white rounded-lg font-bold flex items-center gap-1 cursor-pointer">
          <Sparkles className="w-3.5 h-3.5" />
          {busy ? 'Đang viết...' : 'AI Tổng Hợp Cẩm Nang'}
        </button>
      </div>

      <div className={box}>
        <h4 className={title}>Nội dung cần ôn</h4>
        {!lessons.length && <p className="text-slate-600">Chưa có bài học nào. Nhập tên bài, yêu cầu cần đạt hoặc tải SGK ở phần trên.</p>}
        {lessons.map((l, i) => (
          <div key={i} className="page-break-inside-avoid">
            <p className="font-bold">{i + 1}. <MathRenderer text={l.ten} /></p>
            {!l.levels.length && <p className="pl-4 text-slate-600">Chưa ghi yêu cầu cần đạt.</p>}
            {l.levels.map((v) => (
              <div key={v.name} className="pl-4">
                <p className="font-semibold text-slate-700">{v.name}:</p>
                <ul className="list-disc pl-5">{v.yccd.map((y, k) => <li key={k}><MathRenderer text={y} /></li>)}</ul>
              </div>
            ))}
          </div>
        ))}
      </div>

      {guide && (
        <>
          {!!guide.coreConcepts.length && <div className={box}><h4 className={title}>Khái niệm trọng tâm</h4>
            <ul className="list-disc pl-5 space-y-1">{guide.coreConcepts.map((c, i) => <li key={i}><strong><MathRenderer text={c.term} />:</strong> <MathRenderer text={c.definition} /></li>)}</ul></div>}
          {!!guide.keyFormulas.length && <div className={box}><h4 className={title}>Công thức, quy tắc</h4>
            <ul className="list-disc pl-5 space-y-1">{guide.keyFormulas.map((f, i) => <li key={i}><strong><MathRenderer text={f.name} />:</strong> <MathRenderer text={f.formula} />{f.note && <>. <MathRenderer text={f.note} /></>}</li>)}</ul></div>}
          {!!guide.trapList?.length && <div className={box}><h4 className={title}>Chỗ dễ nhầm</h4>
            <ul className="list-disc pl-5 space-y-1">{guide.trapList.map((t, i) => <li key={i}><strong><MathRenderer text={t.trapType} />:</strong> <MathRenderer text={t.description} />{t.avoidanceTip && <> <em>Cách tránh:</em> <MathRenderer text={t.avoidanceTip} /></>}</li>)}</ul></div>}
          {!!guide.commonMistakes.length && <div className={box}><h4 className={title}>Lỗi hay gặp</h4>
            <ul className="list-disc pl-5 space-y-1">{guide.commonMistakes.map((m, i) => <li key={i}><MathRenderer text={m} /></li>)}</ul></div>}
          {!!guide.reviewTips.length && <div className={box}><h4 className={title}>Cách ôn</h4>
            <ul className="list-disc pl-5 space-y-1">{guide.reviewTips.map((m, i) => <li key={i}><MathRenderer text={m} /></li>)}</ul></div>}
          <p className="no-print text-slate-600">Phần này do AI viết, đọc lại trước khi phát cho học sinh. Tải lại trang thì phải viết lại.</p>
        </>
      )}
    </div>
  );
};

export default StudyGuideView;
