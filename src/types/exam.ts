/**
 * Định nghĩa cấu trúc dữ liệu cho Hệ thống Ra Đề Kiểm Tra AI – GDPT 2018 (CV 7991 Engine)
 */

export type GradeLevel = 'THPT' | 'THCS' | 'primary' | 'secondary' | 'high';

export type CognitiveLevel = 'Biet' | 'Hieu' | 'VanDung';

export type QuestionType = 'NLC' | 'DS' | 'TLN' | 'TL';

export interface LuatConfig {
  nlcCount: number;         // Số câu Trắc nghiệm nhiều lựa chọn
  nlcPrice: number;         // Đơn giá mỗi câu NLC (VD: 0.25)
  dsCount: number;          // Số câu lớn Trắc nghiệm Đúng/Sai
  dsSubItems: number;       // Số ý mỗi câu Đúng/Sai (Mặc định 4)
  dsPricePerSub: number;    // Đơn giá mỗi ý Đúng/Sai (VD: 0.25 -> 1 câu 4 ý = 1.0 điểm)
  tlnCount: number;         // Số câu Trắc nghiệm trả lời ngắn (0 nếu không dùng)
  tlnPrice: number;         // Đơn giá mỗi câu TLN (VD: 0.5)
  tlCount: number;          // Số câu Tự luận
  tlUnit: 'cau' | 'y';      // Đơn vị tính tự luận ("câu" hoặc "ý")
  tlPrice: number;          // Đơn giá tự luận (VD: 1.0/câu)
  
  bietTarget: number;       // Mục tiêu điểm Mức Biết (VD: 4.0)
  hieuTarget: number;       // Mục tiêu điểm Mức Hiểu (VD: 3.0)
  vanDungTarget: number;    // Mục tiêu điểm Mức Vận dụng (VD: 3.0)
  tolerance: number;        // Dung sai cho phép (Mặc định 0.0)
  presetName?: string;      // Tên preset ("3-4-3", "3-2-2-3", "4-3-3", "5-2-3", "custom")
  showTlnColumnsIfZero?: boolean; // Tùy chọn hiện cột TLN trống khi tlnCount = 0
  groupYccdMode?: 'by_level' | 'split_lines'; // Trình bày YCCĐ đặc tả ("gom một ô theo mức" hay "tách dòng")
  showQuestionColInSpec?: boolean; // Hiện cột "Câu" trong bản đặc tả (mặc định false)
}

export interface NangLucItem {
  ten: string;              // Tên năng lực (VD: "Tư duy và lập luận toán học")
  viettat: string;          // Chữ viết tắt ký hiệu (VD: "TD")
}

export interface YccdItem {
  ma: string;               // Mã YCCĐ (VD: "ND1.1")
  noiDung: string;          // Nội dung YCCĐ nguyên văn
  dongTu?: string;          // Động từ hành vi chuẩn
  mucToiDa: CognitiveLevel; // Mức tối đa gợi ý từ bảng động từ (Biết | Hiểu | Vận dụng)
  nangLuc?: string;         // Ký hiệu năng lực thành phần (VD: "TD1")
}

export interface NoiDungItem {
  id: string;               // Mã nội dung (VD: "ND1")
  ten: string;              // Tên nội dung / đơn vị kiến thức
  trongSo: number;          // Trọng số (số tiết hoặc %; mặc định theo số YCCĐ)
  yccd: YccdItem[];
}

export interface ChuDeItem {
  id: string;               // Mã chủ đề / chương (VD: "CD1")
  ten: string;              // Tên chủ đề / chương
  noiDung: NoiDungItem[];
}

