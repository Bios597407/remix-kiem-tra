import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Sliders, Grid, FileDown, Sparkles } from 'lucide-react';
import Header from './components/Header';
import ConfigPanel from './components/ConfigPanel';
import Workspace from './components/Workspace';
import GenerationStepper from './components/GenerationStepper';
import ApiKeyModal from './components/ApiKeyModal';
import ExamHistoryModal from './components/ExamHistoryModal';
import ConfirmModal from './components/ConfirmModal';
import PrintPreviewModal from './components/PrintPreviewModal';
import StandardExamExporterModal from './components/StandardExamExporterModal';
import { useToast } from './components/Toast';
import ErrorBoundary from './components/ErrorBoundary';

import {
  ExamConfig,
  QuestionItem,
  GradeLevel,
  ChuDeItem,
  LuatConfig,
  NangLucItem,
  CauItem,
  GradeTabState,
  ShuffleOptions,
  ExamHistoryItem,
  UploadedDocItem,
} from './types/exam';
import {
  clearWorkspace,
  HISTORY_LIMIT,
  loadHistory,
  loadWorkspace,
  sanitizeHistory,
  saveHistory,
  saveWorkspace,
  WorkspaceTab,
} from './utils/workspaceStorage';

import { fillMissingTrueFalseExplanations, generateExamQuestions, mergeTfExplanationPatches, resolveApiKey, translateErrorToVietnamese } from './services/aiGenerator';
import { autoFixFigures, autoFixLevels, FigureFixReport, safeSourceInventory } from './services/examAutoFix';
import { cachedSourceInventory, sourceDocsKey } from './services/sourceFigures';
import { shareExistingImages } from './utils/figureAuto';
import { reviewQuestionLevels } from './services/levelReviewer';
import { solveExamQuestions } from './services/answerVerifier';
import { confirmAnswer, MIN_CONFIRM_REASON_CHARS, questionsNeedingSolve } from './utils/answerVerification';
import { expectedTrueFalseItems } from './utils/answerIntegrity';
import { examReleaseError, ReleaseContext } from './utils/releaseGate';
import { sourceGateError } from './utils/sourceMatcher';
import { questionContentHash, questionsNeedingReview } from './utils/examPrinciples';
import { ReleaseGateContext } from './components/ReleaseGate';
import { generateCauAllocation, PRESETS } from './utils/cv7991Engine';
import { buildManualAssessmentPlan } from './utils/manualAssessmentPlan';
import { runCv7991Audit } from './utils/cv7991Audit';
import { initializeAndClearModelCache } from './utils/geminiModels';
import { downloadStandaloneSingleFileHtml } from './utils/singleFileBundle';
import { releaseCachedFile } from './utils/memoryManager';
import {
  SAMPLE_CHUDE_LIST,
  SAMPLE_CAU_LIST,
  SAMPLE_QUESTIONS_CV7991,
} from './data/sampleExamCv7991';
import { generateShuffledCodes } from './utils/examShuffler';

const STORAGE_KEY_API_KEY = 'exam_ai_gemini_key_v2';

/** Cấu hình trộn tự động khi tạo đề / nạp đề mẫu. */
const AUTO_SHUFFLE_OPTIONS: Partial<ShuffleOptions> = { variantCount: 4, namingPreset: '101' };

/**
 * Sau khi giáo viên sửa tay một câu ở đề gốc: trộn lại các mã đề từ đề gốc mới với đúng cấu hình
 * trộn đã dùng. Bộ trộn tất định theo vị trí (seed theo thứ tự mã), nên thứ tự câu và hoán vị phương án
 * của các câu khác giữ nguyên; đáp án ở mọi mã được tính lại từ đề gốc nên luôn trỏ đúng phương án.
 */
function reshuffleCodes(tab: GradeTabState, questions: QuestionItem[], grade: string) {
  const codes = tab.shuffledCodes ?? [];
  if (!codes.length) return codes;
  const options: Partial<ShuffleOptions> = tab.shuffleOptions ?? {
    variantCount: codes.length,
    namingPreset: 'custom',
    customCodeList: codes.map((code) => code.code),
  };
  return generateShuffledCodes(questions, options, grade);
}

function getSystemAcademicYear(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  return month >= 9 ? `${year} - ${year + 1}` : `${year - 1} - ${year}`;
}

// Mặc định theo mẫu đề của giáo viên: 16 câu TN (4đ) + 3 câu Đ/S (3đ) + 3 câu Tự luận × 1đ (3đ), không có Trả lời ngắn
const DEFAULT_LUAT: LuatConfig = { ...PRESETS['4-3-3'].luat };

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
    part1: 16,
    part2: 3,
    part3: 0,
    part4: 3,
  },
};

const createDefaultTabState = (grade: string): GradeTabState => {
  const isDefaultDemo = grade === '12';
  const initialQuestions = isDefaultDemo ? SAMPLE_QUESTIONS_CV7991 : [];
  const initialCodes = isDefaultDemo
    ? generateShuffledCodes(SAMPLE_QUESTIONS_CV7991, AUTO_SHUFFLE_OPTIONS, '12')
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
    cauList: isDefaultDemo ? SAMPLE_CAU_LIST : [],
    uploadedDocs: [],
    examRevision: 0,
    examOrigin: isDefaultDemo ? { grade, subject: 'Toán học' } : undefined,
    generatedQuestions: initialQuestions,
    shuffledCodes: initialCodes,
    shuffleOptions: AUTO_SHUFFLE_OPTIONS,
    activeExamCode: '101',
  };
};

/** Khóa "đầu vào đề" của danh sách tài liệu. */
function docsInputKey(docs: UploadedDocItem[] = []) {
  return docs.map((d) => ({ id: d.id, name: d.name, size: d.size, content: d.content, scan: !!d.scan }));
}

function updateExamInputs(previous: GradeTabState, next: GradeTabState): GradeTabState {
  const keys = (tab: GradeTabState) => [
    tab.grade, tab.subject, tab.textbook, tab.durationMinutes, tab.topicTitle, tab.chapter,
    tab.knowledgeScope, tab.learningOutcomes, tab.readingPassage, docsInputKey(tab.uploadedDocs),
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
    examOrigin: undefined,
    examNeedsRegeneration: previous.examNeedsRegeneration || hadExam,
    generatedQuestions: [],
    shuffledCodes: [],
    activeExamCode: '101',
  };
}

