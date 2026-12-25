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
  isCorrect: boolean;
  explanation?: string;
  level?: string;            // Mức độ theo ma trận
}

export interface RubricStep {
  step: string;
  point: number;
  detail: string;
}

/** Hình cắt từ SGK/tài liệu giáo viên tải lên. */
export interface SgkFigure {
  id: string;
  docId: string;
  docName: string;
  page: number;              // 0 = hình nhúng trong file Word
  box: [number, number, number, number]; // [trên, trái, dưới, phải] thang 0–1000 của trang
  label: string;             // Số hiệu trong sách (VD: Hình 3.2)
  caption: string;
  approved: boolean;         // Chỉ hình giáo viên đã duyệt mới được đưa vào đề
  dataUrl: string;           // Ảnh JPEG (cắt từ SGK) hoặc PNG (bản vẽ do app vẽ)
  widthCm?: number;          // Bề rộng khi in; bản vẽ cần in đúng cỡ để nét đậm, nét mảnh đúng chuẩn
  width: number;
  height: number;
}

export interface QuestionItem {
  id: string;
  figure?: SgkFigure;        // Hình in dưới câu dẫn
  drawing?: import('../utils/drawings').DrawingSpec;   // Câu có bản vẽ theo thông số: mỗi mã đề một bộ số
  planId?: string;           // Vị trí trong ma trận (VD: NLC1, DS2, TL3)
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
  draftedBy?: string;        // mô hình AI đã viết câu này; người kiểm nên là mô hình khác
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
  topicTitle?: string;
  tab: GradeTabState;        // Trọn bài lúc cất: đề, các mã đề, ma trận, đặc tả, kết quả kiểm
}

/** Kết quả AI đọc tài liệu, đã đổi ra chữ để điền vào các ô */
export interface LessonAnalysis {
  grade: string;             // khối AI nhận diện
  subject: string;
  textbook: string;
  topicTitle: string;
  chapter: string;
  learningOutcomes: string;
  readingPassage: string;
  chuDeList: ChuDeItem[];
}

/** Một câu cất trong ngân hàng câu hỏi */
export interface BankItem {
  id: string;
  savedAt: number;
  subject: string;
  grade: string;
  question: QuestionItem;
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

export interface UploadedDocItem {
  id: string;
  name: string;
  content: string;
  size: number;
  mimeType?: string;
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
  figures?: SgkFigure[];     // Hình đã duyệt, được phép dùng trong đề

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
  manualPageCount?: number;
}

export interface ExamOrigin {
  grade: string;
  subject: string;
}

/** Thông tin đơn vị, dùng chung cho mọi khối lớp. */
export interface DonVi {
  departmentName?: string;
  schoolName?: string;
  academicYear?: string;
  showOfficialBadge?: boolean;
  pageSize?: 'A4' | 'Letter';
}

export interface GradeTabState {
  manualPageCount?: number;           // Số trang Thầy tự ghi trên đề; bỏ trống thì app tự đếm
  historyId?: string | null;          // Mã của đề này trong Lịch sử; null: Thầy đã xóa khỏi Lịch sử, không cất lại
  manualPlan?: boolean;
  periods?: Record<string, number>;   // Số tiết giáo viên đã nhập, theo tên bài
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
  uploadedDocs: Array<{ id: string; name: string; content: string; size: number }>;
  generatedQuestions: QuestionItem[];
  shuffledCodes?: ShuffledExamCode[];
  shuffleOptions?: Partial<ShuffleOptions>;   // Cách trộn đang dùng, để sửa một câu thì mọi mã đề đổi theo
  reviews?: Record<string, import('../services/examReview').QuestionReview>;   // Kết quả thẩm định, theo mã vị trí câu
  activeExamCode?: string;
  examTable?: import('../services/ideaTable').IdeaTable;   // Bảng ý của đề đang có, giữ lại khi Thầy đã lập bảng mới chờ duyệt
  ideaTable?: import('../services/ideaTable').IdeaTable;   // Bảng ý kiến thức: chờ duyệt, hoặc bảng mà đề đang có được viết theo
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

