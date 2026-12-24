import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { STEPS, StepNav, TopBar } from './components/Shell';
import DocsStep from './components/steps/DocsStep';
import MatrixStep from './components/steps/MatrixStep';
import SpecStep from './components/steps/SpecStep';
import ExamStep from './components/steps/ExamStep';
import KeyStep, { type Check } from './components/steps/KeyStep';
import ApiKeyModal from './components/ApiKeyModal';
import ConfirmModal from './components/ConfirmModal';
import PrintPreviewModal, { type PrintDocType } from './components/PrintPreviewModal';
import StandardExamExporterModal from './components/StandardExamExporterModal';
import { AzotaExportModal } from './components/AzotaExportModal';
import { ShuffleModal } from './components/ShuffleModal';
import { MasterComparisonMatrixView } from './components/MasterComparisonMatrixView';
import { useToast } from './components/Toast';
import ErrorBoundary from './components/ErrorBoundary';
import type { CauItem, ExamConfig, GradeTabState, LuatConfig, QuestionItem, SgkFigure, ShuffleOptions, UploadedDocItem } from './types/exam';
import { generateExamQuestions, resolveApiKey, rewriteQuestion } from './services/aiGenerator';
import { bindToSlot, examPlanError, examSlots } from './utils/examPlan';
import { essayReleaseError } from './utils/essayAssessment';
import { generateCauAllocation } from './utils/cv7991Engine';
import { TEACHER_POSITION, buildManualAssessmentPlan } from './utils/manualAssessmentPlan';
import { runCv7991Audit } from './utils/cv7991Audit';
import { initializeAndClearModelCache } from './utils/geminiModels';
import { downloadStandaloneSingleFileHtml } from './utils/singleFileBundle';
import { cacheFileObject } from './utils/memoryManager';
import { extractTextFromFile } from './utils/fileParser';
import { saveDraft, type Draft } from './utils/draftStore';
import { SAMPLE_CHUDE_LIST, SAMPLE_QUESTIONS_CV7991 } from './data/sampleExamCv7991';
import { generateShuffledCodes } from './utils/examShuffler';
import { exportHoSoDocx } from './utils/hoSoMau';
import { downloadDe } from './utils/deMau';
import { taiHoSo, type TepHoSo } from './utils/goiHoSo';
import { lessonsFromTopics, lessonsToText, readLessons, type Lesson } from './utils/lessons';

const STORAGE_KEY_API_KEY = 'exam_ai_gemini_key_v2';

function getSystemAcademicYear(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  return month >= 9 ? `${year} - ${year + 1}` : `${year - 1} - ${year}`;
}

const DEFAULT_LUAT: LuatConfig = {
  nlcCount: 12,
  nlcPrice: 0.25,
  dsCount: 4,
  dsSubItems: 4,
  dsPricePerSub: 0.25,
  tlnCount: 0,
  tlnPrice: 0.5,
  tlCount: 3,
  tlUnit: 'cau',
  tlPrice: 1.0,
  bietTarget: 4.0,
  hieuTarget: 3.0,
  vanDungTarget: 3.0,
  tolerance: 0,
  presetName: '3-4-3',
  showTlnColumnsIfZero: false,
  groupYccdMode: 'by_level',
  showQuestionColInSpec: false,
};

const DEFAULT_CONFIG: ExamConfig = {
  schoolName: 'TRƯỜNG THPT VÕ TRƯỜNG TOẢN',
  examTitle: 'ĐỀ KIỂM TRA ĐỊNH KÌ GIỮA HỌC KỲ I',
  examType: 'Kiểm tra định kì',
  gradeLevel: 'THPT',
  grade: '11',
  subject: 'Công nghệ',
  customSubject: '',
  textbook: 'Kết nối tri thức với cuộc sống',
  durationMinutes: 45,
  totalScore: 10,
  academicYear: getSystemAcademicYear(),
  departmentName: 'SỞ GIÁO DỤC & ĐÀO TẠO TPHCM',
  officialExamType: 'Đề chính thức',
  showOfficialBadge: true,
  pageCountText: '2',
  durationNote: '(không kể thời gian phát đề)',
  luat: DEFAULT_LUAT,
  nangLuc: [],
  uploadedDocs: [],
  sectionCounts: {
    part1: 12,
    part2: 4,
    part3: 0,
    part4: 3,
  },
};

const DEFAULT_SHUFFLE: Partial<ShuffleOptions> = { variantCount: 4, namingPreset: '101' };
const today = () => new Date().toLocaleDateString('vi-VN');
const levelOf = (grade: string) => (Number(grade) >= 10 ? 'THPT' as const : 'THCS' as const);

/** Bỏ đề đang có cùng mọi dấu duyệt đi theo đề. */
const noExam = {
  examOrigin: undefined, generatedQuestions: [], shuffledCodes: [], activeExamCode: '101',
  seen: undefined, examApprovedAt: undefined, keyApprovedAt: undefined,
} satisfies Partial<GradeTabState>;