export default function App() {
  // Global Model Cache Cleaning
  useEffect(() => {
    initializeAndClearModelCache();
  }, []);

  // Trạng thái làm việc đã lưu (nạp một lần khi mở app; hỏng/khác phiên bản → dùng mặc định)
  const [boot] = useState(loadWorkspace);
  const restored = boot.data;

  // Multi-Grade Parallel Tabs State (Isolated State per Tab)
  const [gradeLevel, setGradeLevel] = useState<GradeLevel>(restored?.gradeLevel ?? 'THPT');
  const [activeGrade, setActiveGrade] = useState<string>(restored?.activeGrade ?? '12');
  const [activeTabs, setActiveTabs] = useState<string[]>(restored?.activeTabs ?? ['12']);

  // Grade Tab States Map
  const [tabStates, setTabStates] = useState<Record<string, GradeTabState>>(() => {
    if (!restored?.tabStates) return { '12': createDefaultTabState('12') };
    // Lượt phản biện đang chạy khi tải lại trang → coi là lỗi (không bao giờ coi là đạt)
    return Object.fromEntries(Object.entries(restored.tabStates).map(([g, t]) => [g, {
      ...t,
      ...(t.principleReview?.status === 'running'
        ? { principleReview: { status: 'failed' as const, error: 'lượt phản biện bị gián đoạn khi tải lại trang' } } : {}),
      // Lượt "AI giải lại đề" đang chạy khi tải lại trang → coi là lỗi (vẫn khóa xuất)
      ...(t.answerVerify?.status === 'running'
        ? { answerVerify: { status: 'failed' as const, error: 'lượt AI giải lại đề bị gián đoạn khi tải lại trang' } } : {}),
    }]));
  });
  // Khi khôi phục, giữ nguyên bảng vị trí câu đã lưu (không phân bổ lại ở lần chạy đầu)
  const skipInitialAllocation = useRef(!!restored);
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

  // Construct active ExamConfig
  const config: ExamConfig = useMemo(() => {
    return {
      ...DEFAULT_CONFIG,
      gradeLevel,
      grade: activeGrade,
      subject: currentTabState.subject,
      textbook: currentTabState.textbook,
      examTitle: currentTabState.examTitle,
      durationMinutes: currentTabState.durationMinutes,
      // Thông tin trình bày đề của tab (trước đây bị bỏ qua → ô Tên trường không có tác dụng)
      schoolName: currentTabState.schoolName ?? DEFAULT_CONFIG.schoolName,
      departmentName: currentTabState.departmentName ?? DEFAULT_CONFIG.departmentName,
      academicYear: currentTabState.academicYear || DEFAULT_CONFIG.academicYear,
      showOfficialBadge: currentTabState.showOfficialBadge ?? DEFAULT_CONFIG.showOfficialBadge,
      pageSize: currentTabState.pageSize,
      manualPageCount: currentTabState.manualPageCount,
      appUiScale: currentTabState.appUiScale || 'standard',
      topicTitle: currentTabState.topicTitle,
      chapter: currentTabState.chapter,
      knowledgeScope: currentTabState.knowledgeScope,
      learningOutcomes: currentTabState.learningOutcomes,
      readingPassage: currentTabState.readingPassage,
      luat: currentTabState.luat || DEFAULT_LUAT,
      nangLuc: currentTabState.nangLucList || [],
      uploadedDocs: currentTabState.uploadedDocs || [],
      sectionCounts: {
        part1: currentTabState.luat?.nlcCount ?? 12,
        part2: currentTabState.luat?.dsCount ?? 4,
        part3: currentTabState.luat?.tlnCount ?? 0,
        part4: currentTabState.luat?.tlCount ?? 3,
      },
    };
  }, [gradeLevel, activeGrade, currentTabState]);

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

  /**
   * Tài liệu vừa nạp/phân tích thuộc khối khác tab đang mở: CHUYỂN nguyên nội dung vừa nhận diện (tài liệu,
   * môn, bài, YCCĐ, ma trận) sang tab của khối đó, thay vì mở tab trống (trước đây giáo viên thấy tab mới
   * trống trơn, môn "Toán học", còn kết quả nhận diện nằm lại ở tab cũ). Tab đích đã có tài liệu riêng thì giữ nguyên.
   */
  const handleMoveToGrade = (grade: string) => {
    if (!grade || grade === activeGrade) return;
    const from = activeGrade;
    let moved = false;
    setTabStates((prev) => {
      const src = prev[from];
      const target = prev[grade];
      if (!src || (target && ((target.uploadedDocs?.length ?? 0) > 0 || (target.generatedQuestions?.length ?? 0) > 0))) {
        return target ? prev : { ...prev, [grade]: createDefaultTabState(grade) };
      }
      moved = true;
      const fresh = createDefaultTabState(from);
      return {
        ...prev,
        [grade]: {
          ...src,
          grade,
          generatedQuestions: [],
          shuffledCodes: [],
          examOrigin: undefined,
          examRevision: (src.examRevision ?? 0) + 1,
        },
        [from]: { ...fresh, generatedQuestions: [], shuffledCodes: [], chuDeList: [], cauList: [], examOrigin: undefined },
      };
    });
    if (!activeTabs.includes(grade)) setActiveTabs([...activeTabs, grade]);
    setActiveGrade(grade);
    setTimeout(() => {
      if (moved) toast.success(`Tài liệu thuộc Khối ${grade}: đã chuyển nội dung nhận diện sang tab Khối ${grade}.`);
    }, 0);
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

  // Update current tab state
  const updateCurrentTabState = (updater: (prev: GradeTabState) => GradeTabState) => {
    setTabStates((prev) => {
      const tab = prev[activeGrade] || createDefaultTabState(activeGrade);
      return { ...prev, [activeGrade]: updateExamInputs(tab, updater(tab)) };
    });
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

  // Xử lý nạp tài liệu: Tự động chuyển file đúng khối khi AI nhận diện khác khối hiện tại
  const handleProcessUploadedDocs = (
    docs: any[],
    inferredGrade?: string,
    inferredMeta?: any
  ) => {
    const finalGrade = inferredGrade || activeGrade;
    const isDifferentGrade = finalGrade !== activeGrade;

    setTabStates((prev) => {
      const next = { ...prev };
      // Nếu tự động chuyển sang khối lớp khác thì gỡ tài liệu khỏi khối lớp cũ để tránh lưu nhầm chỗ
      if (isDifferentGrade && next[activeGrade]) {
        const docIds = new Set(docs.map((d) => d.id));
        const sourceTab = next[activeGrade];
        next[activeGrade] = updateExamInputs(sourceTab, {
          ...sourceTab,
          uploadedDocs: sourceTab.uploadedDocs.filter((d) => !docIds.has(d.id)),
        });
      }

      const targetTab = next[finalGrade] || createDefaultTabState(finalGrade);
      // Danh sách gửi lên là bản chụp lúc bắt đầu đọc tệp; tài liệu cũ (cùng id — mỗi lần tải là id mới)
      // có thể đã được cập nhật trong lúc chờ → lấy bản mới nhất đang lưu, không ghi đè bằng bản cũ.
      const latestById = new Map<string, any>();
      [...(prev[activeGrade]?.uploadedDocs || []), ...(targetTab.uploadedDocs || [])].forEach((d: any) => latestById.set(d.id, d));
      docs = docs.map((d) => latestById.get(d.id) || d);
      const fileTitles = docs.map((d) => d.name.replace(/\.[^/.]+$/, '')).join('\n');
      const fullText = docs.map((d) => d.content).join('\n\n');

      next[finalGrade] = updateExamInputs(targetTab, {
        ...targetTab,
        grade: finalGrade,
        uploadedDocs: docs,
        chuDeList: [],
        cauList: [],
        manualPlan: false,

        unsolvableReason: undefined,
        subject: inferredMeta?.subject || targetTab.subject,
        textbook: inferredMeta?.textbook || targetTab.textbook,
        topicTitle: targetTab.topicTitle ? `${targetTab.topicTitle}\n${fileTitles}`.trim() : fileTitles,
        readingPassage: fullText || targetTab.readingPassage || '',
      });

      return next;
    });

    if (inferredMeta?.gradeLevel && inferredMeta.gradeLevel !== gradeLevel) {
      setGradeLevel(inferredMeta.gradeLevel);
    }

    if (!activeTabs.includes(finalGrade)) {
      setActiveTabs((prevTabs) => [...prevTabs, finalGrade]);
    }

    if (isDifferentGrade) {
      setActiveGrade(finalGrade);
      toast.success(
        `🎯 AI nhận diện tài liệu thuộc Khối Lớp ${finalGrade} (Môn: "${inferredMeta?.subject || 'Công nghệ'}"): Đã tự động chuyển tài liệu sang đúng Tab Khối Lớp ${finalGrade}!`
      );
    } else {
      toast.success(`Đã nạp ${docs.length} tài liệu vào Tab Khối Lớp ${finalGrade}!`);
    }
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
    }));

    toast.success(`Đã sao chép ${sourceDocs.length} tài liệu từ Khối ${fromGrade} sang Khối ${activeGrade}!`);
  };

  // Auto-generate or update "cau" allocation when chuDeList or luat changes
  useEffect(() => {
    if (skipInitialAllocation.current) {
      skipInitialAllocation.current = false;
      return;
    }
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

  // Generation progress state
  const [isGenerating, setIsGenerating] = useState(false);
  /** Việc tự sửa đề đang chạy ('figure' | 'level') — để khóa nút và hiện trạng thái trong bảng kiểm định. */
  const [autoFixBusy, setAutoFixBusy] = useState<'figure' | 'level' | undefined>();
  const [progressStep, setProgressStep] = useState(0);
  const [progressMsg, setProgressMsg] = useState('');

  // Modals state
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showStandardExporterModal, setShowStandardExporterModal] = useState(false);
  const [printDocType, setPrintDocType] = useState<'exam' | 'answers' | 'matrix' | 'spec' | 'study_guide' | 'full'>('exam');
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>(restored?.workspaceTab ?? 'matrix');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [history, setHistory] = useState<ExamHistoryItem[]>(loadHistory);

  const toast = useToast();

  // Báo nhẹ nếu dữ liệu đã lưu không dùng được
  useEffect(() => {
    if (boot.error) toast.info(boot.error);
  }, []);

  // Tự lưu trạng thái làm việc (debounce); vượt dung lượng → báo một lần, không làm hỏng app
  const storageWarned = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const result = saveWorkspace({ gradeLevel, activeGrade, activeTabs, workspaceTab, tabStates });
      if (result !== 'ok' && !storageWarned.current) {
        storageWarned.current = true;
        toast.info(result === 'trimmed'
          ? 'Bộ nhớ trình duyệt gần đầy: đã lưu công việc nhưng không kèm tệp tài liệu đã nạp (nội dung ngữ liệu vẫn giữ).'
          : 'Không lưu được công việc vào trình duyệt (hết dung lượng hoặc bị chặn). Dữ liệu sẽ mất khi tải lại trang.');
      }
      if (result === 'ok') storageWarned.current = false;
    }, 600);
    return () => window.clearTimeout(timer);
  }, [gradeLevel, activeGrade, activeTabs, workspaceTab, tabStates]);

  // Làm mới: xóa dữ liệu đã lưu và đưa app về trạng thái mặc định (giữ khóa API và lịch sử)
  const handleResetSavedData = () => {
    clearWorkspace();
    releaseCachedFile();
    setGradeLevel('THPT');
    setActiveTabs(['12']);
    setActiveGrade('12');
    setTabStates({ '12': createDefaultTabState('12') });
    setWorkspaceTab('matrix');
    toast.success('Đã xóa dữ liệu làm việc đã lưu và bắt đầu lại với đề mẫu mặc định.');
  };

  // ===== Lịch sử đề (localStorage, tối đa HISTORY_LIMIT bản) =====
  const persistHistory = (items: ExamHistoryItem[]) => {
    const { saved, dropped } = saveHistory(items);
    setHistory(saved);
    if (dropped > 0 && items.length <= HISTORY_LIMIT) {
      toast.info('Bộ nhớ trình duyệt đầy: đã bỏ bớt các đề cũ nhất trong lịch sử.');
    }
    return saved;
  };

  const addToHistory = (tab: GradeTabState, level: GradeLevel) => {
    if (!tab.generatedQuestions.length) return false;
    const now = Date.now();
    const item: ExamHistoryItem = {
      id: `h_${now}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: now,
      dateStr: new Date(now).toLocaleString('vi-VN'),
      examTitle: tab.examTitle,
      subject: tab.subject,
      grade: tab.grade,
      gradeLevel: level,
      totalQuestions: tab.generatedQuestions.length,
      totalScore: Math.round(tab.generatedQuestions.reduce((sum, q) => sum + (q.score || 0) * 100, 0)) / 100,
      config: { ...DEFAULT_CONFIG, grade: tab.grade, subject: tab.subject, examTitle: tab.examTitle, topicTitle: tab.topicTitle, uploadedDocs: [] },
      questions: tab.generatedQuestions,
      // Không lưu tệp tài liệu nạp vào lịch sử để tiết kiệm dung lượng
      tabState: { ...tab, uploadedDocs: [] },
    };
    const saved = persistHistory([item, ...history]);
    return saved.some((h) => h.id === item.id);
  };

  const stripReview = (q: QuestionItem): QuestionItem => ({
    ...q, levelReview: undefined, levelConfirmed: undefined, answerCheck: undefined, answerConfirmed: undefined,
  });

  const handleRestoreHistory = (item: ExamHistoryItem) => {
    const saved = item.tabState;
    if (!saved) {
      toast.error('Bản lưu này không còn đủ dữ liệu để mở lại.');
      return;
    }
    const grade = saved.grade;
    setTabStates((prev) => {
      const current = prev[grade];
      // Số hiệu phiên bản mới để không lẫn với lượt tạo đề đang chạy; giữ trạng thái đã duyệt ma trận/đặc tả
      const revision = Math.max(current?.examRevision ?? 0, saved.examRevision) + 1;
      return {
        ...prev,
        [grade]: {
          ...saved,
          // Bản lưu/tệp sao lưu có thể đã bị sửa tay: không tin kết quả phản biện/xác nhận mức cũ → phải chạy lại kiểm mức
          generatedQuestions: saved.generatedQuestions.map(stripReview),
          shuffledCodes: saved.shuffledCodes?.map((c) => ({ ...c, questions: c.questions.map(stripReview) })),
          principleReview: undefined,
          answerVerify: undefined,
          uploadedDocs: current?.uploadedDocs ?? [],
          examRevision: revision,
          approvedMatrixRevision: saved.approvedMatrixRevision === saved.examRevision ? revision : undefined,
          approvedSpecRevision: saved.approvedSpecRevision === saved.examRevision ? revision : undefined,
        },
      };
    });
    const levelChanged = (item.gradeLevel === 'THPT' || item.gradeLevel === 'THCS') && item.gradeLevel !== gradeLevel;
    if (levelChanged) setGradeLevel(item.gradeLevel as GradeLevel);
    // Đổi cấp học thì chỉ giữ tab của đề vừa mở, không lẫn tab của cấp học cũ
    setActiveTabs((tabs) => (levelChanged ? [grade] : tabs.includes(grade) ? tabs : [...tabs, grade]));
    setActiveGrade(grade);
    setWorkspaceTab('exam');
    toast.success(`Đã mở lại đề "${item.examTitle}" (${item.dateStr}). Đề được kiểm lại 6 nguyên tắc: cần tài liệu SGK đã tải và chạy lại kiểm mức trước khi xuất.`);
  };

  // Clear all files & old exams (1 Click Reset)
  const handleClearAllContent = () => {
    releaseCachedFile();
    setTabStates((prev) => ({
      ...prev,
      [activeGrade]: {
        ...prev[activeGrade],
        chuDeList: [],
        cauList: [],
        uploadedDocs: [],
        generatedQuestions: [],
        shuffledCodes: [],
        activeExamCode: '101',
        unsolvableReason: undefined,
        examRevision: prev[activeGrade].examRevision + 1,
        examOrigin: undefined,
        manualPlan: false,

        examNeedsRegeneration: false,
      },
    }));
    toast.success('✨ Đã xóa sạch toàn bộ tài liệu, ma trận và kết quả kiểm tra cũ!');
  };

  // Load Sample Exam (Grade 12 CV 7991 with 4 pre-shuffled codes)
  const handleLoadSampleExam = () => {
    if (activeGrade !== '12' || currentTabState.subject !== 'Toán học') return;
    setTabStates((prev) => ({
      ...prev,
      '12': {
        ...createDefaultTabState('12'),
        examRevision: prev['12'].examRevision + 1,
        schoolName: prev['12'].schoolName,
        departmentName: prev['12'].departmentName,
        academicYear: prev['12'].academicYear,
        showOfficialBadge: prev['12'].showOfficialBadge,
      },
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
      }));
      toast.success(plan.positions
        ? 'Đã dựng ma trận theo vị trí câu/ý đã nhập.'
        : 'Đã dựng ma trận dự thảo với trọng số bằng nhau. Kiểm tra phân bổ trước khi duyệt.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Chưa dựng được ma trận.');
    }
  };

  const approveMatrix = () => {
    if (!canApprovePlan) return;
    updateCurrentTabState((tab) => ({ ...tab, approvedMatrixRevision: tab.examRevision }));
  };

  const approveSpec = () => {
    if (!matrixApproved || !canApprovePlan) return;
    updateCurrentTabState((tab) => ({ ...tab, approvedSpecRevision: tab.examRevision }));
  };

  // Generate Questions with Gemini AI
  const handleGenerateQuestions = async () => {
    if (isGenerating) return;
    if (!matrixApproved || !specApproved || !canApprovePlan) {
      toast.error('Duyệt ma trận A và đặc tả B theo cấu hình hiện tại trước khi tạo đề.');
      return;
    }

    // Luật cứng nguyên tắc 1: bắt buộc có tài liệu SGK có chữ đọc được (không gọi AI nếu thiếu)
    const docGate = sourceGateError(config.uploadedDocs);
    if (docGate) {
      toast.error(docGate);
      return;
    }

    const revision = currentTabState.examRevision;
    setIsGenerating(true);
    setProgressStep(1);
    setProgressMsg('Đang khởi tạo tiến trình sinh đề thi AI...');

    try {
      const key = resolveApiKey(apiKey);
      // Danh mục hình CÓ THẬT trong SGK đã tải (định vị để tự cắt ảnh) — đưa vào prompt cho AI chọn hình
      setProgressMsg('Đang lập danh mục hình trong SGK đã tải (để AI chọn hình có thật và app tự cắt ảnh)...');
      const inventory = key ? await safeSourceInventory(config, key, (m) => toast.warning(`Chưa lập được danh mục hình SGK: ${translateErrorToVietnamese(m)}`)) : { figures: [], tables: [] };
      const raw = await generateExamQuestions(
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
        { figures: inventory.figures, tables: inventory.tables }
      );
      // Tự bổ sung câu hình theo luật "cứ 3 câu có 1 câu hình" và tự cắt hình từ SGK (lỗi → giữ đề như AI sinh)
      let generated = raw;
      if (key && (inventory.figures.length || inventory.tables.length)) {
        try {
          const fix = await autoFixFigures(raw, config, key, { inventory, onProgress: setProgressMsg });
          generated = fix.questions;
          announceFigureFix(fix);
        } catch (e) {
          toast.warning(`Chưa tự cắt được hình từ SGK: ${translateErrorToVietnamese(e instanceof Error ? e.message : String(e))}`);
        }
      }

      const autoCodes = generateShuffledCodes(generated, AUTO_SHUFFLE_OPTIONS, activeGrade);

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
            sgkTableCount: tableCountOf(config.uploadedDocs) ?? tab.sgkTableCount,
            generatedQuestions: generated,
            principleReview: { status: 'running' },
            answerVerify: { status: 'running' },
            shuffledCodes: autoCodes,
            shuffleOptions: AUTO_SHUFFLE_OPTIONS,
            activeExamCode: '101',
          },
        };
      });
      void runPostGeneration(activeGrade, generated);

      const baseTab = latestTabs.current[activeGrade];
      if (baseTab) {
        addToHistory({
          ...baseTab,
          examOrigin: { grade: config.grade, subject: config.subject },
          examNeedsRegeneration: false,
          generatedQuestions: generated,
          shuffledCodes: autoCodes,
          shuffleOptions: AUTO_SHUFFLE_OPTIONS,
          activeExamCode: '101',
        }, gradeLevel);
      }
      if (latestGrade.current === activeGrade) setWorkspaceTab('exam');
      toast.success(`🎉 Đã sinh thành công ${generated.length} câu hỏi và tự động tạo 4 mã đề (101, 102, 103, 104) chuẩn CV 7991!`);
    } catch (err: any) {
      console.error('Generate error:', err);
      toast.error(`Lỗi sinh đề: ${err.message}`);
    } finally {
      setIsGenerating(false);
      setProgressStep(0);
      setProgressMsg('');
    }
  };

  const afterCommit = () => new Promise((r) => setTimeout(r, 150));

  /** Báo kết quả tự bổ sung/cắt hình cho giáo viên (câu nào đã sửa, hình nào không tìm thấy). */
  const announceFigureFix = (fix: FigureFixReport) => {
    const parts: string[] = [];
    if (fix.rewritten.length) parts.push(`viết lại ${fix.rewritten.length} câu thành câu dùng hình (${fix.rewritten.map((r) => `${r.cluster}: ${r.figure}`).join('; ')})`);
    if (fix.cropped.length) parts.push(`cắt ${fix.cropped.length} hình từ SGK (${fix.cropped.map((c) => `${c.label} trang ${c.page}`).join(', ')}) — thầy cô xem lại ảnh`);
    if (parts.length) toast.success(`Đã tự ${parts.join('; ')}. Câu hình: ${fix.figureQuestionsBefore} → ${fix.figureQuestionsAfter}.`);
    console.info('[Tự hoàn thiện đề]', fix.log.join('\n'));
    if (fix.notFound.length) toast.warning(`Chưa cắt được: ${[...new Map(fix.notFound.map((x) => [x.label, x.reason])).entries()].map(([l, r]) => `${l} — ${r}`).join('; ')}. Mở "Sửa" để tải ảnh hoặc đổi hình.`);
    if (fix.table?.status === 'added') toast.success(`Đã thêm câu phân tích bảng số liệu có thật trong SGK (${fix.table.label}).`);
    if (fix.table?.status === 'none_in_sgk') toast.warning(`${fix.table.reason} Môn này cần ≥ 1 câu bảng/đồ thị: thầy cô bổ sung tài liệu có bảng số liệu hoặc tự thêm bảng có nguồn.`);
    if (fix.table?.status === 'failed') toast.warning(`Chưa thêm được câu bảng số liệu SGK: ${fix.table.reason}`);
    if (fix.rewriteFailed.length) toast.warning(`Chưa viết lại được ${fix.rewriteFailed.length} câu thành câu hình: ${fix.rewriteFailed.map((f) => `${f.cluster} (${f.reason})`).join('; ')}`);
    if (fix.cropFailed.length) toast.warning(`Chưa cắt được: ${fix.cropFailed.map((f) => `${f.label} (${f.reason})`).join('; ')}`);
  };

  /** Thay các câu đã viết lại/gắn ảnh vào đề (chỉ khi câu trong đề vẫn là bản đã gửi đi), trộn lại mã đề. */
  const applyReplacements = (grade: string, sent: QuestionItem[], updated: QuestionItem[]): number => {
    const sentHash = new Map(sent.map((q) => [q.id, questionContentHash(q)]));
    const changed = updated.filter((q) => sentHash.has(q.id) && questionContentHash(q) !== sentHash.get(q.id));
    if (!changed.length) return 0;
    const byId = new Map(changed.map((q) => [q.id, q]));
    setTabStates((prev) => {
      const t = prev[grade];
      if (!t) return prev;
      const generatedQuestions = t.generatedQuestions.map((q) => {
        const n = byId.get(q.id);
        return n && questionContentHash(q) === sentHash.get(q.id) ? n : q;
      });
      return { ...prev, [grade]: { ...t, generatedQuestions, shuffledCodes: reshuffleCodes(t, generatedQuestions, grade) } };
    });
    return changed.length;
  };

  /** Nút "Tự cắt hình từ SGK" (P3): bổ sung câu hình cho cụm thiếu + cắt hình; rồi chấm lại/giải lại câu đã đổi. */
  /** Số bảng trong SGK — chỉ khi AI đã lập danh mục THÀNH CÔNG cho đúng bộ tệp (lỗi/hết hạn mức → không có). */
  function tableCountOf(docs: UploadedDocItem[] = []): { docsKey: string; count: number } | undefined {
    const docsKey = sourceDocsKey(docs);
    const inv = docsKey ? cachedSourceInventory(docs) : undefined;
    return inv ? { docsKey, count: inv.tables.length } : undefined;
  }

  const handleAutoFigures = async (grade: string = activeGrade) => {
    const tab = latestTabs.current[grade];
    const key = resolveApiKey(apiKey);
    if (!tab?.generatedQuestions.length || !key || autoFixBusy) return;
    setAutoFixBusy('figure');
    try {
      const sent = tab.generatedQuestions;
      const fix = await autoFixFigures(sent, { subject: tab.subject, grade, uploadedDocs: tab.uploadedDocs }, key);
      announceFigureFix(fix);
      const counted = tableCountOf(tab.uploadedDocs);
      if (counted) setTabStates((prev) => (prev[grade] ? { ...prev, [grade]: { ...prev[grade], sgkTableCount: counted } } : prev));
      if (!fix.inventory.figures.length) toast.warning('Không tìm thấy hình có số hiệu nào trong tệp SGK đã tải.');
      if (applyReplacements(grade, sent, fix.questions)) {
        await afterCommit();
        await runLevelReview(grade, undefined, true);
        await afterCommit();
        await runAnswerVerify(grade, undefined, true);
      }
    } catch (e) {
      toast.error(`Tự cắt hình lỗi: ${translateErrorToVietnamese(e instanceof Error ? e.message : String(e))}`);
    } finally {
      setAutoFixBusy(undefined);
    }
  };

  /** "Viết lại câu lệch mức" (P6): chỉ câu phản biện chấm lệch ma trận; rồi chấm lại mức (và giải lại nếu bấm tay). */
  const handleRewriteLevels = async (grade: string = activeGrade, auto = false) => {
    const tab = latestTabs.current[grade];
    const key = resolveApiKey(apiKey);
    if (!tab?.generatedQuestions.length || !key) return;
    setAutoFixBusy('level');
    try {
      const sent = tab.generatedQuestions;
      const fix = await autoFixLevels(sent, tab, { subject: tab.subject, grade, uploadedDocs: tab.uploadedDocs }, key,
        cachedSourceInventory(tab.uploadedDocs)?.figures ?? []);
      if (!fix.targets) {
        if (!auto) toast.info('Không có câu lệch mức nhận thức cần viết lại.');
        return;
      }
      const n = applyReplacements(grade, sent, fix.questions);
      if (n) toast.success(`Đã viết lại ${n}/${fix.targets} câu lệch mức nhận thức; đang chấm lại mức các câu này.`);
      if (fix.failed.length) toast.warning(`Chưa viết lại được ${fix.failed.length} câu: ${fix.failed.map((f) => f.reason).join('; ')}`);
      if (n) {
        await afterCommit();
        await runLevelReview(grade, undefined, true);
        if (!auto) {
          await afterCommit();
          await runAnswerVerify(grade, undefined, true);
        }
      }
    } catch (e) {
      toast.error(`Viết lại câu lệch mức lỗi: ${translateErrorToVietnamese(e instanceof Error ? e.message : String(e))}`);
    } finally {
      setAutoFixBusy(undefined);
    }
  };

  /** Sau khi sinh đề: phản biện mức → tự viết lại câu lệch mức (1 lượt) → AI giải lại toàn đề. */
  const runPostGeneration = async (grade: string, questions: QuestionItem[]) => {
    await runLevelReview(grade, questions);
    await afterCommit();
    await handleRewriteLevels(grade, true);
    await afterCommit();
    await runAnswerVerify(grade);
  };

  /**
   * Lượt phản biện độc lập mức nhận thức (nguyên tắc 6): gọi Gemini riêng, chấm mù (không thấy mức ma trận).
   * Kết quả chỉ gắn vào câu còn nguyên nội dung lúc gửi; lỗi mạng → trạng thái "failed" (vẫn khóa xuất).
   */
  const runLevelReview = async (grade: string, questionsArg?: QuestionItem[], onlyChanged = false) => {
    const tab = latestTabs.current[grade];
    const all = questionsArg ?? tab?.generatedQuestions ?? [];
    // "Chấm lại các câu đã sửa": chỉ gửi câu chưa có kết quả hợp lệ
    const questions = onlyChanged ? questionsNeedingReview(all) : all;
    if (!tab || !questions.length) return;
    const runId = `rv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const setReview = (patch: Partial<GradeTabState>) => setTabStates((prev) => {
      const t = prev[grade];
      return t ? { ...prev, [grade]: { ...t, ...patch } } : prev;
    });
    setReview({ principleReview: { status: 'running', runId } });
    const isCurrent = (t?: GradeTabState) => t?.principleReview?.runId === runId;
    try {
      const reviewed = await reviewQuestionLevels(questions, { subject: tab.subject, grade }, apiKey);
      const byId = new Map(reviewed.map((q) => [q.id, q.levelReview]));
      let stale = false;
      setTabStates((prev) => {
        const t = prev[grade];
        // Lượt cũ / đề cũ trả về muộn → bỏ kết quả
        if (!t || !isCurrent(t)) {
          stale = true;
          return prev;
        }
        const generatedQuestions = t.generatedQuestions.map((q) => {
          const r = byId.get(q.id);
          return r && r.hash === questionContentHash(q) ? { ...q, levelReview: r } : q;
        });
        return {
          ...prev,
          [grade]: {
            ...t,
            generatedQuestions,
            shuffledCodes: reshuffleCodes(t, generatedQuestions, grade),
            principleReview: { status: 'done', at: Date.now(), runId },
          },
        };
      });
      if (!stale) toast.info(`Đã chạy phản biện độc lập mức nhận thức (${questions.length} câu). Xem bảng "Kiểm định 6 nguyên tắc".`);
    } catch (err) {
      const message = translateErrorToVietnamese(err instanceof Error ? err.message : String(err));
      setTabStates((prev) => {
        const t = prev[grade];
        if (!t || !isCurrent(t)) return prev;
        return { ...prev, [grade]: { ...t, principleReview: { status: 'failed', error: message, at: Date.now(), runId } } };
      });
      toast.error(`Phản biện mức nhận thức lỗi: ${message}. Đề vẫn bị khóa xuất; bấm "Chạy lại kiểm mức".`);
    }
  };

  /**
   * Bước "AI giải lại đề": lượt Gemini RIÊNG giải từng câu KHÔNG được xem đáp án/giải thích/barem/đoạn trích; code so với đáp án đề.
   * Kết quả chỉ gắn vào câu còn nguyên nội dung (gồm đáp án) lúc gửi; lỗi mạng → "failed" (vẫn khóa xuất).
   */
  const runAnswerVerify = async (grade: string, questionsArg?: QuestionItem[], onlyChanged = false) => {
    const tab = latestTabs.current[grade];
    const all = questionsArg ?? tab?.generatedQuestions ?? [];
    const questions = onlyChanged ? questionsNeedingSolve(all) : all;
    if (!tab || !all.length) {
      // Không có đề để giải: không để trạng thái kẹt "đang chạy" (vẫn khóa xuất vì chưa giải)
      setTabStates((prev) => {
        const t = prev[grade];
        return t?.answerVerify?.status === 'running'
          ? { ...prev, [grade]: { ...t, answerVerify: { status: 'failed', error: 'không có câu hỏi để AI giải', at: Date.now() } } }
          : prev;
      });
      return;
    }
    const runId = `av_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const setVerify = (state: GradeTabState['answerVerify']) => setTabStates((prev) => {
      const t = prev[grade];
      return t ? { ...prev, [grade]: { ...t, answerVerify: state } } : prev;
    });
    if (!questions.length) {
      // Mọi câu đã có lời giải AI hợp lệ cho đúng nội dung hiện tại (vd lượt trước lỗi ở lô khác đã giải xong)
      setVerify({ status: 'done', at: Date.now(), runId });
      toast.info('Mọi câu đã có kết quả AI giải lại cho đúng nội dung hiện tại.');
      return;
    }
    setVerify({ status: 'running', runId });
    const isCurrent = (t?: GradeTabState) => t?.answerVerify?.runId === runId;
    try {
      const { solved, errors } = await solveExamQuestions(questions, { subject: tab.subject, grade }, apiKey);
      const byId = new Map(solved.map((q) => [q.id, q.answerCheck]));
      let stale = false;
      setTabStates((prev) => {
        const t = prev[grade];
        if (!t || !isCurrent(t)) {
          stale = true;
          return prev;
        }
        const generatedQuestions = t.generatedQuestions.map((q) => {
          const r = byId.get(q.id);
          return r && r.hash === questionContentHash(q) ? { ...q, answerCheck: r } : q;
        });
        return {
          ...prev,
          [grade]: {
            ...t,
            generatedQuestions,
            shuffledCodes: reshuffleCodes(t, generatedQuestions, grade),
            answerVerify: errors.length
              ? { status: 'failed', error: translateErrorToVietnamese(errors[0]), at: Date.now(), runId }
              : { status: 'done', at: Date.now(), runId },
          },
        };
      });
      if (stale) return;
      if (errors.length) toast.error(`AI giải lại đề lỗi ở ${errors.length} lượt gọi: ${translateErrorToVietnamese(errors[0])}. Đề vẫn bị khóa xuất; bấm "Giải lại các câu đã sửa".`);
      else toast.info(`AI đã giải lại ${questions.length} câu. Xem mục "AI giải lại đề" trong bảng kiểm định.`);
    } catch (err) {
      const message = translateErrorToVietnamese(err instanceof Error ? err.message : String(err));
      setTabStates((prev) => {
        const t = prev[grade];
        if (!t || !isCurrent(t)) return prev;
        return { ...prev, [grade]: { ...t, answerVerify: { status: 'failed', error: message, at: Date.now(), runId } } };
      });
      toast.error(`AI giải lại đề lỗi: ${message}. Đề vẫn bị khóa xuất; bấm "Giải lại đề".`);
    }
  };

  const trueFalseItems = expectedTrueFalseItems(currentTabState.cauList, currentTabState.luat?.dsSubItems);
  const stateBlockedReason = currentTabState.generatedQuestions.length === 0
    ? (currentTabState.examNeedsRegeneration
      ? 'Cấu hình đã thay đổi. Hãy tạo lại đề trước khi xuất.'
      : 'Chưa có câu hỏi. Hãy tạo đề trước khi xuất.')
    : currentTabState.examOrigin?.grade !== config.grade || currentTabState.examOrigin?.subject !== config.subject
      ? 'Đề đang mở không thuộc khối/môn của cấu hình hiện tại. Hãy tạo lại đề trước khi xuất.'
      : undefined;
  /** SGK đang dùng (đúng bộ tệp) đã được AI lập danh mục và không có bảng số liệu nào → miễn điều kiện bảng của P3. */
  const sourceHasNoDataTable = (() => {
    const docsKey = sourceDocsKey(config.uploadedDocs);
    if (!docsKey) return false;
    const counted = tableCountOf(config.uploadedDocs) ?? currentTabState.sgkTableCount;
    return !!counted && counted.docsKey === docsKey && counted.count === 0;
  })();
  /** Dữ liệu cổng phát hành DUY NHẤT (mọi nút xuất/in tính lại lỗi từ đây tại lúc bấm). */
  const releaseCtx: ReleaseContext = {
    baseQuestions: currentTabState.generatedQuestions,
    codes: currentTabState.shuffledCodes ?? [],
    cauList: currentTabState.cauList,
    subject: config.subject,
    docs: config.uploadedDocs,
    review: currentTabState.principleReview,
    sourceHasNoDataTable,
    answerVerify: currentTabState.answerVerify,
    trueFalseItems,
    blockedReason: stateBlockedReason,
  };
  const releaseError = examReleaseError(releaseCtx);
  const releaseBlocked = !!releaseError;
  const releaseMessage = releaseError ?? '';
  const handleConfirmLevel = (questionId: string) => {
    const q = currentTabState.generatedQuestions.find((x) => x.id === questionId);
    if (!q) return;
    handleUpdateQuestion({ ...q, levelConfirmed: { hash: questionContentHash(q), at: Date.now() } });
    toast.success('Đã ghi nhận xác nhận mức nhận thức cho câu này (mất hiệu lực nếu câu bị sửa).');
  };
  /** "Tôi đã kiểm, đáp án đề đúng" — bắt buộc lí do; gắn dấu nội dung câu (sửa câu/đáp án là mất). */
  const handleConfirmAnswer = (questionId: string, reason: string): boolean => {
    const q = currentTabState.generatedQuestions.find((x) => x.id === questionId);
    if (!q) return false;
    const updated = confirmAnswer(q, reason);
    if (!updated) {
      toast.error(`Cần ghi lí do (ít nhất ${MIN_CONFIRM_REASON_CHARS} kí tự) và câu phải có kết quả AI giải cho đúng nội dung hiện tại.`);
      return false;
    }
    handleUpdateQuestion(updated);
    toast.success('Đã ghi nhận xác nhận đáp án đề đúng (kèm lí do) cho câu này — mất hiệu lực nếu câu/đáp án bị sửa.');
    return true;
  };
  // Giáo viên sửa tay một câu: cập nhật đề gốc rồi trộn lại mọi mã đề; không đụng ma trận/đặc tả
  const handleUpdateQuestion = (updated: QuestionItem) => {
    const grade = activeGrade;
    setTabStates((prev) => {
      const tab = prev[grade];
      if (!tab || !tab.generatedQuestions.some((q) => q.id === updated.id)) return prev;
      // Câu sửa tay dùng hình đã có ảnh ở câu khác → dùng chung ảnh ngay (không cần tải lại)
      const generatedQuestions = shareExistingImages(tab.generatedQuestions.map((q) => (q.id === updated.id ? updated : q))).questions;
      return {
        ...prev,
        [grade]: { ...tab, generatedQuestions, shuffledCodes: reshuffleCodes(tab, generatedQuestions, grade) },
      };
    });
  };

  /** AI viết bù giải thích các ý Đúng/Sai còn thiếu (chỉ điền explanation; lệch đáp án thì bỏ). */
  const handleFillTfExplanations = async () => {
    const grade = activeGrade;
    try {
      const result = await fillMissingTrueFalseExplanations(currentTabState.generatedQuestions, config.subject, apiKey);
      // Số ý gộp được tính trên đề mới nhất (latestTabs) để báo; việc gộp thật làm trong hàm cập nhật state
      const applied = result.patches.length
        ? mergeTfExplanationPatches(latestTabs.current[grade]?.generatedQuestions ?? [], result.patches).applied
        : 0;
      if (applied) {
        // Gộp vào đề MỚI NHẤT trong state (theo id câu + id ý), không ghi đè cả câu bằng bản chụp lúc bấm
        setTabStates((prev) => {
          const tab = prev[grade];
          if (!tab) return prev;
          const merged = mergeTfExplanationPatches(tab.generatedQuestions, result.patches);
          if (!merged.applied) return prev;
          return {
            ...prev,
            [grade]: { ...tab, generatedQuestions: merged.questions, shuffledCodes: reshuffleCodes(tab, merged.questions, grade) },
          };
        });
      }
      const skipped = result.rejected + (result.filled - applied);
      const note = skipped ? `; bỏ ${skipped} ý (AI viết lệch đáp án/chưa đạt, hoặc ý đã đổi trong lúc chờ) — hãy tự viết ở nút Sửa` : '';
      if (applied) toast.success(`AI đã viết bù giải thích cho ${applied} ý${note}.`);
      else toast.error(`AI chưa viết được giải thích hợp lệ${note}.`);
    } catch (err) {
      toast.error(translateErrorToVietnamese(err instanceof Error ? err.message : String(err)));
    }
  };

  const openStandardExporter = () => {
    if (releaseBlocked) {
      toast.error(releaseMessage);
      return;
    }
    setShowStandardExporterModal(true);
  };

  return (
    <ErrorBoundary>
      <ReleaseGateContext.Provider value={releaseCtx}>
      <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
        <Header
          config={config}
          hasApiKey={!!apiKey}
          onOpenApiKey={() => setShowApiKeyModal(true)}
          onOpenHistory={() => setShowHistoryModal(true)}
          onResetDefaults={() => setShowResetConfirm(true)}
          onDownloadStandalone={() => downloadStandaloneSingleFileHtml()}
          onOpenStandardExporter={openStandardExporter}
          onClearOldContent={handleClearAllContent}
          historyCount={history.length}
          onConfigChange={(newCfg) => {
            updateCurrentTabState((prev) => ({
              ...prev,
              subject: newCfg.subject !== undefined ? newCfg.subject : prev.subject,
              appUiScale: newCfg.appUiScale !== undefined ? newCfg.appUiScale : prev.appUiScale,
            }));
          }}
        />

        <main className="flex-1 max-w-[1720px] w-full mx-auto p-3 sm:p-5 lg:p-6 space-y-6">
          {/* Top Section: App Configuration & Workflow arranged Horizontally */}
          <section id="config-section" className="w-full">
            <ConfigPanel
              config={config}
              onChangeConfig={(newCfg, resetMatrix) => {
                if (newCfg.gradeLevel && newCfg.gradeLevel !== gradeLevel) {
                  setGradeLevel(newCfg.gradeLevel);
                }
                updateCurrentTabState((prev) => ({
                  ...prev,
                  subject: newCfg.subject,
                  textbook: newCfg.textbook,
                  examTitle: newCfg.examTitle,
                  durationMinutes: newCfg.durationMinutes,
                  schoolName: newCfg.schoolName,
                  academicYear: newCfg.academicYear,
                  appUiScale: newCfg.appUiScale !== undefined ? newCfg.appUiScale : prev.appUiScale,
                  topicTitle: newCfg.topicTitle !== undefined ? newCfg.topicTitle : prev.topicTitle,
                  chapter: newCfg.chapter !== undefined ? newCfg.chapter : prev.chapter,
                  knowledgeScope: newCfg.knowledgeScope !== undefined ? newCfg.knowledgeScope : prev.knowledgeScope,
                  learningOutcomes: newCfg.learningOutcomes !== undefined ? newCfg.learningOutcomes : prev.learningOutcomes,
                  readingPassage: newCfg.readingPassage !== undefined ? newCfg.readingPassage : prev.readingPassage,
                  uploadedDocs: newCfg.uploadedDocs !== undefined ? newCfg.uploadedDocs : prev.uploadedDocs,
                  ...(resetMatrix ? { chuDeList: [], cauList: [], unsolvableReason: undefined } : {}),
                }));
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
              onChangeLuat={(newLuat) => {
                updateCurrentTabState((prev) => ({
                  ...prev,
                  luat: newLuat,
                }));
              }}
              nangLucList={currentTabState.nangLucList}
              onChangeNangLuc={(newNangLuc) => {
                updateCurrentTabState((prev) => ({
                  ...prev,
                  nangLucList: newNangLuc,
                }));
              }}
              activeGrade={activeGrade}
              availableGrades={gradeLevel === 'THPT' ? ['12', '11', '10'] : ['9', '8', '7']}
              activeTabs={activeTabs}
              docCountsByGrade={docCountsByGrade}
              onProcessUploadedDocs={handleProcessUploadedDocs}
              otherTabsWithDocs={otherTabsWithDocs}
              onCopyDocsFromGrade={handleCopyDocsFromGrade}
              onSelectGradeLevel={handleSelectGradeLevel}
              onSelectTab={handleSelectTab}
              onAddTab={handleAddTab}
              onMoveToGrade={handleMoveToGrade}
              onRemoveTab={handleRemoveTab}
              onGenerate={handleGenerateQuestions}
              generateBlockedReason={sourceGateError(config.uploadedDocs)}
              onBuildMatrixOnly={handleBuildMatrix}
              isGenerating={isGenerating}
              apiKey={apiKey}
              onClearOldContent={handleClearAllContent}
            />
          </section>

          {/* Stepper Progress */}
          {isGenerating && (
            <GenerationStepper currentStep={progressStep} message={progressMsg} />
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
              nangLucList={currentTabState.nangLucList || []}
              questions={currentTabState.generatedQuestions || []}
              activeTab={workspaceTab}
              onTabChange={setWorkspaceTab}
              onUpdateCauList={(updated) => {
                updateCurrentTabState((prev) => ({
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
              onConfigChange={(updated) => {
                updateCurrentTabState((prev) => ({
                  ...prev,
                  appUiScale: updated.appUiScale !== undefined ? updated.appUiScale : prev.appUiScale,
                }));
              }}
              planReview={{
                matrixApproved,
                specApproved,
                canApprove: canApprovePlan,
                errors: planErrors.map((check) => check.id),
                unsolvableReason: currentTabState.unsolvableReason,
                approveMatrix,
                approveSpec,
              }}
              shuffledCodes={currentTabState.shuffledCodes || []}
              onUpdateShuffledCodes={(codes, options) => {
                updateCurrentTabState((prev) => ({
                  ...prev,
                  shuffledCodes: codes,
                  shuffleOptions: options ?? prev.shuffleOptions,
                }));
              }}
              trueFalseItems={trueFalseItems}
              onUpdateQuestion={handleUpdateQuestion}
              onFillTfExplanations={handleFillTfExplanations}
              principleContext={{
                subject: config.subject,
                docs: config.uploadedDocs,
                cauList: currentTabState.cauList,
                review: currentTabState.principleReview,
                sourceHasNoDataTable,
              }}
              onConfirmLevel={handleConfirmLevel}
              onRerunReview={currentTabState.generatedQuestions.length ? () => runLevelReview(activeGrade) : undefined}
              onReviewChanged={currentTabState.generatedQuestions.length ? () => runLevelReview(activeGrade, undefined, true) : undefined}
              autoFix={currentTabState.generatedQuestions.length ? {
                busy: autoFixBusy,
                onAutoFigures: () => handleAutoFigures(activeGrade),
                onRewriteLevels: () => handleRewriteLevels(activeGrade),
              } : undefined}
              answerVerify={currentTabState.generatedQuestions.length ? {
                state: currentTabState.answerVerify,
                onRerun: () => runAnswerVerify(activeGrade),
                onRerunChanged: () => runAnswerVerify(activeGrade, undefined, true),
                onConfirm: handleConfirmAnswer,
              } : undefined}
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

        {/* Api Key Modal */}
        <ApiKeyModal
          isOpen={showApiKeyModal}
          onClose={() => setShowApiKeyModal(false)}
          apiKey={apiKey}
          onSaveApiKey={(k) => {
            setApiKey(k);
            localStorage.setItem(STORAGE_KEY_API_KEY, k);
            toast.success('Đã lưu Gemini API Key!');
          }}
        />

        {/* Print Modal */}
        {showPrintModal && (
          <PrintPreviewModal
            isOpen={showPrintModal && (!releaseBlocked || printDocType === 'matrix' || printDocType === 'spec')}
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
          isOpen
          onClose={() => setShowStandardExporterModal(false)}
          config={config}
          questions={currentTabState.generatedQuestions}
          shuffledCodes={currentTabState.shuffledCodes || []}
          initialExamCode={currentTabState.activeExamCode || '101'}
          onChangeConfig={(updated) => {
            // Ghi lại thông tin trình bày đã sửa trong hộp xuất (không đổi thời gian làm bài ở đây
            // vì thời gian là đầu vào tạo đề — đổi sẽ buộc tạo lại đề)
            updateCurrentTabState((prev) => ({
              ...prev,
              schoolName: updated.schoolName,
              departmentName: updated.departmentName,
              academicYear: updated.academicYear,
              examTitle: updated.examTitle || prev.examTitle,
              showOfficialBadge: updated.showOfficialBadge,
              pageSize: updated.pageSize,
              manualPageCount: updated.manualPageCount,
              appUiScale: updated.appUiScale !== undefined ? updated.appUiScale : prev.appUiScale,
            }));
          }}
        />}

        {/* Lịch sử đề đã sinh/đã lưu */}
        {showHistoryModal && (
          <ExamHistoryModal
            isOpen
            onClose={() => setShowHistoryModal(false)}
            history={history}
            onRestore={handleRestoreHistory}
            onDeleteHistoryItem={(id) => persistHistory(history.filter((h) => h.id !== id))}
            onClearAllHistory={() => persistHistory([])}
            onImportHistory={(items) => {
              const valid = sanitizeHistory(items);
              if (!valid.length) {
                toast.error('Tệp sao lưu không có đề hợp lệ.');
                return;
              }
              const ids = new Set(valid.map((h) => h.id));
              persistHistory(sanitizeHistory([...valid, ...history.filter((h) => !ids.has(h.id))]));
              toast.success(`Đã nạp ${valid.length} đề từ tệp sao lưu.`);
            }}
            canSaveCurrent={currentTabState.generatedQuestions.length > 0}
            onSaveCurrent={() => {
              if (addToHistory(currentTabState, gradeLevel)) toast.success('Đã lưu đề hiện tại vào lịch sử.');
              else toast.error('Không lưu được đề vào lịch sử (bộ nhớ trình duyệt đầy).');
            }}
          />
        )}

        <ConfirmModal
          isOpen={showResetConfirm}
          title="Làm mới và xóa dữ liệu đã lưu?"
          message="Toàn bộ cấu hình, ma trận, đặc tả, đề và mã đề đang làm ở mọi khối lớp sẽ bị xóa khỏi trình duyệt và app trở về đề mẫu mặc định. Khóa API và Lịch sử đề vẫn được giữ."
          confirmLabel="Xóa và làm mới"
          cancelLabel="Hủy"
          isDestructive
          onConfirm={() => {
            setShowResetConfirm(false);
            handleResetSavedData();
          }}
          onClose={() => setShowResetConfirm(false)}
        />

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
      </ReleaseGateContext.Provider>
    </ErrorBoundary>
  );
}
