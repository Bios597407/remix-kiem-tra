import React, { useMemo, useRef, useState } from 'react';
import type { ChuDeItem, ExamConfig, GradeTabState, LuatConfig, NangLucItem, UploadedDocItem } from '../../types/exam';
import type { CurriculumTopic } from '../../data/curriculumStandards';
import { extractTextFromFile } from '../../utils/fileParser';
import { extractStructuredContentFromDocs } from '../../services/lessonAnalyzer';
import { cacheFileObject } from '../../utils/memoryManager';
import { inferSubjectAndTextbook } from '../../utils/subjectInference';
import { PRESETS } from '../../utils/cv7991Engine';
import { LEVELS, LEVEL_NAMES } from '../../utils/examPlan';
import { emptyLesson, isFiller, lessonsFromTopics, lessonsToText, type Lesson } from '../../utils/lessons';
import { useToast } from '../Toast';
import { BlurInput } from '../Shell';
import { CurriculumStandardModal } from '../CurriculumStandardModal';
import LuatConfigForm from '../LuatConfigForm';

const SUBJECTS = ['Công nghệ', 'Toán học', 'Ngữ văn', 'Tiếng Anh', 'Vật lý', 'Hóa học', 'Sinh học', 'Khoa học tự nhiên', 'Lịch sử & Địa lý',
  'Lịch sử', 'Địa lý', 'Tin học', 'Giáo dục công dân', 'Giáo dục Kinh tế & Pháp luật'];
const BOOKS = ['Kết nối tri thức với cuộc sống', 'Cánh diều', 'Chân trời sáng tạo', 'Tự do / Chung các bộ sách'];
const GRADES = ['12', '11', '10', '9', '8', '7', '6'];
const TITLES = ['ĐỀ KIỂM TRA GIỮA HỌC KỲ I', 'ĐỀ KIỂM TRA CUỐI HỌC KỲ I', 'ĐỀ KIỂM TRA GIỮA HỌC KỲ II', 'ĐỀ KIỂM TRA CUỐI HỌC KỲ II', 'ĐỀ KIỂM TRA THƯỜNG XUYÊN'];
const vn = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
const structure = (l: LuatConfig) => [
  l.nlcCount && `${l.nlcCount} nhiều lựa chọn`, l.dsCount && `${l.dsCount} Đúng – Sai`,
  l.tlnCount && `${l.tlnCount} trả lời ngắn`, l.tlCount && `${l.tlCount} ${l.tlUnit === 'y' ? 'ý' : 'câu'} tự luận`].filter(Boolean).join(', ');

interface DocsStepProps {
  hidden: boolean;
  config: ExamConfig;
  tab: GradeTabState;
  apiKey: string;
  lessons: Lesson[];
  lessonProblem?: string;
  otherGrades: Array<{ grade: string; docs: UploadedDocItem[]; hasExam: boolean }>;
  libraryOpen: boolean;
  onLibrary: (open: boolean) => void;
  onGrade: (grade: string) => void;
  onChange: (patch: Partial<GradeTabState>) => void;
  onLessons: (lessons: Lesson[]) => void;
  onLessonText: (text: { topicTitle: string; chapter: string; learningOutcomes: string }) => void;
  onAnalyzed: (patch: Partial<GradeTabState>, grade: string) => void;
  /** Nạp tệp; trả về lớp mà tệp được đưa vào. */
  onDocs: (docs: UploadedDocItem[], meta: ReturnType<typeof inferSubjectAndTextbook>) => string;
  onCopyDocs: (grade: string) => void;
  onNeedKey: () => void;
}

