import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Sliders, Grid, FileDown, Sparkles, Undo2, X } from 'lucide-react';
import Header from './components/Header';
import ConfigPanel from './components/ConfigPanel';
import Workspace from './components/Workspace';
import GenerationStepper from './components/GenerationStepper';
import IdeaTablePanel from './components/IdeaTablePanel';
import ApiKeyModal from './components/ApiKeyModal';
import QuestionBankModal from './components/QuestionBankModal';
import ExamHistoryModal from './components/ExamHistoryModal';
import PrintPreviewModal from './components/PrintPreviewModal';
import StandardExamExporterModal from './components/StandardExamExporterModal';
import EditQuestionModal from './components/EditQuestionModal';
import ConfirmModal from './components/ConfirmModal';
import DrawingWorkshop from './components/DrawingWorkshop';
import { drawnContent, type DrawnType } from './utils/drawingCanvas';
import type { DrawingSpec } from './utils/drawings';
import { useToast } from './components/Toast';
import ErrorBoundary from './components/ErrorBoundary';

import {
  ExamConfig,
  QuestionItem,
  GradeLevel,
  ChuDeItem,
  LuatConfig,
  SgkFigure,
  CauItem,
  GradeTabState,
  ExamHistoryItem,
  LessonAnalysis,
  UploadedDocItem,
  DonVi,
} from './types/exam';

import { draftFlaw, generateExamQuestions, rewriteQuestion, rewriteQuestions } from './services/aiGenerator';
import { badness, fingerprint, openReview, repairKeys, reviewExam, type QuestionReview } from './services/examReview';
import { adoptSlot, buildIdeaTable, ideaGroups, retarget, swapIdea, tableOutline, unitsOf, usesIdeaTable, type IdeaTable } from './services/ideaTable';
import { bindToSlot, examPlanError, examSlots, slotLabel } from './utils/examPlan';
import { essayReleaseError, essayStem } from './utils/essayAssessment';
import { generateCauAllocation } from './utils/cv7991Engine';
import { TEACHER_POSITION, buildManualAssessmentPlan } from './utils/manualAssessmentPlan';
import { runCv7991Audit } from './utils/cv7991Audit';
import { initializeAndClearModelCache } from './utils/geminiModels';
import { getCachedFile, releaseCachedFile } from './utils/memoryManager';
import { isGrade, levelOfGrade, newHistoryId, useLibrary } from './utils/useLibrary';
import type { InferredExamMeta } from './utils/subjectInference';
import { saveDraft, type Draft } from './utils/draftStore';
import FigureLibrary from './components/FigureLibrary';
import {
  SAMPLE_CHUDE_LIST,
  SAMPLE_QUESTIONS_CV7991,
} from './data/sampleExamCv7991';
import { generateShuffledCodes } from './utils/examShuffler';
import { lessonsFromLibrary } from './utils/libraryLessons';
import type { CurriculumTopic } from './data/curriculumStandards';

const STORAGE_KEY_API_KEY = 'exam_ai_gemini_key_v2';

const UNIT_STORE = 'ra-de-don-vi';
const UNIT_KEYS = ['departmentName', 'schoolName', 'academicYear', 'showOfficialBadge', 'pageSize'] as const;
const UNIT_LABELS: Record<(typeof UNIT_KEYS)[number], string> = {
  departmentName: 'cơ quan quản lý', schoolName: 'trường', academicYear: 'năm học', showOfficialBadge: 'dòng ĐỀ CHÍNH THỨC', pageSize: 'khổ giấy',
};

/** Thông tin đơn vị Thầy đã sửa. Năm học gõ tay chỉ dùng trong năm học đó, sang năm mới app tự ghi năm mới. */
function loadUnit(): DonVi {
  try {
    const { nam, ...unit } = JSON.parse(localStorage.getItem(UNIT_STORE) || '{}') as DonVi & { nam?: string };
    if (nam !== getSystemAcademicYear()) delete unit.academicYear;
    return unit;
  } catch { return {}; }
}

function getSystemAcademicYear(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  return month >= 9 ? `${year} - ${year + 1}` : `${year - 1} - ${year}`;
}

const AUTO_SHUFFLE = { variantCount: 4, namingPreset: '101' } as const;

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
};