export interface CauItem {
  id: string;               // Mã nội bộ (VD: NLC1, DS1_a, TLN1, TL1)
  noiDungId: string;        // ID nội dung kiến thức (VD: ND1)
  chuDeId?: string;         // ID chủ đề / chương (VD: CD1)
  dang: QuestionType;       // NLC | DS | TLN | TL
  muc: CognitiveLevel;      // Biet | Hieu | VanDung
  cauSo?: number;           // Số thứ tự câu lớn trong đề thi (1..N)
  y?: 'a' | 'b' | 'c' | 'd'; // Nhãn ý cho Đúng/Sai
  diem: number;             // Số điểm của câu/ý này
  maYCCD: string[];         // Danh sách mã YCCĐ đo
  nangLuc?: string;         // Ký hiệu năng lực (VD: NL1)
  nguon?: string;           // Trích nguồn tài liệu (trang/mục trong văn bản)
  cauHoiText?: string;      // Nội dung câu hỏi AI soạn
  phuongAn?: string[];      // Phương án Lựa chọn [A, B, C, D]
  dapAn?: string;           // Đáp án đúng
  huongDanCham?: string;    // Hướng dẫn chấm / biểu điểm
}

export interface AuditCheckItem {
  id: string;               // K1 .. K15
  ten: string;              // Tên tiêu chí
  type: 'ERROR' | 'WARNING';// LỖI (khóa xuất file) hoặc CẢNH BÁO
  passed: boolean;
  cauTrucNhap?: string;     // Số liệu theo cấu trúc đã nhập
  demDuoc?: string;         // Số liệu thực tế đếm được từ bảng câu
  formula: string;          // Phép tính cụ thể
  sourceLabel: 'Suy từ mẫu Phụ lục CV 7991' | 'Tham số người dùng nhập' | 'Quy tắc của ứng dụng';
  calcMethod: 'Code tính' | 'CHƯA KIỂM CHỨNG';
  details: string;
}

export interface AuditReport {
  passed: boolean;          // true nếu không có LỖI (ERROR) nào
  errorCount: number;
  warningCount: number;
  checks: AuditCheckItem[];
}

export interface QAResultItem {
  id: number;
  title: string;
  passed: boolean;
  details: string;
  severity: 'success' | 'warning' | 'error';
}

export interface QAReport {
  score: number;
  passedAll: boolean;
  items: QAResultItem[];
}

export interface SubStatement {
  id: string;
  label: 'a' | 'b' | 'c' | 'd';
  statement: string;
  isCorrect?: boolean; // undefined = chưa có đáp án (không được tự đoán)
  explanation?: string;
}

export interface RubricStep {
  step: string;
  point: number;
  detail: string;
  /** Giáo viên xác nhận dòng tính toán này "không có đơn vị" (dấu nội dung dòng lúc xác nhận; sửa dòng là mất). */
  unitlessConfirmed?: string;
}

/** Nguồn SGK của câu hỏi (nguyên tắc 1): bài, mục, hình/hoạt động/thí nghiệm và đoạn trích nguyên văn. */
export interface QuestionSource {
  /** Tên tệp tài liệu đã tải chứa đoạn trích (nếu ghi thì chỉ dò trong tệp đó). */
  taiLieu?: string;
  bai: string;
  muc?: string;
  /** Hình / Hoạt động / Thí nghiệm / Bảng… trong SGK. */
  thamChieu?: string;
  /** Đoạn trích nguyên văn (≥ 8 từ) lấy từ tài liệu SGK đã tải. */
  trich: string;
}

/** Bối cảnh của câu hỏi (nguyên tắc 2). */
export type QuestionContext = 'san_xuat' | 'thi_nghiem' | 'hien_tuong' | 'thuc_te' | 'ngu_lieu' | 'ly_thuyet';

export interface MaterialTable {
  headers: string[];
  rows: string[][];
}

export interface MaterialChartSeries {
  name: string;
  points: Array<[number, number]>;
}

export interface MaterialChart {
  xLabel: string;
  yLabel: string;
  series: MaterialChartSeries[];
}

/** Ảnh do giáo viên gắn vào câu (hình SGK thật), lưu dạng dataURL đã nén. */
export interface MaterialImage {
  dataUrl: string;
  width: number;
  height: number;
  name?: string;
}

