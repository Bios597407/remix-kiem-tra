import React, { useState } from 'react';
import type { ExamConfig, GradeTabState, StudyGuideData } from '../../types/exam';
import type { TepHoSo } from '../../utils/goiHoSo';
import { buildStudyGuide, generateAIStudyGuide } from '../../utils/studyGuideBuilder';
import { useToast } from '../Toast';
import DeTheoMau from '../DeTheoMau';
import { Seg, Stamp, Tick } from '../Shell';

export interface Check { text: string; ok: boolean; note?: string }

interface KeyStepProps {
  config: ExamConfig;
  tab: GradeTabState;
  checks: Check[];
  files: TepHoSo[];
  onFiles: (files: TepHoSo[]) => void;
  onCode: (code: string) => void;
  onShuffle: () => void;
  onCompare: () => void;
  onPrint: () => void;
  onForm: () => void;
  onAzota: () => void;
}

export const KeyStep: React.FC<KeyStepProps> = ({ config, tab, checks, files, onFiles, onCode, onShuffle, onCompare, onPrint, onForm, onAzota }) => {
  const codes = tab.shuffledCodes ?? [];
  const variant = codes.find((c) => c.code === tab.activeExamCode) ?? codes[0];
  const names: Array<[TepHoSo, string, string]> = [
    ['maTran', 'Ma trận', 'theo mẫu'], ['dacTa', 'Bản đặc tả', 'theo mẫu'],
    ['de', 'Đề cho học sinh', `${codes.length} mã`], ['dapAn', 'Đáp án và hướng dẫn chấm', `${codes.length} mã`],
    ...(codes.length > 1 ? [['doiChieu', 'Bảng đối chiếu đáp án', 'các mã'] as [TepHoSo, string, string]] : []),
  ];
  return (
    <main className="body half">
      <section className="sheet" style={{ gridColumn: '1 / -1' }} aria-label="Đáp án và hướng dẫn chấm">
        {tab.keyApprovedAt && <Stamp date={tab.keyApprovedAt} />}
        <div className="row"><h2 style={{ fontSize: '1.25rem', fontWeight: 700 }}>Đáp án</h2>
          {codes.length > 1 && <Seg label="Mã đề" value={variant?.code ?? ''} options={codes.map((c) => [c.code, `Mã ${c.code}`])} onChange={onCode} />}</div>
        {variant && <div className="scroll" style={{ marginTop: 18 }}><DeTheoMau config={config} questions={variant.questions} examCode={variant.code} phan="answersOnly" /></div>}
      </section>

      <section className="card">
        <h2>Tải hồ sơ</h2>
        <p className="hint">Chọn tệp Word cần in hoặc nộp tổ. Chọn nhiều tệp thì tải về một gói nén.</p>
        <div className="list">
          {names.map(([id, name, note]) => (
            <label key={id} className="chk"><input type="checkbox" checked={files.includes(id)} onChange={(e) => onFiles(e.target.checked ? [...files, id] : files.filter((f) => f !== id))} />
              <span className="grow">{name}</span><span className="hint">{note}</span></label>
          ))}
        </div>
        <h2>Việc khác</h2>
        <div className="row" style={{ marginTop: 8 }}>
          <button type="button" className="btn" onClick={onShuffle}>Trộn mã đề</button>
          {codes.length > 1 && <button type="button" className="btn" onClick={onCompare}>Đối chiếu các mã</button>}
          <button type="button" className="btn" onClick={onPrint}>In hoặc lưu PDF</button>
          <button type="button" className="btn" onClick={onForm}>Sửa đầu đề, khổ giấy</button>
          <button type="button" className="btn" onClick={onAzota}>Xuất Azota, K12Online</button>
        </div>
      </section>

      <section className="card">
        <h2>Kiểm trước khi in</h2>
        <p className="hint">App tự đối chiếu, chưa khớp thì khóa nút tải.</p>
        <ul className="list">{checks.map((c) => <li key={c.text} className="mark"><Tick size={18} bad={!c.ok} /><span>{c.text}{c.note && <><br /><span className="hint">{c.note}</span></>}</span></li>)}</ul>
        <p className="hint" style={{ marginTop: 10 }}>App không thẩm định được kiến thức đúng hay sai. Phần đó Thầy/Cô phải đọc.</p>
        <StudyGuide config={config} tab={tab} />
      </section>
    </main>
  );
};

const StudyGuide: React.FC<{ config: ExamConfig; tab: GradeTabState }> = ({ config, tab }) => {
  const toast = useToast();
  const [ai, setAi] = useState<StudyGuideData>();
  const [busy, setBusy] = useState(false);
  const guide = ai ?? buildStudyGuide(config, tab.generatedQuestions);
  return (
    <details style={{ marginTop: 14 }}>
      <summary>Đề cương ôn tập</summary>
      <ul style={{ display: 'grid', gap: 8 }}>{guide.coreConcepts.map((c, i) => <li key={i}><b>{c.term}:</b> {c.definition}</li>)}</ul>
      <button type="button" className="btn" style={{ marginTop: 12 }} disabled={busy} onClick={async () => {
        setBusy(true);
        try { setAi(await generateAIStudyGuide(config, tab.generatedQuestions)); toast.success('Đã soạn xong đề cương ôn tập.'); }
        catch (error) { toast.error(`Chưa soạn được đề cương: ${error instanceof Error ? error.message : String(error)}`); }
        finally { setBusy(false); }
      }}>{busy ? 'Đang soạn...' : 'Nhờ AI soạn đề cương'}</button>
    </details>
  );
};

export default KeyStep;