const DEFAULT_CONFIG: ExamConfig = {
  schoolName: 'TRƯỜNG THPT VÕ TRƯỜNG TOẢN',
  examTitle: 'ĐỀ KIỂM TRA ĐỊNH KÌ GIỮA HỌC KỲ I',
  examType: 'Kiểm tra định kì',
  gradeLevel: 'THPT',
  grade: '12',
  subject: 'Toán học',
  customSubject: '',
  textbook: 'Kết nối tri thức với cuộc sống',
  durationMinutes: 90,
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

const createDefaultTabState = (grade: string): GradeTabState => {
  const isDefaultDemo = grade === '12';
  // Đề mẫu gắn vào đúng ma trận mà app dựng từ cấu trúc mặc định
  const demoPlan = isDefaultDemo ? generateCauAllocation(SAMPLE_CHUDE_LIST, DEFAULT_LUAT).cauList : [];
  const initialQuestions = examSlots(demoPlan).map((slot, i) => bindToSlot(SAMPLE_QUESTIONS_CV7991[i], slot, SAMPLE_CHUDE_LIST));
  const initialCodes = isDefaultDemo
    ? generateShuffledCodes(initialQuestions, { variantCount: 4, namingPreset: '101' }, '12')
    : [];

  return {
    grade,
    subject: 'Toán học',
    textbook: 'Kết nối tri thức với cuộc sống',
    examTitle: 'ĐỀ KIỂM TRA GIỮA HỌC KỲ I',
    durationMinutes: 90,
    chuDeList: isDefaultDemo ? SAMPLE_CHUDE_LIST : [],
    luat: DEFAULT_LUAT,
    nangLucList: [],
    cauList: demoPlan,
    uploadedDocs: [],
    examRevision: 0,
    examOrigin: isDefaultDemo ? { grade, subject: 'Toán học' } : undefined,
    generatedQuestions: initialQuestions,
    shuffledCodes: initialCodes,
    activeExamCode: '101',
  };
};

/** Phần cấu trúc quyết định ma trận, không kể tên mẫu và các lựa chọn hiển thị của bản app cũ. */
const STRUCTURE = ['nlcCount', 'nlcPrice', 'dsCount', 'dsSubItems', 'dsPricePerSub', 'tlnCount', 'tlnPrice', 'tlCount', 'tlUnit', 'tlPrice',
  'bietTarget', 'hieuTarget', 'vanDungTarget', 'tolerance'] as const;
const structureOf = (luat?: LuatConfig) => JSON.stringify(STRUCTURE.map((key) => (luat ?? DEFAULT_LUAT)[key]));

/** Sửa thứ gì làm đổi nội dung câu hỏi thì bỏ đề cũ; tên kỳ thi, thời gian, đơn vị, cỡ chữ thì giữ đề. */
function updateExamInputs(previous: GradeTabState, next: GradeTabState): GradeTabState {
  const keys = (tab: GradeTabState) => [
    tab.grade, tab.subject, tab.textbook, tab.topicTitle, tab.chapter,
    tab.knowledgeScope, tab.learningOutcomes, tab.readingPassage, tab.uploadedDocs,
    tab.chuDeList, structureOf(tab.luat), tab.manualPlan,
  ];
  if (JSON.stringify(keys(previous)) === JSON.stringify(keys(next))) return next;

  const hadExam = previous.generatedQuestions.length > 0;
  const scopeChanged = previous.subject !== next.subject || previous.textbook !== next.textbook;
  const clearMatrix = (scopeChanged || (previous.manualPlan && structureOf(previous.luat) !== structureOf(next.luat)))
    && previous.chuDeList === next.chuDeList;
  return {
    ...next,
    ...(clearMatrix ? { chuDeList: [], cauList: [], unsolvableReason: undefined } : {}),
    examRevision: previous.examRevision + 1,
    examOrigin: undefined,
    examNeedsRegeneration: previous.examNeedsRegeneration || hadExam,
    generatedQuestions: [],
    shuffledCodes: [],
    historyId: undefined,
    reviews: undefined,
    manualPageCount: undefined,
    activeExamCode: '101',
  };
}

/** Câu viết lại rời khỏi ý đã duyệt, trong khi câu cũ còn đúng ý. */
const strays = (next: QuestionReview, old: QuestionReview) => next.issues.some((i) => i.drift) && !old.issues.some((i) => i.drift);

/** Đề của Thầy (không phải đề mẫu có sẵn). Đề của Thầy luôn có mã Lịch sử, hoặc null khi Thầy đã xóa nó khỏi Lịch sử. */
const ownExam = (tab?: GradeTabState) => !!tab?.generatedQuestions.length && tab.historyId !== undefined;

/** Đổi số lần sửa của một bài cất sẵn mà vẫn giữ dấu đã duyệt ma trận, đặc tả. */
function atRevision(tab: GradeTabState, examRevision: number): GradeTabState {
  const keep = (approved?: number) => (approved === tab.examRevision ? examRevision : undefined);
  const move = (t?: IdeaTable) => (t?.revision === tab.examRevision ? { ...t, revision: examRevision } : t);
  return { ...tab, examRevision, ideaTable: move(tab.ideaTable), examTable: move(tab.examTable), approvedMatrixRevision: keep(tab.approvedMatrixRevision), approvedSpecRevision: keep(tab.approvedSpecRevision) };
}

/** Thêm tài liệu; tệp trùng tên và dung lượng thì thay bằng bản mới. */
const mergeDocs = (now: UploadedDocItem[], added: UploadedDocItem[]) =>
  [...now.filter((d) => !added.some((x) => x.id === d.id || (x.name === d.name && x.size === d.size))), ...added];

export default function App({ draft }: { draft?: Draft }) {
  // Global Model Cache Cleaning
  useEffect(() => {
    initializeAndClearModelCache();
  }, []);

  // Multi-Grade Parallel Tabs State (Isolated State per Tab)
  const [gradeLevel, setGradeLevel] = useState<GradeLevel>(draft?.gradeLevel ?? 'THPT');
  const [activeGrade, setActiveGrade] = useState<string>(draft?.activeGrade ?? '12');
  const [activeTabs, setActiveTabs] = useState<string[]>(draft?.activeTabs ?? ['12']);

  // Grade Tab States Map
  const [tabStates, setTabStates] = useState<Record<string, GradeTabState>>(() => draft?.tabStates ?? ({
    '12': createDefaultTabState('12'),
  }));
  const latestTabs = useRef(tabStates);
  const latestGrade = useRef(activeGrade);
  useLayoutEffect(() => {
    latestTabs.current = tabStates;
    latestGrade.current = activeGrade;
  }, [tabStates, activeGrade]);

  const [apiKey, setApiKey] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEY_API_KEY) || (import.meta.env.VITE_GEMINI_API_KEY as string) || '';
  });

  // Get active tab state with guaranteed safe fallbacks
  const currentTabState = tabStates[activeGrade] || createDefaultTabState(activeGrade);

  // Hình SGK đi theo tài liệu, nên chuyển tài liệu sang khối khác thì hình đi theo
  const [allFigures, setAllFigures] = useState<SgkFigure[]>(draft?.figures ?? []);
  const tabFigures = useMemo(() => {
    const ids = new Set((currentTabState.uploadedDocs || []).map((d) => d.id));
    return allFigures.filter((f) => ids.has(f.docId));
  }, [allFigures, currentTabState.uploadedDocs]);

  const [unit, setUnit] = useState<DonVi>(loadUnit);
  useEffect(() => {
    try { localStorage.setItem(UNIT_STORE, JSON.stringify({ ...unit, nam: getSystemAcademicYear() })); } catch { /* trình duyệt không cho ghi: vẫn dùng được trong lần mở này */ }
  }, [unit]);

  // Construct active ExamConfig
  const config: ExamConfig = useMemo(() => {
    return {
      ...DEFAULT_CONFIG,
      ...unit,
      gradeLevel,
      grade: activeGrade,
      subject: currentTabState.subject,
      textbook: currentTabState.textbook,
      examTitle: currentTabState.examTitle,
      durationMinutes: currentTabState.durationMinutes,
      manualPageCount: currentTabState.manualPageCount,
      appUiScale: currentTabState.appUiScale || 'standard',
      topicTitle: currentTabState.topicTitle,
      chapter: currentTabState.chapter,
      knowledgeScope: currentTabState.knowledgeScope,
      learningOutcomes: currentTabState.learningOutcomes,
      readingPassage: currentTabState.readingPassage,
      luat: currentTabState.luat || DEFAULT_LUAT,
      uploadedDocs: currentTabState.uploadedDocs || [],
      figures: tabFigures.filter((f) => f.approved),
      sectionCounts: {
        part1: currentTabState.luat?.nlcCount ?? 12,
        part2: currentTabState.luat?.dsCount ?? 4,
        part3: currentTabState.luat?.tlnCount ?? 0,
        part4: currentTabState.luat?.tlCount ?? 3,
      },
    };
  }, [gradeLevel, activeGrade, currentTabState, tabFigures, unit]);

  // Sync Global Display Font Scale (16px / 18px / 20px) to Root HTML Element
  useEffect(() => {
    const scale = config.appUiScale || 'standard';
    document.documentElement.setAttribute('data-ui-scale', scale);
  }, [config.appUiScale]);

  // Handle Tab Switch
  const handleSelectTab = (grade: string) => {
    setTabStates((prev) => {
      if (!prev[grade]) {
        return {
          ...prev,
          [grade]: createDefaultTabState(grade),
        };
      }
      return prev;
    });
    setActiveGrade(grade);
  };

  const handleAddTab = (grade: string) => {
    if (!activeTabs.includes(grade)) {
      setTabStates((prev) => {
        if (!prev[grade]) {
          return {
            ...prev,
            [grade]: createDefaultTabState(grade),
          };
        }
        return prev;
      });
      setActiveTabs([...activeTabs, grade]);
      handleSelectTab(grade);
    }
  };

  const handleRemoveTab = (grade: string) => {
    if (activeTabs.length <= 1) return;
    const filtered = activeTabs.filter((g) => g !== grade);
    setActiveTabs(filtered);
    if (activeGrade === grade) {
      setActiveGrade(filtered[0]);
    }
  };

  const handleSelectGradeLevel = (level: GradeLevel) => {
    setGradeLevel(level);
    const newGrades = level === 'THPT' ? ['12', '11', '10'] : ['9', '8', '7'];
    const firstGrade = newGrades[0];
    setTabStates((prev) => {
      if (!prev[firstGrade]) {
        return {
          ...prev,
          [firstGrade]: createDefaultTabState(firstGrade),
        };
      }
      return prev;
    });
    setActiveTabs([firstGrade]);
    setActiveGrade(firstGrade);
  };

  /** Sửa bài của khối đang mở. Việc nào làm mất đề của Thầy thì hỏi trước, đồng ý rồi mới sửa và cất bài cũ để Hoàn tác. `done` chỉ chạy khi việc sửa đã xảy ra. */
  const updateCurrentTabState = (updater: (prev: GradeTabState) => GradeTabState, done?: () => void) => {
    const grade = activeGrade;
    const apply = () => {
      setTabStates((prev) => {
        const tab = prev[grade] || createDefaultTabState(grade);
        return { ...prev, [grade]: updateExamInputs(tab, updater(tab)) };
      });
      done?.();
    };
    const now = latestTabs.current[grade];
    if (!now || !ownExam(now) || updateExamInputs(now, updater(now)).generatedQuestions.length) { apply(); return; }
    setAsking({
      title: `Đổi chỗ này thì phải bỏ đề ${now.generatedQuestions.length} câu ở Lớp ${grade}`,
      message: <><p>Đề đang có được viết theo tài liệu, yêu cầu cần đạt và ma trận hiện tại. Đổi rồi thì đề không còn khớp nên app sẽ bỏ đề và các mã đề đã trộn.</p><p>Bấm Giữ đề thì không có gì thay đổi. Lỡ đổi vẫn bấm Hoàn tác được, và đề còn trong Lịch sử.</p></>,
      label: 'Đổi và bỏ đề', cancel: 'Giữ đề', danger: true,
      run: () => {
        const tab = latestTabs.current[grade];
        if (tab) backupExam(grade, tab);
        apply();
      },
    });
  };

  /** Đơn vị dùng chung cho mọi lớp; tên kỳ thi, thời gian, số trang, cỡ chữ theo từng lớp. Không việc nào làm mất đề. */
  const changeSettings = (next: ExamConfig) => {
    const changed = Object.fromEntries(UNIT_KEYS.filter((key) => next[key] !== config[key]).map((key) => [key, next[key]]));
    if (Object.keys(changed).length) setUnit((now) => ({ ...now, ...changed }));
    updateCurrentTabState((prev) => ({
      ...prev,
      examTitle: next.examTitle,
      durationMinutes: next.durationMinutes,
      manualPageCount: next.manualPageCount,
      appUiScale: next.appUiScale ?? prev.appUiScale,
    }));
  };

  // Tính số lượng tài liệu đã nạp theo từng khối lớp để hiển thị trực tiếp lên Tab
  const docCountsByGrade = useMemo(() => {
    const counts: Record<string, number> = {};
    Object.keys(tabStates).forEach((g) => {
      counts[g] = tabStates[g]?.uploadedDocs?.length || 0;
    });
    return counts;
  }, [tabStates]);

  // Danh sách các tab khối khác đang có tài liệu nạp (để gợi ý sao chép / cảnh báo trực quan)
  const otherTabsWithDocs = useMemo(() => {
    return Object.keys(tabStates)
      .filter((g) => g !== activeGrade && (tabStates[g]?.uploadedDocs?.length || 0) > 0)
      .map((g) => ({
        grade: g,
        docs: tabStates[g].uploadedDocs || [],
      }));
  }, [tabStates, activeGrade]);

  /** Đặt nguyên một bài vào một khối (hoàn tác, mở lịch sử, trả lại khối): giữ đúng ma trận của bài đó, không chia lại. */
  const putTab = (grade: string, tab: GradeTabState) => {
    allocated.current.set(grade, { chuDeList: tab.chuDeList, luat: tab.luat });
    setTabStates((prev) => ({ ...prev, [grade]: tab }));
  };
  const showGrade = (grade: string) => {
    const level = levelOfGrade(grade);
    setActiveTabs((prev) => (prev.includes(grade) ? prev : [...prev.filter((g) => levelOfGrade(g) === level), grade]));
    setGradeLevel(level);
    setActiveGrade(grade);
  };

  // Bài của mỗi khối ngay trước khi nhận tài liệu chưa phân tích xong, để trả lại nguyên vẹn nếu tài liệu hóa ra thuộc khối khác
  const beforeUpload = useRef(new Map<string, GradeTabState>());
  const withoutDocs = (grade: string, tab: GradeTabState, ids: Set<string>): GradeTabState => {
    const uploadedDocs = tab.uploadedDocs.filter((d) => !ids.has(d.id));
    const clean = beforeUpload.current.get(grade);
    beforeUpload.current.delete(grade);
    if (!clean || clean.uploadedDocs.length !== uploadedDocs.length || (clean.learningOutcomes ?? '') !== (tab.learningOutcomes ?? '')) {
      return updateExamInputs(tab, { ...tab, uploadedDocs });
    }
    const back = { ...atRevision(clean, tab.examRevision + 1), examTitle: tab.examTitle, appUiScale: tab.appUiScale };
    return updateExamInputs(back, { ...back, durationMinutes: tab.durationMinutes });
  };

  // Cất tài liệu vừa tải vào khối ghi trong tài liệu; không ghi thì vào khối đang mở
  const handleAddDocs = (added: UploadedDocItem[], inferred: InferredExamMeta) => {
    const from = latestGrade.current;
    const grade = isGrade(inferred.grade) ? inferred.grade : from;
    const ids = new Set(added.map((d) => d.id));
    const source = latestTabs.current[from];
    if (grade !== from && source?.uploadedDocs.some((d) => ids.has(d.id))) putTab(from, withoutDocs(from, source, ids));

    const target = latestTabs.current[grade] ?? createDefaultTabState(grade);
    const docs = mergeDocs(target.uploadedDocs, added);
    if (!beforeUpload.current.has(grade)) beforeUpload.current.set(grade, target);
    if (ownExam(target)) backupExam(grade, target);
    const hadDocs = target.uploadedDocs.length > 0;      // khối đã có tài liệu thì giữ môn và bộ sách của khối đó
    setTabStates((prev) => {
      const tab = prev[grade] ?? target;
      return {
        ...prev,
        [grade]: updateExamInputs(tab, {
          ...tab,
          uploadedDocs: docs,
          chuDeList: [],
          cauList: [],
          manualPlan: false,
          unsolvableReason: undefined,
          subject: (!hadDocs && inferred.subject) || tab.subject,
          textbook: (!hadDocs && inferred.textbook) || tab.textbook,
          topicTitle: [tab.topicTitle, ...added.map((d) => d.name.replace(/\.[^/.]+$/, ''))].filter(Boolean).join('\n'),
          readingPassage: docs.map((d) => d.content).join('\n\n') || tab.readingPassage || '',
        }),
      };
    });
    showGrade(grade);
    return { grade, docs };
  };

  // Đưa kết quả AI đọc vào đúng khối. Chạy sau vài giây đến vài phút nên mọi thứ đều lấy trạng thái mới nhất.
  const handleAnalyzed = (home: string, docs: UploadedDocItem[], result: LessonAnalysis) => {
    const tabs = latestTabs.current, current = tabs[home], ids = new Set(docs.map((d) => d.id));
    if (!current?.uploadedDocs.some((d) => ids.has(d.id))) {
      toast.info(`Tài liệu không còn ở Lớp ${home} nên bỏ kết quả phân tích.`);
      return;
    }
    const { grade: named, ...content } = result;
    const fill = (tab: GradeTabState, uploadedDocs: UploadedDocItem[]) => updateExamInputs(tab, {
      ...tab, ...content, knowledgeScope: content.chapter, uploadedDocs, cauList: [], manualPlan: false, unsolvableReason: undefined,
    });
    const settledHere = beforeUpload.current.has(home) ? beforeUpload.current.get(home)!.uploadedDocs.length > 0 : current.chuDeList.length > 0;
    const copied = isGrade(named) && tabs[named]?.uploadedDocs.some((d) => ids.has(d.id));
    const following = latestGrade.current === home;

    if (!isGrade(named) || named === home || settledHere || copied) {
      beforeUpload.current.delete(home);
      setTabStates((prev) => ({ ...prev, [home]: fill(prev[home] ?? current, (prev[home] ?? current).uploadedDocs) }));
      toast.success(`Đã đọc xong tài liệu: ${result.subject}, ${result.textbook}. Nội dung ở Lớp ${home}.`);
      if (isGrade(named) && named !== home) toast.info(`AI nhận diện tài liệu thuộc Lớp ${named}, nhưng nội dung vẫn để ở Lớp ${home} vì ${copied ? 'Thầy đã chép tài liệu sang đây' : 'lớp này đang có tài liệu khác'}.`);
      return;
    }

    const target = tabs[named] ?? createDefaultTabState(named);
    const busy = target.uploadedDocs.length > 0 || !!target.learningOutcomes?.trim();
    putTab(home, withoutDocs(home, current, ids));
    setBackup((kept) => (kept?.grade === home ? undefined : kept));      // Lớp này đã được trả lại nguyên vẹn, không còn gì để hoàn tác
    if (ownExam(target)) backupExam(named, target);
    setTabStates((prev) => {
      const tab = prev[named] ?? target, all = mergeDocs(tab.uploadedDocs, docs);
      return { ...prev, [named]: busy ? updateExamInputs(tab, { ...tab, uploadedDocs: all }) : fill(tab, all) };
    });
    if (following) showGrade(named);
    else if (levelOfGrade(named) === levelOfGrade(latestGrade.current)) setActiveTabs((prev) => (prev.includes(named) ? prev : [...prev, named]));
    if (busy) toast.info(`Tài liệu thuộc Lớp ${named} nên đã chuyển sang đó. Lớp ${named} đang có bài khác: bấm “Phân tích AI” ở Lớp ${named} để gộp.`);
    else toast.success(`Tài liệu thuộc ${result.subject} Lớp ${named}: đã đưa tệp và nội dung sang Lớp ${named}. Lớp ${home} giữ nguyên như trước.`);
  };

  // Sao chép tài liệu từ một khối khác sang khối hiện tại chỉ với 1 cú click
  const handleCopyDocsFromGrade = (fromGrade: string) => {
    const sourceDocs = tabStates[fromGrade]?.uploadedDocs || [];
    if (sourceDocs.length === 0) return;

    updateCurrentTabState((prev) => ({
      ...prev,
      uploadedDocs: [...(prev.uploadedDocs || []), ...sourceDocs],
      chuDeList: [],
      cauList: [],
      unsolvableReason: undefined,
      readingPassage: prev.readingPassage
        ? `${prev.readingPassage}\n\n${sourceDocs.map((d) => d.content).join('\n\n')}`
        : sourceDocs.map((d) => d.content).join('\n\n'),
    }), () => toast.success(`Đã sao chép ${sourceDocs.length} tài liệu từ Khối ${fromGrade} sang Khối ${activeGrade}!`));
  };

  // Dựng ma trận khi nội dung hoặc cấu trúc đổi; mở lại trang hay chuyển khối thì giữ nguyên ma trận đang có
  const allocated = useRef(new Map(Object.entries(tabStates).filter(([, tab]) => tab.cauList.length)
    .map(([grade, tab]) => [grade, { chuDeList: tab.chuDeList, luat: tab.luat }])));
  useEffect(() => {
    const { chuDeList, luat } = currentTabState;
    const last = allocated.current.get(activeGrade);
    if (last?.chuDeList === chuDeList && structureOf(last.luat) === structureOf(luat)) return;
    allocated.current.set(activeGrade, { chuDeList, luat });
    if (!currentTabState.manualPlan && currentTabState.chuDeList.length > 0) {
      const alloc = generateCauAllocation(currentTabState.chuDeList, currentTabState.luat || DEFAULT_LUAT);
      updateCurrentTabState((prev) => ({
        ...prev,
        cauList: alloc.cauList || [],
        unsolvableReason: alloc.unsolvableReason,
      }));
    }
  }, [currentTabState.chuDeList, currentTabState.luat, currentTabState.manualPlan, activeGrade]);

  // Audit Report for current active tab
  const auditReport = useMemo(() => {
    return runCv7991Audit(
      currentTabState?.chuDeList || [],
      currentTabState?.cauList || [],
      currentTabState?.luat || DEFAULT_LUAT,
      {
        grade: activeGrade || '',
        subject: currentTabState?.subject || '',
        examOrigin: currentTabState.examOrigin ?? null,
      }
    );
  }, [currentTabState?.chuDeList, currentTabState?.cauList, currentTabState?.luat, activeGrade, currentTabState?.subject, currentTabState.examOrigin]);

  // Tự lưu vào trình duyệt này: tải lại trang hoặc lỡ đóng tab không mất bài
  const [saveNote, setSaveNote] = useState(draft ? 'Đã mở lại bài đang làm dở.' : '');
  const pendingSave = useRef<(() => void) | undefined>(undefined);
  const untouched = useRef(true);
  useEffect(() => {
    if (untouched.current) { untouched.current = false; return; }
    const run = () => {
      pendingSave.current = undefined;
      saveDraft({ gradeLevel, activeGrade, activeTabs, tabStates, figures: allFigures })
        .then(() => setSaveNote(`Đã tự lưu lúc ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}.`))
        .catch((error) => {
          console.warn('Tự lưu lỗi:', error);
          setSaveNote('CHƯA tự lưu được trên trình duyệt này. Hãy tải file Word trước khi đóng trang.');
        });
    };
    pendingSave.current = run;
    const timer = setTimeout(run, 500);
    return () => clearTimeout(timer);
  }, [gradeLevel, activeGrade, activeTabs, tabStates, allFigures]);
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden') pendingSave.current?.(); };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, []);

  // Generation progress state
  const [isGenerating, setIsGenerating] = useState(false);
  const [progressStep, setProgressStep] = useState(0);
  const [progressMsg, setProgressMsg] = useState('');

  // Modals state
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  const [showBankModal, setShowBankModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showStandardExporterModal, setShowStandardExporterModal] = useState(false);
  const [printDocType, setPrintDocType] = useState<'exam' | 'answers' | 'matrix' | 'spec'>('exam');
  const [workspaceTab, setWorkspaceTab] = useState<'exam' | 'answers' | 'rubric' | 'matrix' | 'spec' | 'study_guide' | 'comparison'>('matrix');

  const toast = useToast();

  const library = useLibrary(tabStates, setTabStates, (message) => toast.error(message));

  // Bài vừa bị thay (xóa, khôi phục mặc định, mở đề cũ), giữ lại để hoàn tác cho tới khi có lần thay khác hoặc tải lại trang
  const [asking, setAsking] = useState<{ title: string; message: React.ReactNode; label: string; cancel?: string; danger?: boolean; run: () => void }>();
  const [backup, setBackup] = useState<{ grade: string; tab: GradeTabState; note: string; unit?: DonVi }>();
  const keepBackup = (next?: typeof backup) => {
    const inUse = new Set([...Object.values(latestTabs.current), ...(next ? [next.tab] : [])].flatMap((tab) => tab.uploadedDocs.map((d) => d.id)));
    backup?.tab.uploadedDocs.forEach((d) => { if (!inUse.has(d.id)) releaseCachedFile(d.id); });
    setBackup(next);
  };
  const backupExam = (grade: string, tab: GradeTabState) => keepBackup({ grade, tab, note: `Đã bỏ đề ${tab.generatedQuestions.length} câu ở Lớp ${grade} vì nội dung hoặc ma trận thay đổi.` });
  const handleUndoReplace = () => {
    if (!backup) return;
    const { grade, tab } = backup, now = latestTabs.current[grade];
    putTab(grade, atRevision(tab, (now?.examRevision ?? 0) + 1));
    if (backup.unit) setUnit(backup.unit);
    setBackup(undefined);
    showGrade(grade);
    toast.success(`Đã lấy lại bài ở Lớp ${grade}.`);
  };

  const askClear = () => {
    const tab = currentTabState, grade = activeGrade;
    const has = [
      tab.uploadedDocs.length && `${tab.uploadedDocs.length} tài liệu`,
      tab.cauList.length && 'ma trận và đặc tả',
      tab.generatedQuestions.length && `đề ${tab.generatedQuestions.length} câu`,
      [tab.topicTitle, tab.chapter, tab.learningOutcomes, tab.readingPassage].some((t) => t?.trim()) && 'nội dung bài học và yêu cầu cần đạt',
    ].filter(Boolean);
    if (!has.length) { toast.info(`Lớp ${grade} chưa có bài nào để xóa.`); return; }
    setAsking({
      title: `Xóa bài đang soạn ở Lớp ${grade}?`,
      message: <><p>Sẽ xóa: {has.join(', ')}.</p><p>Giữ lại: cấu hình kỳ thi, môn, cấu trúc đề, các lớp khác, Lịch sử và Ngân hàng. Xóa xong vẫn bấm Hoàn tác được.</p></>,
      label: 'Xóa bài', danger: true,
      run: () => {
        const tab = latestTabs.current[grade];       // AI có thể vừa đọc xong tài liệu trong lúc hộp hỏi đang mở
        keepBackup({ grade, tab, note: `Đã xóa bài ở Lớp ${grade}.` });
        beforeUpload.current.delete(grade);
        putTab(grade, {
          ...tab,
          chuDeList: [], cauList: [], uploadedDocs: [], generatedQuestions: [], shuffledCodes: [],
          topicTitle: '', chapter: '', knowledgeScope: '', learningOutcomes: '', readingPassage: '',
          reviews: undefined, shuffleOptions: undefined, periods: undefined, historyId: undefined, manualPageCount: undefined,
          activeExamCode: '101', unsolvableReason: undefined, examOrigin: undefined,
          manualPlan: false, examNeedsRegeneration: false, examRevision: tab.examRevision + 1,
        });
      },
    });
  };

  const askDefaults = () => {
    const tab = currentTabState, grade = activeGrade, base = createDefaultTabState(grade);
    const restructure = structureOf(tab.luat) !== structureOf(DEFAULT_LUAT);
    const unitChanges = UNIT_KEYS.filter((key) => (config[key] ?? 'A4') !== (DEFAULT_CONFIG[key] ?? 'A4'));
    const changes = [
      tab.examTitle !== base.examTitle && `tên kỳ thi: ${base.examTitle}`,
      tab.durationMinutes !== base.durationMinutes && `thời gian: ${base.durationMinutes} phút`,
      (tab.appUiScale ?? 'standard') !== 'standard' && 'cỡ chữ: Vừa',
      restructure && 'cấu trúc đề: 3-4-3 (12 câu nhiều lựa chọn, 4 câu Đúng – Sai, 3 câu tự luận)',
      tab.manualPageCount && 'số trang ghi trên đề: app tự đếm',
      ...unitChanges.map((key) => `${UNIT_LABELS[key]} (mọi lớp): ${key === 'showOfficialBadge' ? 'có ghi' : DEFAULT_CONFIG[key] ?? 'A4'}`),
    ].filter(Boolean) as string[];
    if (!changes.length) { toast.info(`Cấu hình Lớp ${grade} đang ở mặc định.`); return; }
    setAsking({
      title: `Khôi phục cấu hình mặc định ở Lớp ${grade}?`,
      message: <>
        <ul className="list-disc pl-4">{changes.map((c) => <li key={c}>{c}</li>)}</ul>
        <p>Giữ nguyên: môn, bộ sách, tài liệu, nội dung bài học.</p>
        {restructure && tab.cauList.length > 0 && <p className="font-semibold text-amber-900">Cấu trúc đề đổi nên ma trận phải chia lại{tab.generatedQuestions.length ? ' và đề hiện tại phải tạo lại' : ''}. Bấm Hoàn tác thì lấy lại được.</p>}
      </>,
      label: 'Khôi phục',
      run: () => {
        const tab = latestTabs.current[grade];
        keepBackup({ grade, tab, unit, note: `Đã khôi phục cấu hình mặc định ở Lớp ${grade}.` });
        setUnit({});
        // Tên, thời gian, cỡ chữ, đơn vị không làm đổi câu hỏi nên đề giữ nguyên
        const plain: GradeTabState = {
          ...tab, examTitle: base.examTitle, durationMinutes: base.durationMinutes, appUiScale: 'standard', manualPageCount: undefined,
          luat: restructure ? tab.luat : DEFAULT_LUAT,
        };
        if (restructure) setTabStates((prev) => ({ ...prev, [grade]: updateExamInputs(plain, { ...plain, luat: DEFAULT_LUAT }) }));
        else putTab(grade, plain);
      },
    });
  };

  const openHistoryExam = ({ grade, tab, examTitle }: ExamHistoryItem) => {
    const now = latestTabs.current[grade];
    if (now && (now.uploadedDocs.length || now.generatedQuestions.length || now.cauList.length) && now.historyId !== tab.historyId) {
      keepBackup({ grade, tab: now, note: `Đã mở “${examTitle}” từ Lịch sử, thay cho bài ở Lớp ${grade}.` });
    }
    putTab(grade, atRevision({
      ...createDefaultTabState(grade), ...tab, uploadedDocs: (tab.uploadedDocs ?? []).filter((d) => getCachedFile(d.id)),
    }, (now?.examRevision ?? 0) + 1));
    beforeUpload.current.delete(grade);
    showGrade(grade);
    setWorkspaceTab('exam');
    toast.success(`Đã mở đề ${tab.generatedQuestions.length} câu ở Lớp ${grade}.`);
  };

  /** Nạp bài từ Thư viện vào đúng môn, đúng lớp. Cùng môn thì thêm vào bài đang soạn; khác môn, hoặc đang là đề mẫu, thì thay và cho hoàn tác. */
  const handleLoadLibrary = (topics: CurriculumTopic[], subject: string, grade: string) => {
    const tab = latestTabs.current[grade] ?? createDefaultTabState(grade);
    const empty = !tab.topicTitle?.trim() && !tab.learningOutcomes?.trim() && !tab.uploadedDocs.length;
    const replace = tab.subject !== subject || empty;
    const { count, fields } = lessonsFromLibrary(topics, replace ? { chuDeList: [] } : tab);
    if (!count) { toast.info('Các bài này đã có trong ma trận đang soạn.'); return; }
    if (replace && latestTabs.current[grade] && (tab.chuDeList.length || tab.uploadedDocs.length || !empty)) {
      keepBackup({ grade, tab, note: `Đã nạp ${subject} Lớp ${grade} từ Thư viện, thay cho bài ${tab.subject} đang có ở Lớp ${grade}.` });
    }
    else if (ownExam(tab)) backupExam(grade, tab);
    const next = { ...tab, ...fields, subject, manualPlan: false, cauList: [], unsolvableReason: undefined, ...(replace ? { uploadedDocs: [], readingPassage: '' } : {}) };
    beforeUpload.current.delete(grade);
    allocated.current.delete(grade);
    setTabStates((prev) => ({ ...prev, [grade]: updateExamInputs(tab, next) }));
    showGrade(grade);
    toast.success(`Đã nạp ${count} bài ${subject} vào Lớp ${grade}. Đối chiếu yêu cầu cần đạt với chương trình trước khi dùng.`);
  };

  // Load Sample Exam (Grade 12 CV 7991 with 4 pre-shuffled codes)
  const handleLoadSampleExam = () => {
    if (activeGrade !== '12' || currentTabState.subject !== 'Toán học') return;
    setTabStates((prev) => ({
      ...prev,
      '12': { ...createDefaultTabState('12'), examRevision: prev['12'].examRevision + 1 },
    }));
    setWorkspaceTab('exam');
    toast.success('🎉 Đã nạp thành công Bộ đề mẫu chuẩn CV 7991 (gồm 4 mã đề 101, 102, 103, 104 & Bảng đối chiếu)!');
  };

  const planErrors = auditReport.checks.filter((check) =>
    !check.passed && check.id !== 'K12' && (check.type === 'ERROR' || check.id === 'K5'));
  const canApprovePlan = currentTabState.cauList.length > 0 && planErrors.length === 0;
  const matrixApproved = currentTabState.approvedMatrixRevision === currentTabState.examRevision;
  const specApproved = currentTabState.approvedSpecRevision === currentTabState.examRevision;

  const handleBuildMatrix = () => {
    setWorkspaceTab('matrix');
    if (currentTabState.chuDeList.length && !currentTabState.manualPlan) {
      toast.error('Đang dùng ma trận từ tài liệu/mẫu. Xóa nội dung cũ trước khi dựng từ YCCĐ nhập tay.');
      return;
    }
    try {
      const luat = currentTabState.luat;
      const plan = buildManualAssessmentPlan(config, luat);
      // Giữ số tiết đã nhập khi dựng lại ma trận
      plan.topics.forEach((topic) => topic.noiDung.forEach((unit) => { unit.trongSo = currentTabState.periods?.[unit.ten] ?? unit.trongSo; }));
      const allocation = plan.positions ? { cauList: plan.positions, unsolvableReason: undefined }
        : generateCauAllocation(plan.topics, luat);
      if (!allocation.cauList.length) throw new Error(allocation.unsolvableReason || 'Chưa phân bổ được câu hỏi.');
      updateCurrentTabState((prev) => ({
        ...prev,
        examRevision: prev.examRevision + 1,
        examOrigin: undefined,
        examNeedsRegeneration: prev.examNeedsRegeneration || prev.generatedQuestions.length > 0,
        generatedQuestions: [],
        shuffledCodes: [],
        activeExamCode: '101',
        chuDeList: plan.topics,
        cauList: allocation.cauList,
        unsolvableReason: allocation.unsolvableReason,
        manualPlan: true,
      }), () => toast.success(plan.positions
        ? 'Đã dựng ma trận theo vị trí câu/ý đã nhập.'
        : 'Đã dựng ma trận, điểm chia theo số tiết từng bài. Kiểm tra số tiết và phân bổ trước khi duyệt.'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Chưa dựng được ma trận.');
    }
  };

  // Ma trận do giáo viên tự ghi vị trí từng câu thì không chia lại theo số tiết
  const canApplyPeriods = !(currentTabState.manualPlan && currentTabState.cauList.some((c) => c.nguon === TEACHER_POSITION));
  const handleApplyPeriods = (periods: Record<string, number>) => {
    const chuDeList = currentTabState.chuDeList.map((topic) => ({
      ...topic, noiDung: topic.noiDung.map((unit) => ({ ...unit, trongSo: periods[unit.id] ?? unit.trongSo })),
    }));
    const { cauList, unsolvableReason } = generateCauAllocation(chuDeList, currentTabState.luat);
    updateCurrentTabState((prev) => ({
      ...prev, chuDeList, cauList, unsolvableReason,
      periods: { ...prev.periods, ...Object.fromEntries(chuDeList.flatMap((topic) => topic.noiDung.map((unit) => [unit.ten, unit.trongSo]))) },
    }), () => toast.success('Đã chia lại ma trận theo số tiết. Kiểm tra rồi duyệt lại.'));
  };

  const approveMatrix = () => {
    if (!canApprovePlan) return;
    updateCurrentTabState((tab) => ({ ...tab, approvedMatrixRevision: tab.examRevision }));
  };

  const approveSpec = () => {
    if (!matrixApproved || !canApprovePlan) return;
    updateCurrentTabState((tab) => ({ ...tab, approvedSpecRevision: tab.examRevision }));
  };

  // Thẩm định đề, sửa và đổi từng câu. Mọi việc gắn với đúng khối và đúng lần dựng ma trận lúc bắt đầu.
  const [reviewBusy, setReviewBusy] = useState<{ key?: string; message: string }>();
  const [editing, setEditing] = useState('');
  const [drawing, setDrawing] = useState<'' | 'rieng' | 'de'>('');
  const [undo, setUndo] = useState<Record<string, { question: QuestionItem; review?: QuestionReview; ideas?: Record<string, string> }>>({});
  const undoId = (key: string) => `${activeGrade}/${key}`;
  const patchExam = (grade: string, revision: number, change: (tab: GradeTabState) => Partial<GradeTabState>) => setTabStates((prev) => {
    const tab = prev[grade];
    return tab && tab.examRevision === revision && tab.generatedQuestions.length ? { ...prev, [grade]: { ...tab, ...change(tab) } } : prev;
  });
  const fail = (error: unknown) => { console.error(error); toast.error(error instanceof Error ? error.message : String(error)); };

  /** Bảng ý mà đề đang có được viết theo (không tính bảng mới còn chờ duyệt). */
  const tableInUse = (): IdeaTable | undefined => {
    const tab = latestTabs.current[activeGrade];
    return tab && [tab.ideaTable, tab.examTable].find((t) => t?.used && t.revision === tab.examRevision);
  };
  /** Ghi vào bảng mà đề đang có được viết theo, không đụng tới bảng mới đang chờ duyệt. */
  const changeUsed = (grade: string, revision: number, change: (table: IdeaTable) => IdeaTable) => setTabStates((prev) => {
    const tab = prev[grade], at = tab?.ideaTable?.used ? 'ideaTable' : 'examTable', table = tab?.[at];
    return tab && table?.used && tab.examRevision === revision && table.revision === revision ? { ...prev, [grade]: { ...tab, [at]: change(table) } } : prev;
  });
  const changeTable = (grade: string, revision: number, change: (table: IdeaTable) => IdeaTable) => setTabStates((prev) => {
    const tab = prev[grade];
    return tab?.ideaTable && tab.examRevision === revision && tab.ideaTable.revision === revision ? { ...prev, [grade]: { ...tab, ideaTable: change(tab.ideaTable) } } : prev;
  });
  const ideasOf = (table: IdeaTable | undefined, slot: ReturnType<typeof examSlots>[number]) => table && Object.fromEntries(unitsOf([slot]).flatMap((u) => (table.units[u.key] ? [[u.key, table.units[u.key]]] : [])));

  const reviewInto = async (questions: QuestionItem[], only?: string[], key?: string, table = tableInUse()) => {
    const { examRevision, cauList } = latestTabs.current[activeGrade] ?? currentTabState;
    const found = await reviewExam({ config, apiKey, questions, cauList, only, table, onProgress: (message) => setReviewBusy({ key, message }) });
    // Câu đã đổi trong lúc đang kiểm thì bỏ kết quả của nội dung cũ
    patchExam(activeGrade, examRevision, (tab) => ({
      reviews: { ...tab.reviews, ...Object.fromEntries(Object.entries(found).filter(([k]) => tab.generatedQuestions.some((q) => q.planId === k && openReview(found, q)))) },
    }));
    return found;
  };
  const runReview = async (questions: QuestionItem[], autoFix = false, table = tableInUse()) => {
    setReviewBusy({ message: 'Đang chuẩn bị kiểm đề...' });
    try {
      let found = await reviewInto(questions, undefined, undefined, table), fixed = 0;
      // Viết lại tối đa hai lượt; lượt hai chỉ dành cho câu vẫn còn lỗi nặng
      for (let round = 0; autoFix && round < 2; round++) {
        const next = await repairWeak(questions, found, table, round > 0);
        ({ questions, found, table } = next);
        fixed += next.fixed;
        if (!next.fixed) break;
      }
      const all = Object.values(found);
      const errors = all.filter((r) => r.issues.some((i) => i.severity === 'error')).length;
      const notes = all.filter((r) => r.issues.length).length - errors;
      const did = fixed ? ` App đã tự viết lại ${fixed} câu chưa đạt.` : '';
      if (errors) toast.error(`Kiểm đề xong: ${errors} câu có lỗi, ${notes} câu cần xem.${did} Chi tiết ở mục Kiểm đề.`);
      else toast.success(`Kiểm đề xong: không thấy câu lỗi${notes ? `, ${notes} câu cần xem` : ''}.${did}`);
    } catch (error) {
      fail(new Error(`Chưa kiểm được đề: ${(error instanceof Error ? error.message : String(error)).replace(/\.$/, '')}. Đề vẫn giữ nguyên, có thể bấm kiểm lại.`));
    } finally { setReviewBusy(undefined); }
  };

  /** Ngay sau khi tạo đề: viết lại một lượt các câu chưa đạt rồi kiểm lại. Chỉ nhận câu mới khi nó tốt hơn câu cũ. */
  const repairWeak = async (questions: QuestionItem[], found: Record<string, QuestionReview>, table?: IdeaTable, onlyErrors = false) => {
    const same = { questions, found, table, fixed: 0 };
    const keys = repairKeys(found).filter((k) => !onlyErrors || found[k].issues.some((i) => i.severity === 'error')).slice(0, 8);
    const { examRevision, cauList, chuDeList, luat } = latestTabs.current[activeGrade] ?? currentTabState;
    if (!keys.length) return same;
    try {
      setReviewBusy({ message: `Đang tự viết lại ${keys.length} câu chưa đạt...` });
      const faults = Object.fromEntries(keys.map((k) => [k, found[k].issues.filter((i) => i.kind !== 'evidence').map((i) => i.text)]));
      // Chỗ bị báo trùng thì giao cho nó một ý dự phòng rồi mới viết lại
      const slots = examSlots(cauList), groups = ideaGroups(cauList, chuDeList);
      const trialTable = table && keys.reduce((t, k) => retarget(t, slots.find((s) => s.key === k)!, found[k].issues, groups), table);
      const { rewritten } = await rewriteQuestions(config, apiKey, keys, questions, cauList, chuDeList, luat, faults, 1, trialTable && tableOutline(trialTable, slots));      // một lượt thôi, để không tốn thêm lượt gọi
      if (!rewritten.size) return same;
      const trial = questions.map((q) => rewritten.get(q.planId ?? '') ?? q);
      const again = await reviewExam({ config, apiKey, questions: trial, cauList, only: [...rewritten.keys()], table: trialTable, onProgress: () => setReviewBusy({ message: `Đang kiểm lại ${rewritten.size} câu vừa viết...` }) });
      const better = [...rewritten.keys()].filter((k) => again[k] && badness(again[k]) < badness(found[k]) && !strays(again[k], found[k]));
      const tab = latestTabs.current[activeGrade];
      const taken = better.filter((k) => tab?.examRevision === examRevision && tab.generatedQuestions.some((q) => q.id === questions.find((x) => x.planId === k)!.id));      // Thầy đã sửa câu nào trong lúc chờ thì không đè lên
      taken.forEach((k) => {
        const old = questions.find((q) => q.planId === k)!;
        const slot = slots.find((s) => s.key === k)!;
        setUndo((prev) => ({ ...prev, [undoId(k)]: { question: old, review: found[k], ideas: ideasOf(table, slot) } }));
        replaceQuestion(activeGrade, examRevision, k, rewritten.get(k)!, again[k]);
        if (trialTable) changeUsed(activeGrade, examRevision, (t) => adoptSlot(t, trialTable, slot));
      });
      return {
        questions: questions.map((q) => (taken.includes(q.planId ?? '') ? rewritten.get(q.planId!)! : q)), fixed: taken.length,
        found: { ...found, ...Object.fromEntries(taken.map((k) => [k, again[k]])) },
        table: table && trialTable && taken.reduce((t, k) => adoptSlot(t, trialTable, slots.find((s) => s.key === k)!), table),
      };
    } catch (error) {
      console.warn('Chưa tự viết lại được:', error);
      return same;
    }
  };

  /** Thay một câu trong đề gốc rồi dựng lại mọi mã đề theo đúng cách trộn đang dùng. */
  const replaceQuestion = (grade: string, revision: number, key: string, next: QuestionItem, review?: QuestionReview) =>
    patchExam(grade, revision, (tab) => {
      const generatedQuestions = tab.generatedQuestions.map((q) => (q.planId === key ? next : q));
      const reviews = { ...tab.reviews };
      if (review) reviews[key] = review; else delete reviews[key];
      const options = tab.shuffleOptions ?? { variantCount: tab.shuffledCodes?.length || 4, namingPreset: 'custom' as const, customCodeList: tab.shuffledCodes?.map((c) => c.code) };
      return { generatedQuestions, reviews, shuffledCodes: generateShuffledCodes(generatedQuestions, options, grade) };
    });
  const remember = (question: QuestionItem) => setUndo((prev) => ({
    ...prev, [undoId(question.planId!)]: { question, review: openReview(latestTabs.current[activeGrade]?.reviews, question),
      ideas: ideasOf(tableInUse(), examSlots(latestTabs.current[activeGrade]?.cauList).find((s) => s.key === question.planId)!) },
  }));

  /** Đổi câu theo yêu cầu. `fixing`: bấm Viết lại câu lỗi thì chỉ nhận câu mới khi nó ít lỗi hơn câu cũ. */
  const handleRewrite = async (keys: string[], fixing = false) => {
    const revision = currentTabState.examRevision;
    let questions = currentTabState.generatedQuestions;
    const changed: string[] = [];
    const before = tableInUse(), groups = ideaGroups(currentTabState.cauList, currentTabState.chuDeList), allSlots = examSlots(currentTabState.cauList);
    let table = before;
    try {
      for (const [i, key] of keys.entries()) {
        const old = questions.find((q) => q.planId === key)!;
        const slot = examSlots(currentTabState.cauList).find((s) => s.key === key)!;
        setReviewBusy({ key, message: `Đang viết lại ${slotLabel(slot)}${keys.length > 1 ? ` (${i + 1}/${keys.length})` : ''}...` });
        const issues = openReview(currentTabState.reviews, old)?.issues ?? [], faults = issues.map((x) => x.text);
        const trial = table && retarget(table, slot, issues, groups, !fixing);
        try {
          const next = await rewriteQuestion(config, apiKey, key, questions, currentTabState.cauList, currentTabState.chuDeList, currentTabState.luat, faults, trial && tableOutline(trial, allSlots));
          if (latestTabs.current[activeGrade]?.examRevision !== revision) { toast.info('Ma trận đã thay đổi nên bỏ kết quả viết lại.'); return; }
          remember(old);
          questions = questions.map((q) => (q.planId === key ? next : q));
          replaceQuestion(activeGrade, revision, key, next);
          if (trial) { table = trial; changeUsed(activeGrade, revision, (t) => adoptSlot(t, trial, slot)); }
          changed.push(key);
        } catch (error) { fail(error); }
      }
      if (!changed.length) return;
      const reviews = await reviewInto(questions, changed, changed.length === 1 ? changed[0] : undefined, table);
      const kept = !fixing ? [] : changed.filter((key) => {
        const before = openReview(currentTabState.reviews, currentTabState.generatedQuestions.find((q) => q.planId === key)!);
        return before && reviews[key] && (badness(reviews[key]) >= badness(before) || strays(reviews[key], before));
      });
      kept.forEach((key) => {
        const old = currentTabState.generatedQuestions.find((q) => q.planId === key)!, next = questions.find((q) => q.planId === key)!;
        const tab = latestTabs.current[activeGrade];
        if (tab?.examRevision !== revision || !tab.generatedQuestions.some((q) => q.id === next.id)) return;      // Thầy đã sửa câu này trong lúc chờ
        replaceQuestion(activeGrade, revision, key, old, openReview(currentTabState.reviews, old));
        if (before) changeUsed(activeGrade, revision, (t) => adoptSlot(t, before, allSlots.find((s) => s.key === key)!));
        setUndo(({ [undoId(key)]: _, ...rest }) => rest);
      });
      if (kept.length === changed.length) { toast.info(`AI viết lại ${changed.length} câu nhưng không khá hơn nên app giữ câu cũ. Thầy có thể bấm Sửa câu để tự chỉnh.`); return; }
      const found = changed.filter((key) => !kept.includes(key)).map((key) => reviews[key]).filter(Boolean);
      const still = found.filter((r) => r.issues.some((x) => x.severity === 'error')).length;
      if (kept.length) toast.info(`${kept.length} câu viết lại không khá hơn nên app giữ câu cũ.`);
      if (still) toast.error(`Đã đổi ${found.length} câu, còn ${still} câu máy vẫn báo lỗi.`);
      else toast.success(`Đã đổi ${found.length} câu và kiểm lại, không thấy lỗi.`);
    } catch (error) {
      fail(new Error(`Đã đổi câu nhưng chưa kiểm lại được: ${error instanceof Error ? error.message : error}`));
    } finally { setReviewBusy(undefined); }
  };

  const editingQuestion = currentTabState.generatedQuestions.find((q) => q.planId === editing);
  const editingSlot = examSlots(currentTabState.cauList).find((s) => s.key === editing);
  const handleSaveEdit = (draft: QuestionItem): string | undefined => {
    if (!editingQuestion || !editingSlot) return 'Câu này không còn trong đề.';
    const others = currentTabState.generatedQuestions.filter((q) => q.planId !== editing);
    try {
      const next = bindToSlot(draft, editingSlot, currentTabState.chuDeList);
      const flaw = draftFlaw(next, others);
      if (flaw) return `Câu này ${flaw}.`;
      if (next.drawing && fingerprint(next) !== fingerprint(editingQuestion)) delete next.drawing;      // chữ đã sửa tay thì không tự sinh bộ số khác được nữa
      remember(editingQuestion);
      replaceQuestion(activeGrade, currentTabState.examRevision, editing, next);
      toast.success(`Đã sửa ${slotLabel(editingSlot)} trong mọi mã đề. Kết quả kiểm cũ của câu này không còn hiệu lực.`);
      return undefined;
    } catch (error) { return error instanceof Error ? error.message : String(error); }
  };
  /** Đưa câu có bản vẽ vào một vị trí của ma trận; các mã đề khác tự có bộ số riêng khi dựng lại. */
  const handleInsertDrawing = (key: string, spec: DrawingSpec): string | undefined => {
    const { generatedQuestions, cauList, chuDeList, examRevision } = currentTabState;
    const slot = examSlots(cauList).find((s) => s.key === key), old = generatedQuestions.find((q) => q.planId === key);
    if (!slot || !old) return 'Vị trí này không còn trong đề.';
    try {
      const next = bindToSlot({
        id: `${key}_${Date.now()}`, part: old.part, type: old.type, level: old.level, topic: old.topic, score: old.score,
        ...drawnContent(spec, slot.type as DrawnType),
      }, slot, chuDeList);
      const flaw = draftFlaw(next, generatedQuestions.filter((q) => q.planId !== key));
      if (flaw) return `Câu này ${flaw}.`;
      remember(old);
      replaceQuestion(activeGrade, examRevision, key, next);
      toast.success(`Đã đưa bản vẽ vào ${slotLabel(slot)}; mỗi mã đề có bộ số và đáp án riêng.`);
      return undefined;
    } catch (error) { return error instanceof Error ? error.message : String(error); }
  };
  const handleInsertBank = (key: string, source: QuestionItem): string | undefined => {
    const { generatedQuestions, cauList, chuDeList, examRevision } = currentTabState;
    const slot = examSlots(cauList).find((s) => s.key === key), old = generatedQuestions.find((q) => q.planId === key);
    if (!slot || !old) return 'Vị trí này không còn trong đề.';
    try {
      const { essayParts, ...rest } = source;
      const split = slot.items.some((c) => c.y) && slot.type === 'TL';
      const next = bindToSlot({
        ...rest, id: `${key}_${Date.now()}`,
        ...(split ? { question: essayStem(source), essayParts: essayParts?.map((part, i) => ({ ...part, positionId: slot.items[i]?.id })) } : {}),
      }, slot, chuDeList);
      const flaw = draftFlaw(next, generatedQuestions.filter((q) => q.planId !== key));
      if (flaw) return `Câu này ${flaw}.`;
      remember(old);
      replaceQuestion(activeGrade, examRevision, key, next);
      toast.success(`Đã thay ${slotLabel(slot)} trong mọi mã đề. Muốn đổi lại thì bấm “Lấy lại câu cũ” ở mục Kiểm đề.`);
      return undefined;
    } catch (error) { return error instanceof Error ? error.message : String(error); }
  };
  const handleUndo = (key: string) => {
    const saved = undo[undoId(key)];
    if (!saved) return;
    replaceQuestion(activeGrade, currentTabState.examRevision, key, saved.question, saved.review);
    if (saved.ideas) changeUsed(activeGrade, currentTabState.examRevision, (t) => Object.entries(saved.ideas!).reduce((x, [unit, id]) => (x.units[unit] === id ? x : swapIdea(x, unit, id)), t));
    setUndo(({ [undoId(key)]: _, ...rest }) => rest);
  };

  const showTable = () => setTimeout(() => document.getElementById('idea-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  /** Bước 1 của tạo đề: tách bài thành các ý riêng, xếp mỗi ý một chỗ, đưa giáo viên duyệt. Đề đang có vẫn giữ cho tới khi đề mới viết xong. */
  const handleBuildIdeas = async () => {
    if (isGenerating) return;
    const grade = activeGrade, revision = currentTabState.examRevision;
    setIsGenerating(true);
    setProgressStep(1);
    setProgressMsg('Đang chuẩn bị lập bảng ý kiến thức...');
    try {
      const table = await buildIdeaTable(config, apiKey, currentTabState.cauList, currentTabState.chuDeList, revision, (step, msg) => { setProgressStep(step); setProgressMsg(msg); });
      if (latestTabs.current[grade]?.examRevision !== revision) { toast.info('Cấu hình đã thay đổi trong lúc lập bảng ý. Hãy bấm tạo đề lại theo cấu hình mới.'); return; }
      setTabStates((prev) => (prev[grade]?.examRevision === revision ? { ...prev, [grade]: { ...prev[grade], ideaTable: table, examTable: prev[grade].ideaTable?.used ? prev[grade].ideaTable : prev[grade].examTable } } : prev));
      const wrong = Object.values(table.faults ?? {}).flat().length;
      if (wrong) toast.error(`Đã lập bảng ý. App soát thấy ${wrong} chỗ sai chuyên môn, đã báo đỏ kèm cách sửa. Thầy xem rồi hãy duyệt.`);
      else toast.success('Đã lập bảng ý kiến thức. Thầy xem, sửa nếu cần, rồi bấm “Duyệt bảng ý và viết đề”.');
      if (latestGrade.current === grade) showTable();
    } catch (err: any) {
      console.error('Idea table error:', err);
      toast.error(`Chưa lập được bảng ý: ${err.message}`);
    } finally {
      setIsGenerating(false);
      setProgressStep(0);
      setProgressMsg('');
    }
  };

  // Generate Questions with Gemini AI
  const handleGenerateQuestions = async (approved?: IdeaTable) => {
    if (isGenerating) return;
    if (!matrixApproved || !specApproved || !canApprovePlan) {
      toast.error('Duyệt ma trận A và đặc tả B theo cấu hình hiện tại trước khi tạo đề.');
      return;
    }

    const revision = currentTabState.examRevision;
    if (!approved && usesIdeaTable(config)) {
      const waiting = currentTabState.ideaTable;
      if (waiting && waiting.revision === revision && !waiting.used) { toast.info('Bảng ý đang chờ Thầy duyệt. Duyệt xong AI mới viết đề.'); showTable(); return; }
      await handleBuildIdeas();
      return;
    }
    setIsGenerating(true);
    setProgressStep(1);
    setProgressMsg('Đang khởi tạo tiến trình sinh đề thi AI...');

    try {
      const generated = await generateExamQuestions(
        config,
        apiKey,
        (step, msg) => {
          setProgressStep(step);
          setProgressMsg(msg);
        },
        false,
        currentTabState.cauList,
        currentTabState.chuDeList,
        currentTabState.luat,
        approved && tableOutline(approved, examSlots(currentTabState.cauList))
      );

      const autoCodes = generateShuffledCodes(
        generated,
        AUTO_SHUFFLE,
        activeGrade
      );

      if (latestTabs.current[activeGrade]?.examRevision !== revision) {
        toast.info('Cấu hình đã thay đổi trong lúc tạo đề. Hãy tạo lại đề theo cấu hình mới.');
        return;
      }
      setTabStates((prev) => {
        const tab = prev[activeGrade];
        if (!tab || tab.examRevision !== revision) return prev;
        return {
          ...prev,
          [activeGrade]: {
            ...tab,
            examOrigin: { grade: config.grade, subject: config.subject },
            examNeedsRegeneration: false,
            historyId: newHistoryId(activeGrade),
            generatedQuestions: generated,
            manualPageCount: undefined,
            shuffledCodes: autoCodes,
            shuffleOptions: AUTO_SHUFFLE,
            reviews: undefined,
            activeExamCode: '101',
            ideaTable: approved && { ...approved, used: true },
            examTable: undefined,
          },
        };
      });

      setUndo({});
      void runReview(generated, true, approved);
      if (latestGrade.current === activeGrade) setWorkspaceTab('exam');
      toast.success(`🎉 Đã sinh thành công ${generated.length} câu hỏi và tự động tạo 4 mã đề (101, 102, 103, 104) chuẩn CV 7991!`);
      const unused = (config.figures ?? []).filter((f) => !generated.some((q) => q.figure?.id === f.id));
      if (config.figures?.length) {
        toast.info(`Đề dùng ${config.figures.length - unused.length}/${config.figures.length} hình đã duyệt.${unused.length ? ` Chưa dùng: ${unused.map((f) => f.label || `hình trang ${f.page}`).join(', ')}.` : ''}`);
      }
    } catch (err: any) {
      console.error('Generate error:', err);
      toast.error(`Lỗi sinh đề: ${err.message}`);
    } finally {
      setIsGenerating(false);
      setProgressStep(0);
      setProgressMsg('');
    }
  };

  // Đề gốc và mọi mã đề đều phải khớp ma trận mới được xuất
  const planMismatch = useMemo(() => {
    const { generatedQuestions, shuffledCodes, cauList, chuDeList } = currentTabState;
    if (!generatedQuestions.length) return undefined;
    return [generatedQuestions, ...(shuffledCodes ?? []).map((code) => code.questions)]
      .map((list) => examPlanError(list, cauList, chuDeList) ?? essayReleaseError(list, cauList)).find(Boolean);
  }, [currentTabState]);
  const releaseBlocked = !!planMismatch || currentTabState.generatedQuestions.length === 0
    || currentTabState.examOrigin?.grade !== config.grade
    || currentTabState.examOrigin?.subject !== config.subject;
  const releaseMessage = planMismatch ?? (currentTabState.examNeedsRegeneration
    ? 'Cấu hình đã thay đổi. Hãy tạo lại đề trước khi xuất.'
    : 'Chưa có câu hỏi. Hãy tạo đề trước khi xuất.');
  const openStandardExporter = () => {
    if (releaseBlocked) {
      toast.error(releaseMessage);
      return;
    }
    setShowStandardExporterModal(true);
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
        <Header
          config={config}
          hasApiKey={!!apiKey}
          onOpenApiKey={() => setShowApiKeyModal(true)}
          onOpenQuestionBank={() => setShowBankModal(true)}
          onOpenHistory={() => setShowHistoryModal(true)}
          onResetDefaults={askDefaults}
          onOpenStandardExporter={openStandardExporter}
          savedBankCount={library.bank.length}
          historyCount={library.history.length}
          onConfigChange={(newCfg) => {
            updateCurrentTabState((prev) => ({
              ...prev,
              subject: newCfg.subject !== undefined ? newCfg.subject : prev.subject,
              appUiScale: newCfg.appUiScale !== undefined ? newCfg.appUiScale : prev.appUiScale,
            }));
          }}
        />

        <main className="flex-1 max-w-[1720px] w-full mx-auto p-3 sm:p-5 lg:p-6 space-y-6">
          {backup && (
            <div role="status" className="no-print flex flex-wrap items-center gap-2 rounded-lg border border-blue-300 bg-blue-50 px-4 py-2.5 text-sm text-blue-950">
              <span className="min-w-0 flex-1">{backup.note}</span>
              <button type="button" onClick={handleUndoReplace} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"><Undo2 className="h-3.5 w-3.5" /> Hoàn tác</button>
              <button type="button" aria-label="Ẩn dòng này, không hoàn tác nữa" title="Ẩn, không hoàn tác nữa" onClick={() => keepBackup(undefined)} className="cursor-pointer rounded p-1.5 text-blue-900 hover:bg-blue-100"><X className="h-4 w-4" /></button>
            </div>
          )}
          {saveNote && <p role="status" aria-live="off" className="no-print -mb-3 text-right text-xs text-slate-600">{saveNote}</p>}
          {/* Top Section: App Configuration & Workflow arranged Horizontally */}
          <section id="config-section" className="w-full">
            <ConfigPanel
              renderFigures={(openFilePicker) => (
                <FigureLibrary docs={currentTabState.uploadedDocs} figures={tabFigures} apiKey={apiKey} onChange={setAllFigures} onUpload={openFilePicker} />
              )}
              config={config}
              onChangeConfig={(newCfg, resetMatrix, done) => {
                if (newCfg.gradeLevel && newCfg.gradeLevel !== gradeLevel) {
                  setGradeLevel(newCfg.gradeLevel);
                }
                changeSettings(newCfg);
                updateCurrentTabState((prev) => ({
                  ...prev,
                  subject: newCfg.subject,
                  textbook: newCfg.textbook,
                  topicTitle: newCfg.topicTitle !== undefined ? newCfg.topicTitle : prev.topicTitle,
                  chapter: newCfg.chapter !== undefined ? newCfg.chapter : prev.chapter,
                  knowledgeScope: newCfg.knowledgeScope !== undefined ? newCfg.knowledgeScope : prev.knowledgeScope,
                  learningOutcomes: newCfg.learningOutcomes !== undefined ? newCfg.learningOutcomes : prev.learningOutcomes,
                  readingPassage: newCfg.readingPassage !== undefined ? newCfg.readingPassage : prev.readingPassage,
                  uploadedDocs: newCfg.uploadedDocs !== undefined ? newCfg.uploadedDocs : prev.uploadedDocs,
                  ...(resetMatrix ? { chuDeList: [], cauList: [], unsolvableReason: undefined } : {}),
                }), done);
              }}
              chuDeList={currentTabState.chuDeList}
              onChangeChuDeList={(newChuDe) => {
                updateCurrentTabState((prev) => ({
                  ...prev,
                  chuDeList: newChuDe,
                  manualPlan: false,

                }));
              }}
              luat={currentTabState.luat}
              onChangeLuat={(newLuat, done) => {
                updateCurrentTabState((prev) => ({
                  ...prev,
                  luat: newLuat,
                }), done);
              }}
              onLoadLibrary={handleLoadLibrary}
              activeGrade={activeGrade}
              availableGrades={gradeLevel === 'THPT' ? ['12', '11', '10'] : ['9', '8', '7']}
              activeTabs={activeTabs}
              docCountsByGrade={docCountsByGrade}
              onAddDocs={handleAddDocs}
              onAnalyzed={handleAnalyzed}
              otherTabsWithDocs={otherTabsWithDocs}
              onCopyDocsFromGrade={handleCopyDocsFromGrade}
              onSelectGradeLevel={handleSelectGradeLevel}
              onSelectTab={handleSelectTab}
              onAddTab={handleAddTab}
              onRemoveTab={handleRemoveTab}
              onGenerate={() => void handleGenerateQuestions()}
              onBuildMatrixOnly={handleBuildMatrix}
              onOpenDrawing={() => setDrawing('rieng')}
              isGenerating={isGenerating}
              apiKey={apiKey}
              onClearOldContent={askClear}
            />
          </section>

          {/* Stepper Progress */}
          {isGenerating && (
            <GenerationStepper currentStep={progressStep} message={progressMsg} />
          )}

          {currentTabState.ideaTable && currentTabState.ideaTable.revision === currentTabState.examRevision && currentTabState.cauList.length > 0 && (
            <IdeaTablePanel
              key={`${activeGrade}/${currentTabState.examRevision}`}
              table={currentTabState.ideaTable}
              cauList={currentTabState.cauList}
              chuDeList={currentTabState.chuDeList}
              busy={isGenerating || !!reviewBusy}
              onChange={(change) => changeTable(activeGrade, currentTabState.examRevision, change)}
              onApprove={() => void handleGenerateQuestions(latestTabs.current[activeGrade]?.ideaTable)}
              onRebuild={() => void handleBuildIdeas()}
            />
          )}

          {/* Bottom Section: Full-Width Workspace underneath */}
          <section id="workspace-section" className="w-full">
            <Workspace
              config={config}
              releaseMessage={releaseBlocked ? releaseMessage : undefined}
              examOrigin={currentTabState.examOrigin}
              chuDeList={currentTabState.chuDeList || []}
              cauList={currentTabState.cauList || []}
              luat={currentTabState.luat || DEFAULT_LUAT}
              questions={currentTabState.generatedQuestions || []}
              activeTab={workspaceTab}
              onTabChange={setWorkspaceTab}
              onApplyPeriods={canApplyPeriods ? handleApplyPeriods : undefined}
              onUpdateCauList={(updated) => {
                const content = (list: CauItem[]) => JSON.stringify(list.map(({ nguon: _, ...rest }) => rest));
                updateCurrentTabState((prev) => (content(prev.cauList) === content(updated) ? { ...prev, cauList: updated } : {
                  ...prev,
                  cauList: updated,
                  examRevision: prev.examRevision + 1,
                  examOrigin: undefined,
                  examNeedsRegeneration: prev.examNeedsRegeneration || prev.generatedQuestions.length > 0,
                  generatedQuestions: [],
                  shuffledCodes: [],
                  activeExamCode: '101',
                }));
              }}
              onPrint={(type, examCode) => {
                if (releaseBlocked && type !== 'matrix' && type !== 'spec') {
                  toast.error(releaseMessage);
                  return;
                }
                setPrintDocType(type);
                if (examCode) {
                  updateCurrentTabState((prev) => ({
                    ...prev,
                    activeExamCode: examCode,
                  }));
                }
                setShowPrintModal(true);
              }}
              onOpenStandardExporter={openStandardExporter}
              onConfigChange={changeSettings}
              planReview={{
                matrixApproved,
                specApproved,
                canApprove: canApprovePlan,
                errors: planErrors.map((check) => check.id),
                approveMatrix,
                approveSpec,
              }}
              shuffledCodes={currentTabState.shuffledCodes || []}
              reviews={currentTabState.reviews}
              reviewActions={{
                busy: reviewBusy,
                undoable: new Set(Object.keys(undo).filter((id) => id.startsWith(`${activeGrade}/`)).map((id) => id.split('/')[1])),
                onReview: () => void runReview(currentTabState.generatedQuestions),
                onRewrite: (keys, fixing) => void handleRewrite(keys, fixing),
                onEdit: setEditing,
                onKeep: (key) => patchExam(activeGrade, currentTabState.examRevision, (tab) =>
                  tab.reviews?.[key] ? { reviews: { ...tab.reviews, [key]: { ...tab.reviews[key], accepted: true } } } : {}),
                onUndo: handleUndo,
                onBank: (key) => {
                  const q = currentTabState.generatedQuestions.find((x) => x.planId === key);
                  if (!q) return;
                  if (library.bank.some((x) => fingerprint(x.question) === fingerprint(q))) { toast.info('Câu này đã có trong ngân hàng.'); return; }
                  void library.saveToBank(q, config.subject, config.grade).then(() => toast.success('Đã lưu câu vào ngân hàng.'), () => undefined);
                },
                onDraw: /công nghệ/i.test(config.subject) ? () => setDrawing('de') : undefined,
              }}
              onUpdateShuffledCodes={(codes, options) => {
                updateCurrentTabState((prev) => ({
                  ...prev,
                  shuffledCodes: codes,
                  shuffleOptions: options,
                }));
              }}
              activeExamCode={currentTabState.activeExamCode || '101'}
              onSelectExamCode={(code) => {
                updateCurrentTabState((prev) => ({
                  ...prev,
                  activeExamCode: code,
                }));
              }}
              onLoadSampleExam={activeGrade === '12' && config.subject === 'Toán học'
                ? handleLoadSampleExam : undefined}
            />
          </section>
        </main>

        <ConfirmModal isOpen={!!asking} title={asking?.title ?? ''} message={asking?.message} confirmLabel={asking?.label} cancelLabel={asking?.cancel ?? 'Hủy'}
          isDestructive={asking?.danger} onConfirm={() => asking?.run()} onClose={() => setAsking(undefined)} />
        <ExamHistoryModal
          isOpen={showHistoryModal}
          onClose={() => setShowHistoryModal(false)}
          history={library.history}
          onRestore={openHistoryExam}
          onDeleteHistoryItem={library.removeHistory}
          onClearAllHistory={library.clearHistory}
          onImportHistory={library.importHistory}
        />
        {showBankModal && (
          <QuestionBankModal
            onClose={() => setShowBankModal(false)}
            bank={library.bank}
            subject={config.subject}
            questions={currentTabState.generatedQuestions}
            cauList={currentTabState.cauList}
            onInsert={handleInsertBank}
            onDelete={library.removeFromBank}
            onImport={library.importBank}
            onSave={(q, id) => library.saveToBank(q, library.bank.find((x) => x.id === id)?.subject ?? config.subject, library.bank.find((x) => x.id === id)?.grade ?? config.grade, id)}
          />
        )}

        {/* Api Key Modal */}
        {showApiKeyModal && <ApiKeyModal
          onClose={() => setShowApiKeyModal(false)}
          apiKey={apiKey}
          onSaveApiKey={(k) => {
            setApiKey(k || (import.meta.env.VITE_GEMINI_API_KEY as string) || '');
            if (k) localStorage.setItem(STORAGE_KEY_API_KEY, k); else localStorage.removeItem(STORAGE_KEY_API_KEY);
          }}
        />}

        {drawing && (
          <DrawingWorkshop
            forExam={drawing === 'de'}
            questions={/công nghệ/i.test(config.subject) ? currentTabState.generatedQuestions : []}
            cauList={currentTabState.cauList}
            chuDeList={currentTabState.chuDeList}
            codes={(currentTabState.shuffledCodes ?? []).map((c) => c.code)}
            onInsert={handleInsertDrawing}
            onClose={() => setDrawing('')}
          />
        )}
        {editingQuestion && editingSlot && (
          <EditQuestionModal
            key={editing}
            title={slotLabel(editingSlot)}
            question={editingQuestion}
            figures={(config.figures ?? []).filter((f) => !currentTabState.generatedQuestions.some((q) => q.planId !== editing && q.figure?.id === f.id))}
            onSave={handleSaveEdit}
            onClose={() => setEditing('')}
          />
        )}

        {/* Print Modal */}
        {showPrintModal && (!releaseBlocked || printDocType === 'matrix' || printDocType === 'spec') && (
          <PrintPreviewModal
            onClose={() => setShowPrintModal(false)}
            docType={printDocType}
            config={config}
            questions={
              (currentTabState.shuffledCodes &&
                currentTabState.shuffledCodes.find((c) => c.code === currentTabState.activeExamCode)?.questions) ||
              currentTabState.generatedQuestions
            }
            chuDeList={currentTabState.chuDeList}
            cauList={currentTabState.cauList}
            luat={currentTabState.luat}
            examCode={currentTabState.activeExamCode || '101'}
            releaseMessage={releaseBlocked ? releaseMessage : undefined}
          />
        )}

        {/* Standard Exporter Modal */}
        {showStandardExporterModal && !releaseBlocked && <StandardExamExporterModal
          onClose={() => setShowStandardExporterModal(false)}
          config={config}
          questions={currentTabState.generatedQuestions}
          shuffledCodes={currentTabState.shuffledCodes || []}
          initialExamCode={currentTabState.activeExamCode || '101'}
          onChangeConfig={changeSettings}
        />}

        {/* Mobile Fixed Bottom Dock for 1-Tap Touch Navigation */}
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-slate-900/95 text-white backdrop-blur-md border-t border-slate-800 px-3 py-2 flex justify-around items-center md:hidden shadow-2xl no-print">
          <button
            onClick={() => {
              const el = document.getElementById('config-section');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            }}
            className="flex flex-col items-center gap-1 text-[10px] font-bold text-slate-300 hover:text-white transition active:scale-95"
          >
            <Sliders className="w-5 h-5 text-indigo-400" />
            <span>1. Cấu hình & AI</span>
          </button>

          <button
            onClick={() => {
              const el = document.getElementById('workspace-section');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            }}
            className="flex flex-col items-center gap-1 text-[10px] font-bold text-slate-300 hover:text-white transition active:scale-95"
          >
            <Grid className="w-5 h-5 text-blue-400" />
            <span>2. Ma trận & Đề thi</span>
          </button>

          <button
            onClick={openStandardExporter}
            className="flex flex-col items-center gap-1 text-[10px] font-bold text-amber-300 hover:text-amber-200 transition active:scale-95 bg-gradient-to-r from-amber-500/20 to-orange-500/20 px-3 py-1 rounded-xl border border-amber-500/40"
          >
            <FileDown className="w-5 h-5 text-amber-400 animate-pulse" />
            <span>3. Xuất đề CV 7991</span>
          </button>
        </div>
      </div>
    </ErrorBoundary>
  );
}