const blankTab = (grade: string, like?: GradeTabState): GradeTabState => ({
  ...noExam,
  grade,
  subject: like?.subject ?? DEFAULT_CONFIG.subject,
  textbook: like?.textbook ?? DEFAULT_CONFIG.textbook,
  examTitle: like?.examTitle ?? 'ĐỀ KIỂM TRA GIỮA HỌC KỲ I',
  durationMinutes: like?.durationMinutes ?? DEFAULT_CONFIG.durationMinutes,
  schoolName: like?.schoolName,
  academicYear: like?.academicYear,
  appUiScale: like?.appUiScale,
  luat: like?.luat ?? DEFAULT_LUAT,
  nangLucList: [],
  chuDeList: [],
  cauList: [],
  uploadedDocs: [],
  examRevision: 0,
});

/** Đề mẫu Toán 12, gắn vào đúng ma trận mà app dựng từ cấu trúc mặc định. */
const sampleTab = (like?: GradeTabState): GradeTabState => {
  const cauList = generateCauAllocation(SAMPLE_CHUDE_LIST, DEFAULT_LUAT).cauList;
  const questions = examSlots(cauList).map((slot, i) => bindToSlot(SAMPLE_QUESTIONS_CV7991[i], slot, SAMPLE_CHUDE_LIST));
  return {
    ...blankTab('12', like),
    subject: 'Toán học',
    durationMinutes: 90,
    luat: DEFAULT_LUAT,
    chuDeList: SAMPLE_CHUDE_LIST,
    cauList,
    examOrigin: { grade: '12', subject: 'Toán học' },
    generatedQuestions: questions,
    shuffledCodes: generateShuffledCodes(questions, DEFAULT_SHUFFLE, '12'),
  };
};

function updateExamInputs(previous: GradeTabState, next: GradeTabState): GradeTabState {
  const keys = (tab: GradeTabState) => [
    tab.grade, tab.subject, tab.textbook, tab.durationMinutes, tab.topicTitle, tab.chapter,
    tab.knowledgeScope, tab.learningOutcomes, tab.readingPassage, tab.uploadedDocs,
    tab.chuDeList, tab.nangLucList, tab.luat, tab.manualPlan,
  ];
  if (JSON.stringify(keys(previous)) === JSON.stringify(keys(next))) return next;

  const hadExam = previous.generatedQuestions.length > 0;
  const scopeChanged = previous.subject !== next.subject || previous.textbook !== next.textbook;
  const allocationsChanged = (before: LuatConfig, after: LuatConfig) =>
    before.nlcCount !== after.nlcCount || before.nlcPrice !== after.nlcPrice
    || before.dsCount !== after.dsCount || before.dsSubItems !== after.dsSubItems
    || before.dsPricePerSub !== after.dsPricePerSub || before.tlnCount !== after.tlnCount
    || before.tlnPrice !== after.tlnPrice || before.tlCount !== after.tlCount
    || before.tlUnit !== after.tlUnit || before.tlPrice !== after.tlPrice
    || before.bietTarget !== after.bietTarget || before.hieuTarget !== after.hieuTarget
    || before.vanDungTarget !== after.vanDungTarget || before.tolerance !== after.tolerance;
  const clearMatrix = (scopeChanged || (previous.manualPlan && allocationsChanged(previous.luat, next.luat)))
    && previous.chuDeList === next.chuDeList;
  return {
    ...next,
    ...(clearMatrix ? { chuDeList: [], cauList: [], unsolvableReason: undefined } : {}),
    examRevision: previous.examRevision + 1,
    ...noExam,
    examNeedsRegeneration: previous.examNeedsRegeneration || hadExam,
  };
}

const hasWork = (tab?: GradeTabState) => !!tab && (tab.uploadedDocs.length > 0 || tab.chuDeList.length > 0 || !!tab.topicTitle);