/** Học liệu trực quan của câu hỏi (nguyên tắc 3). */
export interface QuestionMaterial {
  type: 'bang' | 'do_thi' | 'hinh' | 'so_do';
  title: string;
  table?: MaterialTable;
  chart?: MaterialChart;
  /** Tên hình/sơ đồ trong SGK cần gắn ảnh thật (VD: "Hình 5.2 SGK"). */
  figureRef?: string;
  image?: MaterialImage;
  /** Căn cứ của học liệu (bảng/số liệu/hình lấy từ đâu). */
  sourceNote?: string;
}

/** Kết quả lượt phản biện độc lập (nguyên tắc 6), gắn với nội dung câu tại thời điểm chấm. */
export interface LevelReview {
  /** Dấu nội dung câu lúc phản biện; câu bị sửa → kết quả không còn áp dụng. */
  hash: string;
  level?: CognitiveLevel;
  subLevels?: Record<string, CognitiveLevel>;
  /** Mô tả diễn đạt đánh đố (rỗng = không phát hiện). */
  trickyWording?: string;
  /** Mô tả chỗ phi thực tế/hư cấu (rỗng = không phát hiện). */
  unrealistic?: string;
  note?: string;
  /** Phản biện không trả kết quả cho câu này. */
  missing?: boolean;
  at: number;
}

/**
 * Kết quả lượt "AI giải lại đề" (giải độc lập, KHÔNG được xem đáp án/giải thích/barem/đoạn trích), gắn với
 * dấu nội dung câu GỒM CẢ ĐÁP ÁN lúc giải: sửa câu hoặc sửa đáp án → kết quả không còn áp dụng, phải giải lại.
 * App (code) so khớp với đáp án đề; AI không tự so.
 */
export interface AnswerSolveMcq {
  kind: 'mcq';
  /** Phương án AI chọn (A–D). */
  answer: string;
  /** Phương án khác AI cho là cũng đúng (≥ 2 đáp án đúng → khóa). */
  alsoCorrect: string[];
  /** AI báo thiếu dữ kiện / mơ hồ / mâu thuẫn. */
  insufficient: boolean;
  reason?: string;
}

export interface AnswerSolveTf {
  kind: 'tf';
  items: Record<string, { value: boolean; ambiguous?: boolean; reason?: string }>;
  insufficient?: boolean;
  reason?: string;
}

export interface AnswerSolveEssay {
  kind: 'essay';
  parts: Array<{
    label: string;
    solution?: string;
    conclusion?: string;
    /** Kết quả số cuối của ý (AI ghi số dạng JSON, đơn vị tách riêng). */
    results: Array<{ value: number; unit?: string; /** Độ chính xác của số AI ghi (vd 25,92 → 0,01). */ precision?: number }>;
    insufficient?: boolean;
  }>;
  reason?: string;
}

export interface AnswerCheck {
  /** Dấu nội dung câu (gồm đáp án) lúc giải. */
  hash: string;
  /** AI không trả kết quả hợp lệ cho câu này (thiếu trong phản hồi / sai khuôn) → chưa giải, vẫn khóa. */
  missing?: boolean;
  solved?: AnswerSolveMcq | AnswerSolveTf | AnswerSolveEssay;
  at: number;
}