export const DocsStep: React.FC<DocsStepProps> = (props) => {
  const { config, tab, lessons, lessonProblem, onChange } = props;
  const live = useRef(props);
  live.current = props;
  const toast = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState('');
  const [over, setOver] = useState(false);
  const [editing, setEditing] = useState<number>();
  const docs = tab.uploadedDocs;
  const luat = tab.luat;

  const analyze = async (list: UploadedDocItem[]) => {
    setBusy('Đang đọc bài và yêu cầu cần đạt trong tài liệu...');
    try {
      const { config: now, apiKey } = live.current;
      const result = await extractStructuredContentFromDocs(list, now, apiKey, setBusy);
      if (result.generic) {
        toast.error(apiKey ? 'AI chưa đọc được bài nào trong tài liệu. Hãy thử đọc lại, hoặc bấm Thêm bài để nhập tay.'
          : 'Đọc bài tự động cần mã Gemini (mở "Thêm", chọn "Mã Gemini"). Chưa có mã thì bấm Thêm bài hoặc lấy từ thư viện.');
        return;
      }
      const topics: ChuDeItem[] = result.chuDeList;
      live.current.onAnalyzed({
        subject: result.mon, textbook: result.textbook, uploadedDocs: list, readingPassage: result.readingPassageStr,
        ...lessonsToText(lessonsFromTopics(topics)), chuDeList: topics, lessonsByHand: false,
      }, result.khoi || now.grade);
      toast.success('Đã đọc xong tài liệu. Hãy xem lại từng bài và yêu cầu cần đạt trước khi lập ma trận.');
    } catch (error) {
      toast.error(`Chưa đọc được tài liệu: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy('');
    }
  };

  const addFiles = async (files: File[]) => {
    if (!files.length || busy) return;
    const list = [...docs];
    const failed: string[] = [];
    for (const file of files) {
      setBusy(`Đang mở ${file.name}...`);
      try {
        const doc = { id: cacheFileObject(file), name: file.name, content: await extractTextFromFile(file), size: file.size };
        const old = list.findIndex((d) => d.name === file.name && d.size === file.size);
        if (old >= 0) list[old] = { ...doc, id: list[old].id }; else list.push(doc);
      } catch (error) {
        console.error('Không đọc được tệp', file.name, error);
        failed.push(file.name);
      }
    }
    setBusy('');
    if (failed.length) toast.error(`Không đọc được: ${failed.join(', ')}`);
    if (list.length === docs.length && failed.length) return;
    const byHand = !!tab.lessonsByHand && lessons.length > 0;
    const meta = inferSubjectAndTextbook(list.map((d) => d.content).join('\n\n'), list.map((d) => d.name).join(' '));
    const grade = props.onDocs(list, byHand ? { ...meta, grade: config.grade } : meta);
    if (byHand && grade === config.grade) toast.info('Đã thêm tài liệu. Bài và yêu cầu cần đạt Thầy/Cô tự nhập vẫn giữ nguyên.');
    // Chờ màn hình cập nhật sang đúng lớp rồi mới đọc bài
    else setTimeout(() => analyze(list), 0);
  };

  const detectAgain = () => {
    const meta = inferSubjectAndTextbook(docs.map((d) => d.content).join('\n\n'), docs.map((d) => d.name).join(' '));
    if (meta.grade && meta.grade !== config.grade) { props.onDocs(docs, meta); return; }
    onChange({ subject: meta.subject, textbook: meta.textbook });
    toast.success(`Theo tài liệu: môn ${meta.subject}, sách ${meta.textbook}.`);
  };

  const save = (index: number, lesson: Lesson) => {
    const next = [...lessons];
    next[index] = lesson;
    props.onLessons(next);
    setEditing(undefined);
  };
  const addTopics = (topics: CurriculumTopic[]) => {
    if (!topics.length) return;
    const names = new Set(lessons.map((l) => l.ten.toLowerCase()));
    const fresh = topics.filter((t) => !names.has(t.topicTitle.toLowerCase()));
    props.onLessons([...lessons, ...fresh.map((t) => ({
      ten: t.topicTitle, chuong: t.chapter, yccd: { Biet: t.outcomes.know, Hieu: t.outcomes.understand, VanDung: t.outcomes.apply },
    }))]);
    toast.success(`Đã thêm ${fresh.length} bài từ thư viện${fresh.length < topics.length ? `, bỏ ${topics.length - fresh.length} bài đã có` : ''}.`);
  };

  return (
    <main className="body half" hidden={props.hidden}>
      <section className="card">
        <h2>Kì kiểm tra</h2>
        <div className="grid2">
          <label className="fld">Môn
            <select value={tab.subject} onChange={(e) => onChange({ subject: e.target.value })}>
              {[...new Set([...SUBJECTS, tab.subject])].map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <label className="fld">Lớp
            <select value={config.grade} onChange={(e) => props.onGrade(e.target.value)}>{GRADES.map((g) => <option key={g}>{g}</option>)}</select>
          </label>
          <label className="fld">Bộ sách
            <select value={tab.textbook} onChange={(e) => onChange({ textbook: e.target.value })}>
              {[...new Set([...BOOKS, tab.textbook])].map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <label className="fld">Thời gian (phút)
            <BlurInput inputMode="numeric" value={String(tab.durationMinutes)} onCommit={(v) => { const n = Number(v); if (n >= 5 && n <= 300) onChange({ durationMinutes: n }); else toast.error('Thời gian làm bài từ 5 đến 300 phút.'); }} />
          </label>
          <label className="fld wide">Tên kì kiểm tra
            <BlurInput list="ten-ki" value={tab.examTitle} onCommit={(v) => onChange({ examTitle: v })} />
            <datalist id="ten-ki">{TITLES.map((t) => <option key={t} value={t} />)}</datalist>
          </label>
          <label className="fld wide">Trường
            <BlurInput value={config.schoolName} onCommit={(v) => onChange({ schoolName: v })} />
          </label>
        </div>
        {Number(config.grade) < 10 && <p className="note" style={{ marginTop: 14 }}>Công văn 7991 hướng dẫn ma trận, đặc tả cho cấp THPT. Với THCS, đây là vận dụng theo.</p>}
        {props.otherGrades.length > 0 && (
          <div className="row" style={{ marginTop: 14 }}>
            <span className="hint">Mỗi lớp giữ một bài riêng. Đang có:</span>
            {props.otherGrades.map((o) => <button key={o.grade} type="button" className="btn" onClick={() => props.onGrade(o.grade)}>Lớp {o.grade}{o.hasExam ? ', đã có đề' : ''}</button>)}
          </div>
        )}

        <h2>Cấu trúc đề</h2>
        <div role="radiogroup" aria-label="Cấu trúc đề">
          {Object.entries(PRESETS).map(([key, preset]) => (
            <label key={key} className="rad">
              <input type="radio" name="cau-truc" checked={luat.presetName === key} onChange={() => onChange({ luat: { ...preset.luat } })} />
              <span><b>{structure(preset.luat)}</b></span>
              <span className="hint">{[preset.luat.bietTarget, preset.luat.hieuTarget, preset.luat.vanDungTarget].map(vn).join(' – ')} điểm</span>
            </label>
          ))}
        </div>
        <p className="hint" style={{ marginTop: 8 }}>
          Ba số điểm là Biết, Hiểu, Vận dụng.{!PRESETS[luat.presetName ?? ''] && ` Đang dùng cấu trúc tự chỉnh: ${structure(luat)}.`}
        </p>
        <details>
          <summary>Chỉnh số câu, điểm và năng lực</summary>
          <LuatConfigForm luat={luat} nangLucList={tab.nangLucList} onChangeLuat={(l) => onChange({ luat: l })} onChangeNangLuc={(l: NangLucItem[]) => onChange({ nangLucList: l })} />
        </details>
      </section>

      <section className="card">
        <h2>Sách giáo khoa và tài liệu</h2>
        <input ref={picker} type="file" multiple accept=".pdf,.docx,.doc,.txt,.md,.csv,.png,.jpg,.jpeg,.webp" hidden aria-label="Chọn tệp tài liệu"
          onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <div className={`drop${over ? ' over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); addFiles([...e.dataTransfer.files]); }}>
          <button type="button" className={docs.length ? 'btn' : 'go'} disabled={!!busy} onClick={() => picker.current?.click()}>{docs.length ? 'Thêm tệp' : 'Tải SGK hoặc tài liệu'}</button>
          <p className="hint">PDF, Word, ảnh chụp trang sách hoặc văn bản. Có thể kéo thả nhiều tệp vào đây.</p>
        </div>
        {busy && <div role="status" style={{ marginTop: 14 }}><p><b>{busy}</b></p><div className="bar run" style={{ marginTop: 8 }}><span /></div></div>}
        <ul>
          {docs.map((doc) => (
            <li key={doc.id} className="file row">
              <div className="grow"><b>{doc.name}</b><p className="hint">{doc.size > 1e6 ? `${vn(Math.round(doc.size / 1e5) / 10)} MB` : `${Math.max(1, Math.round(doc.size / 1024))} KB`}</p></div>
              <button type="button" className="link" disabled={!!busy} aria-label={`Bỏ tệp ${doc.name}`} onClick={() => onChange({ uploadedDocs: docs.filter((d) => d.id !== doc.id) })}>Bỏ</button>
            </li>
          ))}
        </ul>
        {docs.length > 0 && (
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" className="btn" disabled={!!busy} onClick={() => analyze(docs)}>Đọc lại bài và yêu cầu cần đạt</button>
            <button type="button" className="link" disabled={!!busy} onClick={detectAgain}>Dò lại môn, lớp, bộ sách</button>
          </div>
        )}
        {!docs.length && props.otherGrades.filter((o) => o.docs.length).map((o) => (
          <div key={o.grade} className="row" style={{ marginTop: 10 }}>
            <span className="hint grow">Lớp {o.grade} đang có {o.docs.length} tệp.</span>
            <button type="button" className="btn" onClick={() => props.onCopyDocs(o.grade)}>Chép sang lớp {config.grade}</button>
          </div>
        ))}

        <h2>Bài kiểm tra trong đề</h2>
        <p className="hint">Mỗi bài cần có yêu cầu cần đạt trước khi lập ma trận.</p>
        {lessonProblem && <p className="warn" style={{ marginTop: 10 }}>{lessonProblem} Mở “Dán nhiều bài một lần” để sửa.</p>}
        <ul style={{ marginTop: 6 }}>
          {lessons.map((lesson, i) => {
            const all = LEVELS.flatMap((level) => lesson.yccd[level]), count = all.length, filler = all.filter(isFiller).length;
            return (
              <li key={i} className="unit">
                {editing === i ? <LessonEditor lesson={lesson} onSave={(l) => save(i, l)} onCancel={() => setEditing(undefined)} /> : (
                  <div className="row">
                    <span className="grow"><b style={{ fontWeight: 600 }}>{lesson.ten}</b>
                      <span className="hint" style={{ display: 'block', ...(count ? {} : { color: 'var(--red)' }) }}>
                        {count ? LEVELS.map((level) => `${lesson.yccd[level].length} ${LEVEL_NAMES[level]}`).join(', ') : 'Chưa có yêu cầu cần đạt'}
                      </span>
                      {filler > 0 && <span className="hint" style={{ display: 'block', color: 'var(--red)' }}>Có {filler} yêu cầu app tự điền cho đủ mức, hãy sửa theo sách.</span>}
                    </span>
                    <button type="button" className="link" aria-label={`Sửa ${lesson.ten}`} onClick={() => setEditing(i)}>Sửa</button>
                    <button type="button" className="link bad" aria-label={`Bỏ ${lesson.ten}`} onClick={() => { setEditing(undefined); props.onLessons(lessons.filter((_, k) => k !== i)); }}>Bỏ</button>
                  </div>
                )}
              </li>
            );
          })}
          {editing === lessons.length && <li className="unit"><LessonEditor lesson={emptyLesson(lessons.at(-1)?.chuong)} onSave={(l) => save(lessons.length, l)} onCancel={() => setEditing(undefined)} /></li>}
        </ul>
        <div className="row" style={{ marginTop: 14 }}>
          <button type="button" className="btn" onClick={() => setEditing(lessons.length)}>Thêm bài</button>
          <button type="button" className="btn" onClick={() => props.onLibrary(true)}>Lấy từ thư viện GDPT 2018</button>
        </div>
        <PasteLessons key={`${tab.topicTitle}|${tab.chapter}|${tab.learningOutcomes}`} text={lessonProblem ? { topicTitle: tab.topicTitle ?? '', chapter: tab.chapter ?? '', learningOutcomes: tab.learningOutcomes ?? '' }
          : tab.manualPlan || !tab.chuDeList.length ? { topicTitle: tab.topicTitle ?? '', chapter: tab.chapter ?? '', learningOutcomes: tab.learningOutcomes ?? '' } : lessonsToText(lessons)} onSave={props.onLessonText} />
        <details>
          <summary>Ngữ liệu đọc thêm cho AI{tab.readingPassage ? ` (${tab.readingPassage.length.toLocaleString('vi-VN')} kí tự)` : ''}</summary>
          <Passage key={tab.readingPassage} value={tab.readingPassage ?? ''} onSave={(readingPassage) => onChange({ readingPassage })} />
        </details>
      </section>

      {props.libraryOpen && <CurriculumLibrary config={config} onClose={() => props.onLibrary(false)} onApply={addTopics} />}
    </main>
  );
};

const CurriculumLibrary: React.FC<{ config: ExamConfig; onClose: () => void; onApply: (t: CurriculumTopic[]) => void }> = (p) => <CurriculumStandardModal isOpen {...p} />;

const Passage: React.FC<{ value: string; onSave: (v: string) => void }> = ({ value, onSave }) => {
  const [draft, setDraft] = useState(value);
  return (
    <div className="stack" style={{ gap: 10 }}>
      <textarea className="box" rows={7} aria-label="Ngữ liệu đọc thêm" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Đoạn văn bản, số liệu hoặc tình huống muốn AI dùng khi ra câu" />
      <div><button type="button" className="btn" disabled={draft === value} onClick={() => onSave(draft)}>Lưu ngữ liệu</button></div>
    </div>
  );
};

const PasteLessons: React.FC<{ text: { topicTitle: string; chapter: string; learningOutcomes: string }; onSave: DocsStepProps['onLessonText'] }> = ({ text, onSave }) => {
  const [draft, setDraft] = useState(text);
  const field = (key: keyof typeof draft) => ({ value: draft[key], onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setDraft({ ...draft, [key]: e.target.value }) });
  return (
    <details>
      <summary>Dán nhiều bài một lần</summary>
      <div className="stack" style={{ gap: 12 }}>
        <label className="fld">Tên bài, mỗi bài một dòng<textarea rows={3} {...field('topicTitle')} /></label>
        <label className="fld">Chương: một dòng chung, hoặc mỗi bài một dòng<textarea rows={2} {...field('chapter')} /></label>
        <label className="fld">Yêu cầu cần đạt
          <textarea rows={9} {...field('learningOutcomes')} placeholder={'[Tên bài]\nBiết:\n- Nêu được...\nHiểu:\n- Giải thích được...\nVận dụng:\n- Lập được...'} />
          <small>Ghi [Tên bài] rồi nhóm theo Biết, Hiểu, Vận dụng. Muốn chốt sẵn vị trí câu thì ghi cuối dòng, ví dụ (I.1) hoặc (II.1a).</small>
        </label>
        <div><button type="button" className="btn" disabled={!draft.topicTitle.trim()} onClick={() => onSave(draft)}>Dùng nội dung này</button></div>
      </div>
    </details>
  );
};

const LessonEditor: React.FC<{ lesson: Lesson; onSave: (l: Lesson) => void; onCancel: () => void }> = ({ lesson, onSave, onCancel }) => {
  const [ten, setTen] = useState(lesson.ten);
  const [chuong, setChuong] = useState(lesson.chuong);
  const [text, setText] = useState(() => Object.fromEntries(LEVELS.map((l) => [l, lesson.yccd[l].join('\n')])) as Record<(typeof LEVELS)[number], string>);
  const yccd = useMemo(() => Object.fromEntries(LEVELS.map((l) => [l, text[l].split('\n').map((s) => s.replace(/^\s*[-–•]\s*/, '').trim()).filter(Boolean)])) as Lesson['yccd'], [text]);
  const ready = !!ten.trim() && LEVELS.some((l) => yccd[l].length);
  return (
    <form className="edit" onSubmit={(e) => { e.preventDefault(); if (ready) onSave({ ten: ten.trim(), chuong: chuong.trim(), yccd }); }}>
      <label className="fld">Tên bài<input autoFocus value={ten} onChange={(e) => setTen(e.target.value)} placeholder="Bài 11. Quá trình sản xuất cơ khí" /></label>
      <label className="fld">Chương<input value={chuong} onChange={(e) => setChuong(e.target.value)} /></label>
      {LEVELS.map((level) => (
        <label key={level} className="fld"><span><span className={`lv ${level}`}>{LEVEL_NAMES[level]}</span> mỗi yêu cầu một dòng</span>
          <textarea rows={3} value={text[level]} onChange={(e) => setText({ ...text, [level]: e.target.value })} />
        </label>
      ))}
      <div className="row"><button type="submit" className="go" disabled={!ready}>Lưu bài</button><button type="button" className="btn" onClick={onCancel}>Bỏ sửa</button>
        {!ready && <span className="hint">Cần tên bài và ít nhất một yêu cầu.</span>}</div>
    </form>
  );
};

export default DocsStep;