export default function App({ draft }: { draft?: Draft }) {
  const toast = useToast();
  useEffect(() => { initializeAndClearModelCache(); }, []);

  // Mỗi lớp giữ một bài riêng. Bản mới nhất nằm trong latest để các việc chạy lâu (đọc tệp, gọi AI) không ghi đè bằng bản cũ.
  const [grade, setGrade] = useState(draft?.activeGrade ?? DEFAULT_CONFIG.grade);
  const [tabs, setTabs] = useState<Record<string, GradeTabState>>(() => draft?.tabStates ?? { [DEFAULT_CONFIG.grade]: blankTab(DEFAULT_CONFIG.grade) });
  const latest = useRef(tabs);
  const latestGrade = useRef(grade);
  useLayoutEffect(() => { latestGrade.current = grade; }, [grade]);
  const write = useCallback((next: Record<string, GradeTabState>) => { latest.current = next; setTabs(next); }, []);
  const put = (g: string, patch: Partial<GradeTabState>) => write({ ...latest.current, [g]: { ...(latest.current[g] ?? blankTab(g)), ...patch } });
  const tab = tabs[grade] ?? blankTab(grade);
  const step = Math.min(tab.step ?? 0, 4);
  const goTo = (i: number, g = grade) => { put(g, { step: i }); toast.clear(); window.scrollTo(0, 0); };

  const [apiKey, setApiKey] = useState(() => localStorage.getItem(STORAGE_KEY_API_KEY) || (import.meta.env.VITE_GEMINI_API_KEY as string) || '');
  const key = resolveApiKey(apiKey);
  const [allFigures, setAllFigures] = useState<SgkFigure[]>(draft?.figures ?? []);
  const figures = useMemo(() => {
    const ids = new Set(tab.uploadedDocs.map((d) => d.id));
    return allFigures.filter((f) => ids.has(f.docId));
  }, [allFigures, tab.uploadedDocs]);

  const config: ExamConfig = useMemo(() => ({
    ...DEFAULT_CONFIG,
    gradeLevel: levelOf(grade),
    grade,
    subject: tab.subject,
    textbook: tab.textbook,
    examTitle: tab.examTitle,
    durationMinutes: tab.durationMinutes,
    schoolName: tab.schoolName ?? DEFAULT_CONFIG.schoolName,
    academicYear: tab.academicYear ?? DEFAULT_CONFIG.academicYear,
    appUiScale: tab.appUiScale ?? 'standard',
    topicTitle: tab.topicTitle,
    chapter: tab.chapter,
    knowledgeScope: tab.knowledgeScope,
    learningOutcomes: tab.learningOutcomes,
    readingPassage: tab.readingPassage,
    luat: tab.luat,
    nangLuc: tab.nangLucList,
    uploadedDocs: tab.uploadedDocs,
    figures: figures.filter((f) => f.approved),
    sectionCounts: { part1: tab.luat.nlcCount, part2: tab.luat.dsCount, part3: tab.luat.tlnCount, part4: tab.luat.tlCount },
  }), [grade, tab, figures]);
  useEffect(() => { document.documentElement.setAttribute('data-ui-scale', config.appUiScale ?? 'standard'); }, [config.appUiScale]);

  // Dựng ma trận khi nội dung hoặc cấu trúc đổi; mở lại trang, chuyển lớp hay hoàn tác thì giữ nguyên ma trận đang có
  const allocated = useRef(new Map(Object.entries(tabs).filter(([, t]) => t.cauList.length).map(([g, t]) => [g, { chuDeList: t.chuDeList, luat: t.luat }])));
  useEffect(() => {
    const { chuDeList, luat } = tab;
    const last = allocated.current.get(grade);
    if (last?.chuDeList === chuDeList && last.luat === luat) return;
    allocated.current.set(grade, { chuDeList, luat });
    if (tab.manualPlan || !chuDeList.length) return;
    const { cauList, unsolvableReason } = generateCauAllocation(chuDeList, luat);
    put(grade, { cauList: cauList ?? [], unsolvableReason });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.chuDeList, tab.luat, tab.manualPlan, grade]);

  const restore = (g: string, before: GradeTabState) => {
    allocated.current.set(g, { chuDeList: before.chuDeList, luat: before.luat });
    write({ ...latest.current, [g]: before });
  };
  /** Sửa bài đang làm. Nếu việc sửa làm mất đề, ma trận hoặc dấu duyệt thì báo ngay, kèm nút hoàn tác. */
  const change = (patch: Partial<GradeTabState>, message?: string, g = grade) => {
    const before = latest.current[g] ?? blankTab(g);
    const after = updateExamInputs(before, { ...before, ...patch });
    write({ ...latest.current, [g]: after });
    const lost = before.generatedQuestions.length && !after.generatedQuestions.length ? 'đề cũ không còn khớp nên phải tạo lại'
      : before.approvedMatrixRevision === before.examRevision && after.examRevision !== before.examRevision ? 'ma trận phải duyệt lại' : '';
    if (lost || message) toast.undo(`${message ?? 'Đã đổi'}${lost ? `, ${lost}` : ''}.`, () => restore(g, before));
  };

  // Tự lưu vào trình duyệt này: tải lại trang hoặc lỡ đóng thẻ không mất bài
  const [saved, setSaved] = useState({ text: draft ? 'Đã mở lại bài đang làm' : '', failed: false });
  const pendingSave = useRef<(() => void) | undefined>(undefined);
  const untouched = useRef(true);
  useEffect(() => {
    if (untouched.current) { untouched.current = false; return; }
    const run = () => {
      pendingSave.current = undefined;
      saveDraft({ gradeLevel: levelOf(grade), activeGrade: grade, activeTabs: Object.keys(tabs), tabStates: tabs, figures: allFigures })
        .then(() => setSaved({ text: `Đã tự lưu ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`, failed: false }))
        .catch((error) => {
          console.warn('Tự lưu lỗi:', error);
          setSaved({ text: 'Chưa tự lưu được. Hãy tải Word trước khi đóng trang.', failed: true });
        });
    };
    pendingSave.current = run;
    const timer = setTimeout(run, 500);
    return () => clearTimeout(timer);
  }, [grade, tabs, allFigures]);
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden') pendingSave.current?.(); };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, []);

  // Lớp, tài liệu, bài
  const openGrade = (g: string) => {
    if (!latest.current[g]) write({ ...latest.current, [g]: blankTab(g, tab) });
    setGrade(g);
  };
  const receiveDocs = (docs: UploadedDocItem[], meta: { grade?: string; subject?: string; textbook?: string }) => {
    const target = meta.grade || grade;
    if (target === grade && tab.lessonsByHand) { put(grade, { uploadedDocs: docs }); return target; }
    if (target !== grade) {
      const had = new Set(tab.uploadedDocs.map((d) => d.id));
      put(grade, { uploadedDocs: tab.uploadedDocs.filter((d) => !docs.some((x) => x.id === d.id)) });
      const there = latest.current[target] ?? blankTab(target, tab);
      write({ ...latest.current, [target]: updateExamInputs(there, {
        ...there, subject: meta.subject || there.subject, textbook: meta.textbook || there.textbook,
        uploadedDocs: [...there.uploadedDocs.filter((d) => !had.has(d.id)), ...docs],
      }) });
      setGrade(target);
      toast.info(`Tài liệu này là của lớp ${target}${meta.subject ? `, môn ${meta.subject}` : ''} nên đã chuyển sang lớp ${target}.`);
      return target;
    }
    change({ uploadedDocs: docs, chuDeList: [], cauList: [], manualPlan: false, unsolvableReason: undefined, subject: meta.subject || tab.subject, textbook: meta.textbook || tab.textbook });
    return target;
  };
  /** Thêm tệp chỉ để cắt hình: ma trận, đặc tả và dấu duyệt giữ nguyên. */
  const attachDocs = async (files: File[]) => {
    const g = grade;
    for (const file of files) {
      try {
        const doc = { id: cacheFileObject(file), name: file.name, content: await extractTextFromFile(file), size: file.size };
        put(g, { uploadedDocs: [...latest.current[g].uploadedDocs, doc] });
      } catch (error) {
        toast.error(`Không đọc được ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };

  const fromText = tab.manualPlan || !tab.chuDeList.length;
  const { lessons, problem } = useMemo(() => (fromText ? readLessons(tab) : { lessons: lessonsFromTopics(tab.chuDeList), problem: undefined }),
    [fromText, tab.topicTitle, tab.chapter, tab.learningOutcomes, tab.chuDeList]);
  const setLessonText = (text: { topicTitle: string; chapter: string; learningOutcomes: string }, message = 'Đã lưu bài và yêu cầu cần đạt') =>
    change({ ...text, knowledgeScope: text.chapter, chuDeList: [], cauList: [], manualPlan: false, unsolvableReason: undefined, lessonsByHand: true }, message);
  const setLessons = (list: Lesson[]) => setLessonText(lessonsToText(list), list.length < lessons.length ? 'Đã bỏ một bài' : undefined);

  const buildMatrix = () => {
    try {
      const plan = buildManualAssessmentPlan(config, tab.luat);
      // Giữ số tiết đã nhập khi dựng lại ma trận
      plan.topics.forEach((topic) => topic.noiDung.forEach((unit) => { unit.trongSo = tab.periods?.[unit.ten] ?? unit.trongSo; }));
      const made: { cauList: CauItem[]; unsolvableReason?: string } = plan.positions ? { cauList: plan.positions } : generateCauAllocation(plan.topics, tab.luat);
      if (!made.cauList.length) throw new Error(made.unsolvableReason || 'Chưa phân bổ được câu hỏi.');
      allocated.current.set(grade, { chuDeList: plan.topics, luat: tab.luat });
      put(grade, { ...noExam, examRevision: tab.examRevision + 1, chuDeList: plan.topics, cauList: made.cauList, unsolvableReason: made.unsolvableReason, manualPlan: true });
      goTo(1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Chưa dựng được ma trận.');
    }
  };

  // Ma trận
  const audit = useMemo(() => runCv7991Audit(tab.chuDeList, tab.cauList, tab.luat, { grade, subject: tab.subject, examOrigin: tab.examOrigin ?? null }),
    [tab.chuDeList, tab.cauList, tab.luat, grade, tab.subject, tab.examOrigin]);
  const planErrors = tab.cauList.length ? audit.checks.filter((c) => !c.passed && c.id !== 'K12' && (c.type === 'ERROR' || c.id === 'K5')) : [];
  const planOk = tab.cauList.length > 0 && planErrors.length === 0;
  const matrixApproved = tab.cauList.length > 0 && tab.approvedMatrixRevision === tab.examRevision;
  const specApproved = matrixApproved && tab.approvedSpecRevision === tab.examRevision;
  const canApplyPeriods = !(tab.manualPlan && tab.cauList.some((c) => c.nguon === TEACHER_POSITION));
  const applyPeriods = (periods: Record<string, number>) => {
    const chuDeList = tab.chuDeList.map((topic) => ({ ...topic, noiDung: topic.noiDung.map((unit) => ({ ...unit, trongSo: periods[unit.id] ?? unit.trongSo })) }));
    const { cauList, unsolvableReason } = generateCauAllocation(chuDeList, tab.luat);
    allocated.current.set(grade, { chuDeList, luat: tab.luat });
    change({
      chuDeList, cauList, unsolvableReason,
      periods: { ...tab.periods, ...Object.fromEntries(chuDeList.flatMap((topic) => topic.noiDung.map((unit) => [unit.ten, unit.trongSo]))) },
    });
  };
  const editCau = (cauList: CauItem[]) => {
    const before = tab;
    put(grade, { ...noExam, cauList, examRevision: tab.examRevision + 1, examNeedsRegeneration: tab.examNeedsRegeneration || tab.generatedQuestions.length > 0 });
    if (before.generatedQuestions.length || matrixApproved) toast.undo('Đã sửa câu trong ma trận, phải duyệt lại.', () => restore(grade, before));
  };

  // Đề
  const [run, setRun] = useState<{ grade: string; text: string; since: number }>();
  const [clock, setClock] = useState(0);
  useEffect(() => {
    if (!run) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [run]);
  const [rechoose, setRechoose] = useState(false);
  useEffect(() => setRechoose(false), [grade]);
  const choosing = !tab.generatedQuestions.length || rechoose || run?.grade === grade;

  const generate = async () => {
    if (run) return;
    if (!key) { setDialog('key'); return; }
    const g = grade, revision = tab.examRevision, since = Date.now();
    setClock(since);
    setRun({ grade: g, text: 'Đang chuẩn bị', since });
    try {
      const questions = await generateExamQuestions(config, apiKey, (_, text) => setRun({ grade: g, text, since }), false, tab.cauList, tab.chuDeList, tab.luat);
      if (latest.current[g]?.examRevision !== revision) { toast.info('Ma trận đã đổi trong lúc tạo đề. Hãy duyệt rồi tạo lại.'); return; }
      const now = latest.current[g];
      put(g, { ...noExam, examOrigin: { grade: g, subject: config.subject }, examNeedsRegeneration: false, generatedQuestions: questions, shuffledCodes: generateShuffledCodes(questions, now.shuffleOptions ?? DEFAULT_SHUFFLE, g) });
      setRechoose(false);
      const used = questions.filter((q) => q.figure).length, given = config.figures?.length ?? 0;
      toast.success(`Đã soạn xong ${questions.length} câu${given ? `, dùng ${used} trong ${given} hình đã duyệt` : ''}. Hãy xem từng câu.`);
    } catch (error) {
      console.error('Tạo đề lỗi:', error);
      toast.error(`Chưa tạo được đề: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setRun(undefined);
    }
  };
  /** Thay câu trong đề gốc rồi trộn lại đúng cách trộn cũ, nên thứ tự câu ở các mã không đổi. */
  const setQuestions = (questions: QuestionItem[], message: string, g = grade) => {
    const before = latest.current[g];
    const changed = questions.filter((q, i) => q !== before.generatedQuestions[i]).map((q) => q.planId!);
    put(g, {
      generatedQuestions: questions,
      shuffledCodes: generateShuffledCodes(questions, before.shuffleOptions ?? DEFAULT_SHUFFLE, g),
      seen: { ...before.seen, ...Object.fromEntries(changed.map((id) => [id, false])) },
      examApprovedAt: undefined, keyApprovedAt: undefined,
    });
    toast.undo(message, () => restore(g, before));
  };
  const rewrite = async (planId: string) => {
    if (!key) { setDialog('key'); return; }
    const g = grade, revision = tab.examRevision;
    try {
      const fresh = await rewriteQuestion(config, apiKey, planId, tab.generatedQuestions, tab.cauList, tab.chuDeList, tab.luat);
      const now = latest.current[g];
      if (now.examRevision !== revision || !now.generatedQuestions.some((q) => q.planId === planId)) { toast.info('Đề đã đổi trong lúc viết câu mới nên không thay nữa.'); return; }
      setQuestions(now.generatedQuestions.map((q) => (q.planId === planId ? fresh : q)), 'Đã đổi câu, vẫn đúng bài, mức và điểm trong ma trận.', g);
    } catch (error) {
      toast.error(`Chưa đổi được câu: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const shuffle = (options: ShuffleOptions) => {
    try {
      const codes = generateShuffledCodes(tab.generatedQuestions, options, grade);
      put(grade, { shuffledCodes: codes, shuffleOptions: options, activeExamCode: codes[0]?.code ?? '101', keyApprovedAt: undefined });
      toast.success(`Đã trộn ${codes.length} mã đề: ${codes.map((c) => c.code).join(', ')}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Chưa trộn được mã đề.');
    }
  };

  // Đề gốc và mọi mã đề đều phải khớp ma trận mới được xuất
  const mismatch = useMemo(() => (tab.generatedQuestions.length
    ? [tab.generatedQuestions, ...(tab.shuffledCodes ?? []).map((c) => c.questions)].map((list) => examPlanError(list, tab.cauList, tab.chuDeList) ?? essayReleaseError(list, tab.cauList)).find(Boolean)
    : undefined), [tab]);
  const examReady = tab.generatedQuestions.length > 0 && !mismatch && tab.examOrigin?.grade === grade && tab.examOrigin.subject === tab.subject;
  const checks: Check[] = useMemo(() => {
    const list = tab.generatedQuestions, codes = tab.shuffledCodes ?? [];
    const total = Math.round(list.reduce((s, q) => s + q.score, 0) * 100) / 100;
    const seen = list.filter((q) => tab.seen?.[q.planId!]).length;
    const pictures = (qs: QuestionItem[]) => qs.filter((q) => q.figure).map((q) => `${q.planId}:${q.figure!.id}`).sort().join();
    const single = [list, ...codes.map((c) => c.questions)].flat().filter((q) => q.type === 'mcq_single');
    return [
      { text: `Đủ ${list.length} câu, tổng ${String(total).replace('.', ',')} điểm`, ok: total === 10 },
      { text: `Khớp ma trận ở ${codes.length > 1 ? `cả ${codes.length} mã đề` : 'đề gốc'}`, ok: examReady, note: mismatch },
      { text: 'Mỗi câu nhiều lựa chọn có 4 phương án khác nhau và một đáp án', ok: single.every((q) => new Set(q.options).size === 4 && /^[A-D]$/.test(String(q.correctAnswer))) },
      { text: 'Hình nằm đúng câu ở mọi mã đề', ok: codes.every((c) => pictures(c.questions) === pictures(list)) },
      { text: `Thầy/Cô đã đánh dấu xem ${seen} trong ${list.length} câu`, ok: seen === list.length },
    ];
  }, [tab, examReady, mismatch]);
  const releasable = examReady && checks.slice(0, 4).every((c) => c.ok);

  // Hộp thoại và tải tệp
  const [dialog, setDialog] = useState<'' | 'key' | 'library' | 'new' | 'print' | 'form' | 'azota' | 'shuffle' | 'compare'>('');
  const [printType, setPrintType] = useState<PrintDocType>('exam');
  const [files, setFiles] = useState<TepHoSo[]>(['maTran', 'dacTa', 'de', 'dapAn']);
  const [packing, setPacking] = useState(false);
  const close = () => setDialog('');
  useEffect(() => { if (dialog) toast.clear(); }, [dialog, toast]);
  const variant = tab.shuffledCodes?.find((c) => c.code === tab.activeExamCode) ?? tab.shuffledCodes?.[0];
  const downloads = async (work: () => Promise<unknown>, done: string) => {
    if (packing) return;
    setPacking(true);
    try { await work(); toast.success(done); }
    catch (error) { console.error('Tải tệp lỗi:', error); toast.error(`Chưa tạo được tệp Word: ${error instanceof Error ? error.message : String(error)}`); }
    finally { setPacking(false); }
  };
  const hoSo = { config, chuDeList: tab.chuDeList, cauList: tab.cauList, luat: tab.luat };

  const newExam = () => {
    allocated.current.delete(grade);
    write({ ...latest.current, [grade]: { ...blankTab(grade, tab), examRevision: tab.examRevision + 1 } });
    window.scrollTo(0, 0);
  };
  const openSample = () => {
    const before = latest.current['12'];
    const next = { ...sampleTab(before ?? tab), examRevision: (before?.examRevision ?? 0) + 1 };
    allocated.current.set('12', { chuDeList: next.chuDeList, luat: next.luat });
    write({ ...latest.current, 12: { ...next, approvedMatrixRevision: next.examRevision, approvedSpecRevision: next.examRevision, step: 3 } });
    setGrade('12');
    const back = grade;
    toast.undo('Đang mở đề mẫu Toán 12.', () => {
      const rest = { ...latest.current };
      if (before) { rest['12'] = before; allocated.current.set('12', { chuDeList: before.chuDeList, luat: before.luat }); } else delete rest['12'];
      write(rest);
      setGrade(back);
    });
  };

  // Năm bước
  const done = [tab.cauList.length > 0, matrixApproved, specApproved, specApproved && examReady && !!tab.examApprovedAt, specApproved && examReady && !!tab.examApprovedAt && !!tab.keyApprovedAt];
  const open = done.includes(false) ? done.indexOf(false) : 4;
  const at = Math.min(step, open);
  const advance = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(advance.current), []);
  /** Đóng dấu, để Thầy/Cô kịp thấy dấu rồi mới sang bước sau. */
  const approve = (patch: Partial<GradeTabState>, next: number) => {
    const g = grade;
    put(g, patch);
    clearTimeout(advance.current);
    advance.current = setTimeout(() => { if (latestGrade.current === g && (latest.current[g].step ?? 0) === next - 1) goTo(next, g); }, 700);
  };
  const left = tab.generatedQuestions.filter((q) => !tab.seen?.[q.planId!]).length;
  const running = run?.grade === grade ? `${run.text.replace(/\.+$/, '')} (${Math.max(0, Math.round((clock - run.since) / 1000))} giây)` : undefined;

  const next = done[at] && at < 4 && !(at === 3 && choosing) ? { text: `Sang bước ${STEPS[at + 1]}`, tip: at ? 'Bước này đã duyệt. Sửa lại thì phải duyệt lại.' : 'Ma trận đã lập từ các bài này.', off: false, run: () => goTo(at + 1) } : [
    { text: 'Lập ma trận', tip: problem ?? (lessons.length ? `Đã có ${lessons.length} bài. Kiểm lại rồi lập ma trận.` : 'Tải SGK hoặc thêm bài để bắt đầu.'), off: !lessons.length || !!problem, run: buildMatrix },
    { text: 'Duyệt ma trận', tip: planOk ? 'Kiểm số tiết và số câu, rồi duyệt để sang Đặc tả.' : 'Ma trận còn lỗi, xem phần báo đỏ.', off: !planOk, run: () => approve({ approvedMatrixRevision: tab.examRevision, matrixApprovedAt: today() }, 2) },
    { text: 'Duyệt đặc tả', tip: 'Kiểm yêu cầu cần đạt, rồi duyệt để sang Đề.', off: !planOk, run: () => approve({ approvedSpecRevision: tab.examRevision, specApprovedAt: today() }, 3) },
    choosing
      ? { text: running ? 'Đang tạo đề' : rechoose ? 'Tạo lại cả đề' : 'Tạo đề', tip: running ?? (rechoose ? 'Tạo lại thì đề hiện tại bị thay.' : `Đã duyệt ${config.figures?.length ?? 0} hình.`), off: !!run, run: generate }
      : { text: 'Duyệt đề', tip: left ? `Còn ${left} câu chưa đánh dấu đã xem.` : `Đã xem hết ${tab.generatedQuestions.length} câu.`, off: !examReady, run: () => approve({ examApprovedAt: today() }, 4) },
    {
      text: packing ? 'Đang gói tệp...' : tab.keyApprovedAt ? 'Tải hồ sơ' : 'Duyệt và tải hồ sơ', off: packing || !releasable || !files.length,
      tip: !releasable ? 'Đề chưa khớp nên chưa tải được, xem mục Kiểm trước khi in.' : files.length ? 'Kiểm đáp án từng mã, rồi tải một lần cho đủ bộ.' : 'Chọn ít nhất một tệp ở mục Tải hồ sơ.',
      run: () => downloads(async () => { await taiHoSo(files, { ...hoSo, codes: tab.shuffledCodes ?? [] }); put(grade, { keyApprovedAt: tab.keyApprovedAt ?? today() }); }, 'Đã tải hồ sơ. Mở tệp Word xem lại trước khi in.'),
    },
  ][at];
  const word = at === 1 ? () => downloads(() => exportHoSoDocx('maTran', hoSo), 'Đã tải Word ma trận.')
    : at === 2 ? () => downloads(() => exportHoSoDocx('dacTa', hoSo), 'Đã tải Word bản đặc tả.')
      : at === 3 && !choosing && examReady && variant ? () => downloads(() => downloadDe(config, variant.questions, variant.code, 'examOnly'), `Đã tải Word đề mã ${variant.code}.`) : undefined;

  const printDoc = (type: PrintDocType) => { setPrintType(type); setDialog('print'); };
  const menu = [
    { label: key ? 'Mã Gemini (đã có)' : 'Mã Gemini (chưa có)', run: () => setDialog('key') },
    { label: 'Thư viện yêu cầu cần đạt', run: () => { goTo(0); setDialog('library'); } },
    ...(tab.cauList.length ? [{ label: 'In hoặc lưu PDF', run: () => printDoc(at === 1 ? 'matrix' : at === 2 ? 'spec' : at === 4 ? 'answers' : examReady ? 'exam' : 'matrix') }] : []),
    { label: 'Xem đề mẫu Toán 12', run: openSample },
    { label: 'Tải app dạng một tệp', run: () => { downloadStandaloneSingleFileHtml(); } },
    { label: 'Bắt đầu đề mới', run: () => setDialog('new') },
  ];

  return (
    <ErrorBoundary>
      <div className="app">
        <TopBar exam={`${tab.subject} ${grade}, ${tab.examTitle.toLocaleLowerCase('vi-VN').replace(/^đề kiểm tra (định kì |định kỳ )?/, '').replace(/\b[ivx]+$/, (x) => x.toUpperCase())}`} saved={saved.text} saveFailed={saved.failed}
          items={menu} scale={config.appUiScale ?? 'standard'} onScale={(appUiScale) => put(grade, { appUiScale })} />
        <StepNav step={at} done={done} onStep={goTo} />

        <DocsStep hidden={at !== 0} config={config} tab={tab} apiKey={apiKey} lessons={lessons} lessonProblem={problem}
          otherGrades={Object.keys(tabs).filter((g) => g !== grade && hasWork(tabs[g])).map((g) => ({ grade: g, docs: tabs[g].uploadedDocs, hasExam: tabs[g].generatedQuestions.length > 0 }))}
          libraryOpen={dialog === 'library'} onLibrary={(o) => setDialog(o ? 'library' : '')} onGrade={openGrade}
          onChange={(patch) => change(patch)} onLessons={setLessons} onLessonText={setLessonText}
          onAnalyzed={(patch, g) => {
            if (g !== latestGrade.current) {
              const from = latestGrade.current;
              put(from, { uploadedDocs: latest.current[from].uploadedDocs.filter((d) => !patch.uploadedDocs?.some((x) => x.id === d.id)) });
              if (!latest.current[g]) write({ ...latest.current, [g]: blankTab(g, latest.current[from]) });
              setGrade(g);
            }
            change({ ...patch, manualPlan: false, unsolvableReason: undefined }, undefined, g);
          }}
          onDocs={receiveDocs} onCopyDocs={(g) => put(grade, { uploadedDocs: [...tab.uploadedDocs, ...tabs[g].uploadedDocs] })} onNeedKey={() => setDialog('key')} />
        {at === 1 && <MatrixStep config={config} tab={tab} approved={matrixApproved} checks={audit.checks} errors={planErrors} locked={!!running} onPeriods={canApplyPeriods ? applyPeriods : undefined} onCau={editCau} />}
        {at === 2 && <SpecStep config={config} tab={tab} approved={specApproved} />}
        {at === 3 && <ExamStep config={config} tab={tab} mismatch={mismatch} figures={figures} apiKey={key} progress={running} choosing={choosing}
          onFigures={setAllFigures} onAttach={attachDocs} onNeedKey={() => setDialog('key')} onSeen={(seen) => put(grade, { seen })} onQuestions={setQuestions} onRewrite={rewrite} />}
        {at === 4 && <KeyStep config={config} tab={tab} checks={checks} files={files} onFiles={setFiles} onCode={(activeExamCode) => put(grade, { activeExamCode })}
          onShuffle={() => setDialog('shuffle')} onCompare={() => setDialog('compare')} onPrint={() => printDoc('exam')} onForm={() => setDialog('form')} onAzota={() => setDialog('azota')} />}

        <footer className="foot">
          <p className="hint" role="status">{next.tip}</p>
          {at === 3 && !run && tab.generatedQuestions.length > 0 && <button type="button" className="btn" onClick={() => setRechoose(!rechoose)}>{rechoose ? 'Về đề đang có' : 'Tạo lại đề'}</button>}
          {word && <button type="button" className="btn" disabled={packing} onClick={word}>Tải Word</button>}
          <button type="button" className="go" disabled={next.off} onClick={next.run}>{next.text}</button>
        </footer>
      </div>

      <ApiKeyModal isOpen={dialog === 'key'} onClose={close} apiKey={apiKey} onSaveApiKey={(k) => { setApiKey(k); localStorage.setItem(STORAGE_KEY_API_KEY, k); toast.success('Đã lưu mã Gemini trong trình duyệt này.'); }} />
      <ConfirmModal isOpen={dialog === 'new'} onClose={close} onConfirm={newExam} isDestructive title={`Bắt đầu đề mới cho lớp ${grade}?`}
        message={`Tài liệu, ma trận, đặc tả và đề đang làm của lớp ${grade} sẽ bị xóa, không lấy lại được. Tệp Word đã tải về máy không ảnh hưởng.`} confirmLabel="Xóa và bắt đầu mới" cancelLabel="Giữ bài đang làm" />
      {dialog === 'print' && <PrintPreviewModal isOpen onClose={close} docType={printType} config={config} questions={variant?.questions ?? tab.generatedQuestions} chuDeList={tab.chuDeList} cauList={tab.cauList} luat={tab.luat}
        examCode={variant?.code ?? '101'} releaseMessage={examReady ? undefined : mismatch ?? 'Chưa có đề. Hãy tạo đề trước.'} />}
      {dialog === 'form' && examReady && <StandardExamExporterModal isOpen onClose={close} config={config} questions={tab.generatedQuestions} shuffledCodes={tab.shuffledCodes ?? []} initialExamCode={variant?.code ?? '101'}
        onChangeConfig={(c) => put(grade, { examTitle: c.examTitle, schoolName: c.schoolName, academicYear: c.academicYear })} />}
      {dialog === 'shuffle' && <ShuffleModal isOpen onClose={close} onConfirm={shuffle} grade={grade} questionCount={tab.generatedQuestions.length} />}
      {dialog === 'azota' && examReady && <AzotaExportModal isOpen onClose={close} questions={variant?.questions ?? tab.generatedQuestions} config={config} />}
      {dialog === 'compare' && (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Đối chiếu các mã đề"><div>
          <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}><button type="button" onClick={close} style={{ background: '#fff', minHeight: 44, padding: '0 18px', borderRadius: 6, fontWeight: 600, cursor: 'pointer' }}>Đóng</button></div>
          <MasterComparisonMatrixView config={config} shuffledCodes={tab.shuffledCodes ?? []} onSelectCode={(activeExamCode) => { put(grade, { activeExamCode }); close(); }} />
        </div></div>
      )}
    </ErrorBoundary>
  );
}