export interface QuestionItem {
  id: string;
  part: 'part1' | 'part2' | 'part3' | 'part4';
  partTitle?: string;
  type: 'mcq_single' | 'true_false_group' | 'short_answer' | 'essay' | 'matching' | 'fill_blank';
  level: string; // "Biết" | "Hiểu" | "Vận dụng"
  topic: string;
  subTopic?: string;
  passage?: string;
  question: string;
  options?: string[];
  subItems?: SubStatement[];
  correctAnswer: string | boolean | string[];
  explanation: string;
  rubric?: RubricStep[];
  essayParts?: Array<{ positionId: string; question: string; answer: string }>;
  distractorAnalysis?: Record<string, string>;
  score: number;
  yccdCode?: string;
  sourceDoc?: string;
  needsReview?: boolean;
  /** Sáu nguyên tắc ra đề */
  source?: QuestionSource;
  /** Câu mở rộng ngoài SGK (vẫn phải neo vào kiến thức SGK có trích dẫn). */
  isExtension?: boolean;
  context?: QuestionContext;
  material?: QuestionMaterial;
  /** Câu vận dụng cao dùng để phân hóa. */
  highDifferentiation?: boolean;
  /** Vì sao câu khó ở yêu cầu tư duy (không phải do diễn đạt). */
  thinkingNote?: string;
  levelReview?: LevelReview;
  /** Giáo viên xác nhận "Tôi đã kiểm, mức đúng" cho đúng nội dung câu này (mất khi câu bị sửa). */
  levelConfirmed?: { hash: string; at: number };
  /** Kết quả "AI giải lại đề" (giải độc lập, so khớp bằng code với đáp án đề). */
  answerCheck?: AnswerCheck;
  /** Giáo viên xác nhận "Tôi đã kiểm, đáp án đề đúng" kèm lí do, cho đúng nội dung câu này (mất khi câu/đáp án bị sửa). */
  answerConfirmed?: { hash: string; at: number; reason: string };
}

/** Trạng thái lượt phản biện mức nhận thức của đề đang mở. */
export interface PrincipleReviewState {
  status: 'running' | 'done' | 'failed';
  error?: string;
  at?: number;
  /** Mã lượt phản biện: kết quả của lượt cũ trả về muộn bị bỏ. */
  runId?: string;
}

export interface ExamHistoryItem {
  id: string;
  timestamp: number;
  dateStr: string;
  examTitle: string;
  subject: string;
  grade: string;
  gradeLevel: GradeLevel;
  totalQuestions: number;
  totalScore: number;
  config: ExamConfig;
  questions: QuestionItem[];
  /** Toàn bộ trạng thái tab khối lớp lúc lưu (để mở lại đúng ma trận, đề, mã đề). */
  tabState?: GradeTabState;
}

export interface StudyGuideFormula {
  name: string;
  formula: string;
  note: string;
}

export interface StudyGuideTrapItem {
  trapType: string;
  description: string;
  exampleQuestion?: string;
  avoidanceTip: string;
}

export interface StudyGuideData {
  topicTitle: string;
  coreConcepts: Array<{ term: string; definition: string }>;
  keyFormulas: StudyGuideFormula[];
  commonMistakes: string[];
  trapList?: StudyGuideTrapItem[];
  timeStrategy?: Array<{ partTitle: string; timeAlloc: string; strategy: string }>;
  readinessChecklist?: string[];
  reviewTips: string[];
}

export interface ExamMatrixCellDetails {
  count: number;
  codeStr?: string;
}

export type MatrixCellValue = number | ExamMatrixCellDetails;

export interface ExamMatrixRow {
  stt?: number;
  chapter?: string;
  topic: string;
  subTopic?: string;
  part1: Record<string, MatrixCellValue>;
  part2: Record<string, MatrixCellValue>;
  part3?: Record<string, MatrixCellValue>;
  part4: Record<string, MatrixCellValue>;
  totalQuestions: number;
  totalScore: number;
  percent: number;
}

export interface ExamMatrix {
  levels: string[];
  rows: ExamMatrixRow[];
  totalByLevel: Record<string, { count: number; score: number; percent: number }>;
  grandTotal: { count: number; score: number; percent: number };
}

export interface ExamSpecificationRow {
  id: string;
  stt: number;
  topic: string;
  subTopic: string;
  competency: string;
  level: string;
  questionType: string;
  questionCount: number;
  questionIds: string[];
  score: number;
}

/**
 * Nguồn chữ của một trang scan: 'ai' = Gemini chép từ ảnh trang (cách duy nhất hiện nay);
 * 'ocr' = dữ liệu cũ do máy đọc chữ cục bộ (đã gỡ) — phải soát lại hoặc đọc lại bằng AI trước khi dùng.
 */
export type OcrPageSource = 'ai' | 'ocr';

/** Một trang chữ đọc từ ảnh/PDF scan (AI đọc trang). */
export interface OcrPage {
  /** Số trang (1-based) trong tệp gốc. */
  page: number;
  /** Chữ hiện dùng để dò trích dẫn (đã qua giáo viên sửa nếu có). */
  text: string;
  /** Chữ AI đọc được ban đầu (giữ để đối chiếu/khôi phục). */
  rawText: string;
  /** Độ tin cậy (chỉ có ở dữ liệu cũ đọc bằng máy; trang AI đọc = 0, không dùng). */
  confidence: number;
  /** Giáo viên đã sửa chữ của trang này. */
  edited?: boolean;
  /** Nguồn chữ của trang; thiếu = dữ liệu cũ (máy đọc). */
  source?: OcrPageSource;
  /** Giáo viên đã so chữ với ảnh gốc và bấm "Tôi đã soát trang này" (BẮT BUỘC với mọi trang). */
  reviewed?: boolean;
  /** AI đọc trang lỗi (mạng, bị chặn, từ chối chép...): chữ để trống, ghi lí do cho giáo viên. */
  error?: string;
  /** Giáo viên bấm "Bỏ trang này": trang không dùng chữ (trống chủ ý), không chặn tài liệu. */
  skipped?: boolean;
}

export interface OcrInfo {
  /** 'gemini': AI đọc trang. Dữ liệu cũ đã lưu có thể ghi bộ đọc khác (đã gỡ) — trang của nó coi như chưa soát. */
  engine: string;
  lang: string;
  pages: OcrPage[];
  /** Tổng số trang của tệp gốc (có thể lớn hơn số trang đã đọc khi vượt giới hạn hoặc bị hủy). */
  totalPages: number;
  /** Chỉ đọc một phần (vượt giới hạn số trang). */
  truncated?: boolean;
  /** Giáo viên hủy giữa chừng — chỉ có các trang đã đọc xong. */
  cancelled?: boolean;
  /** Mô hình Gemini đã đọc trang. */
  aiModel?: string;
  at: number;
}

export interface UploadedDocItem {
  id: string;
  name: string;
  content: string;
  size: number;
  mimeType?: string;
  /** Có khi chữ của tệp được đọc từ ảnh/PDF scan (AI đọc trang); `content` khi đó ghép từ ocr.pages[].text. */
  ocr?: OcrInfo;
  /** Ảnh/PDF scan tải lên khi CHƯA có khóa Gemini: không đọc được, tệp không tính là có chữ. */
  scanNeedsKey?: boolean;
}

export interface ExamConfig {
  schoolName: string;
  examTitle: string;
  examType: string;
  gradeLevel: GradeLevel;
  grade: string;             // '6' - '12'
  subject: string;
  customSubject?: string;
  textbook: string;
  durationMinutes: number;
  totalScore: number;        // Cố định 10.0
  academicYear: string;
  departmentName?: string;
  officialExamType?: string;
  showOfficialBadge?: boolean;
  pageCountText?: string;
  durationNote?: string;

  luat: LuatConfig;
  nangLuc: NangLucItem[];
  
  // Storage for multi-doc analysis
  uploadedDocs: UploadedDocItem[];

  // Non-optional required sectionCounts for backwards compatibility
  sectionCounts: {
    part1: number;
    part2: number;
    part3: number;
    part4: number;
    matching?: number;
    fill_blank?: number;
  };

  // Optional fields for layout & backward compatibility
  topicTitle?: string;
  chapter?: string;
  knowledgeScope?: string;
  learningOutcomes?: string;
  teacherNotes?: string;
  readingPassage?: string;
  keepFixedQuestions?: boolean;
  teacherFixedQuestions?: QuestionItem[];
  cognitiveSystem?: string;
  cognitiveDist?: Record<string, number>;
  distMode?: 'count' | 'percent';
  layoutLineHeight?: 'compact' | 'standard' | 'relaxed';
  layoutFontSize?: 'small' | 'medium' | 'large';
  appUiScale?: 'compact' | 'standard' | 'relaxed';
  pageSize?: 'A4' | 'Letter';
  manualPageCount?: number | string;
}

export interface ExamOrigin {
  grade: string;
  subject: string;
}

export interface GradeTabState {
  manualPlan?: boolean;
  approvedMatrixRevision?: number;
  approvedSpecRevision?: number;
  examRevision: number;
  examOrigin?: ExamOrigin;
  examNeedsRegeneration?: boolean;
  grade: string;
  subject: string;
  textbook: string;
  examTitle: string;
  durationMinutes: number;
  /** Thông tin trình bày đề (không ảnh hưởng nội dung đề/ma trận). */
  schoolName?: string;
  departmentName?: string;
  academicYear?: string;
  showOfficialBadge?: boolean;
  pageSize?: 'A4' | 'Letter';
  manualPageCount?: number | string;
  topicTitle?: string;
  chapter?: string;
  knowledgeScope?: string;
  learningOutcomes?: string;
  readingPassage?: string;
  appUiScale?: 'compact' | 'standard' | 'relaxed';
  chuDeList: ChuDeItem[];
  luat: LuatConfig;
  nangLucList: NangLucItem[];
  cauList: CauItem[];
  selectedCandidateIndex?: number;
  unsolvableReason?: string;
  uploadedDocs: UploadedDocItem[];
  generatedQuestions: QuestionItem[];
  /** Lượt phản biện độc lập mức nhận thức (nguyên tắc 6) cho đề hiện tại. */
  principleReview?: PrincipleReviewState;
  /** Lượt "AI giải lại đề" (giải độc lập, so khớp đáp án bằng code) cho đề hiện tại. */
  answerVerify?: PrincipleReviewState;
  shuffledCodes?: ShuffledExamCode[];
  /** Cấu hình trộn đã dùng để sinh shuffledCodes (để trộn lại y hệt sau khi sửa tay một câu). */
  shuffleOptions?: Partial<ShuffleOptions>;
  activeExamCode?: string;
}

export interface ShuffleOptions {
  variantCount: number; // 2, 4, 6, 8...
  namingPreset: '101' | 'grade_prefix' | 'random3' | 'even_odd' | 'alpha' | 'custom';
  customCodeList?: string[];
  shufflePart1Questions: boolean;
  shufflePart1Options: boolean;
  balancePart1Answers?: boolean;
  shufflePart2Questions: boolean;
  shufflePart2SubItems: boolean;
  shufflePart3Questions: boolean;
  shufflePart4Questions: boolean;
  lockPassageClusters: boolean;
  preserveAnchoredOptions: boolean;
}

export interface ExamCodeMappingItem {
  newIndex: number;          // 1-based index in variant
  baseIndex: number;         // 1-based index in base exam (101)
  questionId: string;
  part: string;
  newCorrectAnswer: string;
  baseCorrectAnswer: string;
}

export interface ShuffledExamCode {
  code: string;
  title?: string;
  isBase?: boolean;
  questions: QuestionItem[];
  quickAnswers: Array<{
    stt: number;
    part: string;
    answer: string;
    originalStt: number;
    questionId?: string;
  }>;
  mappingFromBase?: ExamCodeMappingItem[];
}

export interface MasterComparisonRow {
  baseStt: number;
  baseSttInPart?: number;
  questionId: string;
  part: string;
  partTitle: string;
  questionPreview: string;
  score: number;
  baseAnswer: string;
  variants: Record<string, {
    stt: number;
    sttInPart?: number;
    answer: string;
  }>;
}

export interface MasterComparisonMatrix {
  codes: string[];
  rows: MasterComparisonRow[];
}

