import { QuestionItem, ExamConfig, CauItem, ChuDeItem, LuatConfig, UploadedDocItem } from '../types/exam';
import { fetchGeminiWithFallback, extractTextFromGeminiResponse, DEFAULT_MODEL, safeJsonParse } from '../utils/geminiModels';
import { normalizeExamQuestions, safeString } from '../utils/dataNormalizer';
import { getCachedFileAsBase64 } from '../utils/memoryManager';
import { getAllNoiDungList, DS_SUB_LEVELS, dsSubLevelRuleApplies } from '../utils/cv7991Engine';
import { applyEssayPlan, balanceRubric, essayReleaseError, groupedEssayPositions } from '../utils/essayAssessment';
import {
  checkAnswerIntegrity,
  expectedTrueFalseItems,
  formatAnswerIntegrityIssues,
} from '../utils/answerIntegrity';
import { sourceGateError, MIN_QUOTE_WORDS, readableDocs, isScanDoc } from '../utils/sourceMatcher';
import { MIN_TF_EXPLANATION_WORDS, tfExplanationIssue, tfExplanationIssues, tfItemNeedsCalculation } from '../utils/answerKeyRules';
import {
  subjectProfile,
  CONTEXT_LABELS,
  EXTENSION_MAX_RATIO,
  CONTEXT_MIN_RATIO,
  MIN_VISUAL_QUESTIONS,
  FIGURE_EVERY_N_QUESTIONS,
  emphasizeCriterionWords,
} from '../utils/examPrinciples';
import { figureListText, SourceFigure, SourceTable, tableListText } from '../utils/figureAuto';

export const SHORT_ANSWER_CONFIG_ERROR =
  'Mẫu đề 3 phần (I. Trắc nghiệm nhiều lựa chọn, II. Đúng/Sai, III. Tự luận) không có phần Trả lời ngắn. '
  + 'Hãy chọn lại preset (số câu Trả lời ngắn = 0) và lập lại ma trận trước khi tạo đề.';

const LEVEL_VI: Record<string, string> = { Biet: 'Biết', Hieu: 'Hiểu', VanDung: 'Vận dụng' };

/**
 * Luật cứng Phần II gửi cho AI: mỗi câu Đúng/Sai 4 ý — a Biết, b Hiểu, c và d Vận dụng
 * (cùng luật với bộ phân bổ ma trận và kiểm định K18). Rỗng khi cấu hình không phải câu 4 ý.
 */
export function buildDsLevelRulePrompt(luat?: Pick<LuatConfig, 'dsSubItems'>): string {
  if (!dsSubLevelRuleApplies({ dsSubItems: luat?.dsSubItems ?? 4 })) return '';
  return `LUẬT CỨNG PHẦN II (Đúng/Sai) – MỖI CÂU 4 Ý TRẢI MỨC THEO ĐÚNG THỨ TỰ (app kiểm từng ý; sai là khóa duyệt/xuất):
   + Ý a – mức BIẾT: nhận biết, nhắc lại đúng kiến thức có trong SGK (khái niệm, định nghĩa, đặc điểm, công thức, hiện tượng được nêu trực tiếp).
   + Ý b – mức HIỂU: giải thích, so sánh, phân loại; kết hợp ít nhất 2 dữ kiện của bối cảnh, hoặc áp kiến thức vào trường hợp SGK không nêu trực tiếp.
   + Ý c và ý d – mức VẬN DỤNG: tình huống thực tế mới (không chép từ SGK), đòi hỏi suy luận nhiều bước hoặc tính toán từ số liệu của bối cảnh.
   + Không đảo mức giữa các ý (không để ý a khó hơn ý c); độ khó đến từ yêu cầu tư duy, không đến từ câu chữ đánh đố.
   + Bốn ý dùng chung một bối cảnh; mỗi ý đo đúng YCCĐ ghi cho ý đó trong bảng phân bổ.`;
}

export interface GenerationProgressCallback {
  (step: number, message: string): void;
}

export async function generateExamQuestions(
  config: ExamConfig,
  apiKey?: string,
  onProgress?: GenerationProgressCallback,
  isEquivalentMode = false,
  cauList?: CauItem[],
  chuDeList?: ChuDeItem[],
  luat?: LuatConfig,
  /** Danh mục hình có thật trong SGK đã tải (định vị sẵn để app tự cắt ảnh) — AI chỉ được chọn hình trong danh mục. */
  options: { figures?: SourceFigure[]; tables?: SourceTable[] } = {}
): Promise<QuestionItem[]> {
  onProgress?.(1, 'Đang phân tích cấu hình, môn học, lớp và bộ sách giáo khoa...');
  await delay(150);

  const fixedQuestions: QuestionItem[] =
    config.keepFixedQuestions && (config.teacherFixedQuestions?.length ?? 0) > 0
      ? (config.teacherFixedQuestions ?? [])
      : [];

  onProgress?.(2, 'Đang trích xuất dữ liệu tài liệu & ngữ liệu bài học...');
  await delay(150);

  onProgress?.(3, 'Đang lập bản đặc tả cấu hình đề thi GDPT 2018...');
  await delay(150);

  onProgress?.(4, `Đang gọi Gemini AI (${DEFAULT_MODEL}) để biên soạn đề thi thực tế...`);

  // Luật cứng nguyên tắc 1: không có tài liệu SGK có chữ → không tạo đề (không để AI dựa trí nhớ)
  const gate = sourceGateError(config.uploadedDocs);
  if (gate) throw new Error(gate);
  // Mẫu đề của giáo viên chỉ có 3 phần (I Trắc nghiệm, II Đúng/Sai, III Tự luận): không ra câu Trả lời ngắn
  const shortCount = cauList?.length ? cauList.filter((c) => c.dang === 'TLN').length : (luat?.tlnCount ?? 0);
  if (shortCount > 0) throw new Error(SHORT_ANSWER_CONFIG_ERROR);

  const activeApiKey = resolveApiKey(apiKey);
  if (!activeApiKey) {
    throw new Error(
      'Chưa thể kết nối tới Google AI Studio! Vui lòng nhấn nút "🔑 Cấu hình API Key" trên thanh Header để nhập Gemini API Key cá nhân.'
    );
  }

  try {
    const generated = await callGeminiAPI(config, activeApiKey, isEquivalentMode, cauList, chuDeList, luat, options.figures ?? [], options.tables ?? []);
    const partOf = (q: QuestionItem) =>
      q.part && ['part1', 'part2', 'part3', 'part4'].includes(q.part) ? q.part
        : q.type === 'true_false_group' || q.subItems?.length ? 'part2'
          : q.type === 'short_answer' ? 'part3'
            : q.type === 'essay' ? 'part4' : 'part1';
    const selected = fixedQuestions.length
      ? (['part1', 'part2', 'part3', 'part4'] as const).flatMap((part) => {
          const locked = fixedQuestions.filter((q) => partOf(q) === part);
          const fresh = generated.filter((q) => partOf(q) === part);
          return [...locked, ...fresh.slice(locked.length)];
        })
      : generated;
    const generatedQuestions = ensureExactQuestionCount(selected, config, cauList, chuDeList, luat);

    onProgress?.(5, 'Đang tính toán biểu điểm và phân bổ thang điểm...');
    await delay(150);
    const groups = groupedEssayPositions(cauList);
    if (groups.length) applyEssayPlan(generatedQuestions, groups);
    const essayError = essayReleaseError(generatedQuestions, cauList);
    if (essayError) throw new Error(essayError);
    // Barem tự luận rỗng/thiếu không làm hỏng cả lượt sinh: đề vẫn vào app, bị khóa xuất cho tới khi GV bổ sung barem
    const answerError = formatAnswerIntegrityIssues(
      checkAnswerIntegrity(generatedQuestions, { trueFalseItems: expectedTrueFalseItems(cauList, luat?.dsSubItems) })
        // Giải thích Đ/S và dòng barem theo mẫu: không hủy lượt sinh, đề vào app và bị khóa xuất tới khi sửa/viết bù
        .filter((issue) => issue.kind === 'answer')
    );
    if (answerError) throw new Error(`AI trả về đề thiếu đáp án: ${answerError}`);
    const total = generatedQuestions.reduce((sum, q) => sum + Math.round(q.score * 100), 0);
    if (groups.length && total !== Math.round((config.totalScore || 10) * 100)) {
      throw new Error('Đề chưa đúng cấu trúc điểm đã chốt trong đặc tả.');
    }

    onProgress?.(6, 'Đang kiểm tra và chuẩn hóa hướng dẫn chấm...');
    await delay(150);

    return generatedQuestions;
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    throw new Error(translateErrorToVietnamese(rawMsg));
  }
}

/** Khóa Gemini: ưu tiên khóa người dùng nhập, sau đó biến môi trường. */
export function resolveApiKey(apiKey?: string): string {
  const cleanKey = (k?: string) => {
    if (!k) return '';
    const trimmed = k.trim();
    if (trimmed === 'undefined' || trimmed === 'null' || trimmed === '""') return '';
    return trimmed;
  };
  const read = (key: string) => {
    try {
      return localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  };
  const userKey = cleanKey(apiKey) || cleanKey(read('exam_ai_gemini_key_v2')) || cleanKey(read('exam_ai_gemini_key'))
    || cleanKey(read('gemini_api_key'));
  const envKey =
    cleanKey(import.meta.env?.VITE_GEMINI_API_KEY as string) ||
    (typeof process !== 'undefined'
      ? cleanKey(process.env?.GEMINI_API_KEY) || cleanKey(process.env?.VITE_GEMINI_API_KEY)
      : '');
  return userKey || envKey;
}

export function translateErrorToVietnamese(errorText: string): string {
  const lower = String(errorText).toLowerCase();
  if (lower.startsWith('ai trả về đề thiếu đáp án') || lower.startsWith('chưa tải tài liệu sgk')
    || lower.startsWith('tài liệu đã tải') || lower.startsWith('ai trả về thiếu câu')) return errorText;

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('unauthorized') ||
    lower.includes('permission_denied') ||
    lower.includes('invalid api key')
  ) {
    return 'Mã Gemini API Key không hợp lệ hoặc đã bị khóa. Bạn có thể bấm nút "🔑 Cấu hình API Key" và nhấn "Xóa Key" để sử dụng kết nối mặc định của hệ thống.';
  }
  if (
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return 'Hệ thống AI đang tạm thời quá tải lượt yêu cầu (Vượt hạn mức Quota). Vui lòng đợi khoảng 30 giây rồi bấm Tạo đề lại.';
  }
  if (lower.includes('requested entity was not found') || lower.includes('not found') || lower.includes('404')) {
    return 'Mô hình AI hiện tại tạm thời không khả dụng (404). Hệ thống đã tự động thử các phiên bản mô hình dự phòng khác.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('fetch failed')
  ) {
    return 'Lỗi kết nối mạng internet! Vui lòng kiểm tra lại đường truyền wifi hoặc kết nối mạng của bạn.';
  }
  if (lower.includes('chưa đúng cấu trúc') || lower.startsWith('tự luận')) {
    return errorText;
  }

  return `Lỗi kết nối AI: ${errorText}`;
}

/** Lời nhắc cho tệp ảnh/PDF scan: AI tự đọc trực tiếp tệp gốc đính kèm. */
export const SCAN_DOC_PROMPT = 'Tài liệu này là ảnh/PDF scan — hãy tự đọc kĩ toàn bộ chữ, sơ đồ, bảng, hình trong tệp; '
  + 'nội dung câu hỏi phải bám đúng tệp; source.trich chép nguyên văn câu đọc được từ tệp';

export function scanDocNote(name: string): string {
  return `(Tệp gốc "${name}" đính kèm. ${SCAN_DOC_PROMPT}; "source.tai_lieu" ghi đúng tên tệp "${name}".)\n`;
}

/** Lời dẫn cho PDF có lớp chữ (gửi chữ + tệp gốc để xem hình, sơ đồ, bảng). */
export function pdfTextDocNote(name: string, content: string, attached: boolean): string {
  return `(Lớp chữ trích từ PDF "${name}" — "source.trich" chép nguyên văn từ văn bản này.)\n${content}\n`
    + (attached ? `(Tệp gốc "${name}" đính kèm: xem để hiểu hình, sơ đồ, bảng và được dùng để ra câu hỏi về chúng.)\n` : '');
}

export type RequestPart = { text?: string; inlineData?: { mimeType: string; data: string } };

/**
 * Phần tài liệu của lời nhắc sinh đề + các tệp gốc đính kèm (inlineData).
 * - Word/TXT: gửi chữ. PDF có lớp chữ: gửi chữ + tệp gốc.
 * - Ảnh/PDF scan: gửi TỆP GỐC cho Gemini tự đọc (app không đọc chữ trước); tệp gốc mất → bỏ qua (cổng đã chặn).
 */
export async function buildReferenceDocs(docs: UploadedDocItem[] = []): Promise<{ text: string; parts: RequestPart[] }> {
  if (!docs.length) return { text: '', parts: [] };
  let text = `\n\n=== DANH SÁCH TÀI LIỆU THAM CHIẾU NGUYÊN VĂN (${docs.length} file) ===\n`;
  const parts: RequestPart[] = [];
  const attach = async (doc: UploadedDocItem) => {
    if (!doc.id) return false;
    try {
      const b64 = await getCachedFileAsBase64(doc.id);
      if (!b64) return false;
      parts.push({ inlineData: { mimeType: b64.mimeType, data: b64.base64 } });
      return true;
    } catch (e) {
      console.warn(`Could not get base64 for ${doc.name}`, e);
      return false;
    }
  };
  for (const [i, doc] of docs.entries()) {
    text += `\n=== TÀI LIỆU SỐ ${i + 1}: ${doc.name} ===\n`;
    if (isScanDoc(doc)) {
      text += (await attach(doc)) ? scanDocNote(doc.name) : `(Tệp scan "${doc.name}" không còn trong phiên — cần tải lại để AI đọc.)\n`;
      continue;
    }
    const isBinary = doc.name.toLowerCase().endsWith('.pdf') || !!doc.mimeType?.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(doc.name);
    if (doc.content && !isBinary) {
      text += `${doc.content}\n`;
      continue;
    }
    const readable = readableDocs([doc]).length > 0;
    const attached = await attach(doc);
    text += readable ? pdfTextDocNote(doc.name, doc.content, attached) : `(Xem dữ liệu binary/image đính kèm cho file này)\n`;
  }
  return { text, parts };
}

async function callGeminiAPI(
  config: ExamConfig,
  apiKey: string,
  isEquivalent: boolean,
  cauList?: CauItem[],
  chuDeList?: ChuDeItem[],
  luat?: LuatConfig,
  figures: SourceFigure[] = [],
  tables: SourceTable[] = []
): Promise<QuestionItem[]> {
  const p1 = cauList && cauList.length > 0 ? cauList.filter(c => c.dang === 'NLC').length : (luat?.nlcCount ?? config.sectionCounts.part1 ?? 12);
  const p2 = cauList && cauList.length > 0 ? new Set(cauList.filter(c => c.dang === 'DS').map(c => c.cauSo || 1)).size : (luat?.dsCount ?? config.sectionCounts.part2 ?? 4);
  const p4 = cauList && cauList.length > 0 ? new Set(cauList.filter(c => c.dang === 'TL').map(c => c.cauSo || 1)).size : (luat?.tlCount ?? config.sectionCounts.part4 ?? 3);

  const subject = config.customSubject || config.subject || 'Môn học';
  const cognitiveList =
    config.gradeLevel === 'primary'
      ? 'Mức 1, Mức 2, Mức 3'
      : 'Biết, Hiểu, Vận dụng';

  // 1. Tài liệu: chữ (Word/TXT/PDF có lớp chữ) + tệp gốc ảnh/PDF scan cho Gemini tự đọc — tất cả trong MỘT yêu cầu
  const refDocs = await buildReferenceDocs(config.uploadedDocs ?? []);
  let referenceContext = refDocs.text;
  const requestParts: RequestPart[] = [...refDocs.parts];

  if (config.readingPassage && config.readingPassage.trim()) {
    referenceContext += `\n\n=== NGỮ LIỆU / TỔNG HỢP KIẾN THỨC CỐT LÕI ===\n${config.readingPassage}`;
  }
  if (config.teacherNotes && config.teacherNotes.trim()) {
    referenceContext += `\n\n=== CHỈ DẪN / YÊU CẦU NỘI DUNG TỰ DO CỦA GIÁO VIÊN ===\n${config.teacherNotes}`;
  }

  const teacherScope = [
    ['Tên bài / Chủ đề', config.topicTitle],
    ['Chương / Phạm vi', config.knowledgeScope || config.chapter],
    ['Yêu cầu cần đạt', config.learningOutcomes],
  ].filter(([, value]) => value?.trim());
  if (teacherScope.length) {
    referenceContext += '\n\n=== PHẠM VI VÀ YÊU CẦU CẦN ĐẠT DO GIÁO VIÊN NHẬP ===\n';
    referenceContext += teacherScope.map(([label, value]) => `${label}: ${value?.trim()}`).join('\n');
  }

  // Luật cứng Phần II: ý a Biết – ý b Hiểu – ý c, d Vận dụng (cùng luật với ma trận và K18)
  const dsRuleText = p2 > 0 ? buildDsLevelRulePrompt(luat) : '';

  // Question Blueprint from cauList if provided
  let questionBlueprint = '';
  if (cauList && cauList.length > 0) {
    const allNoiDung = getAllNoiDungList(chuDeList || []);
    const ndMap = new Map(allNoiDung.map(n => [n.noiDung.id, n.noiDung]));

    const nlcCau = cauList.filter(c => c.dang === 'NLC');
    const dsCau = cauList.filter(c => c.dang === 'DS');
    const tlCau = cauList.filter(c => c.dang === 'TL');

    questionBlueprint = `
=== DANH SÁCH CHI TIẾT CÂU HỎI THEO BẢNG PHÂN BỔ CODE (BẮT BUỘC KHỚP 100%) ===
1. PHẦN I (Trắc nghiệm nhiều lựa chọn - ${nlcCau.length} câu):
${nlcCau.map((c, i) => {
  const nd = ndMap.get(c.noiDungId);
  const ndName = nd ? nd.ten : c.noiDungId;
  const yccdStr = c.maYCCD?.join(', ') || '';
  return `   - Câu ${i + 1}: Mức ${c.muc}, Nội dung "${ndName}", YCCĐ: [${yccdStr}], Điểm: ${c.diem}đ`;
}).join('\n')}

2. PHẦN II (Trắc nghiệm Đúng - Sai - ${new Set(dsCau.map(c => c.cauSo || 1)).size} câu lớn${dsRuleText ? `; mức từng ý theo luật: ${(['a', 'b', 'c', 'd'] as const).map((y) => `ý ${y} ${LEVEL_VI[DS_SUB_LEVELS[y]]}`).join(', ')}` : ''}):
${Array.from(new Set(dsCau.map(c => c.cauSo || 1))).sort((a,b) => a-b).map(qNum => {
  const subItems = dsCau.filter(c => (c.cauSo || 1) === qNum)
    .sort((a, b) => String(a.y || '').localeCompare(String(b.y || '')));
  const firstSub = subItems[0];
  const nd = ndMap.get(firstSub?.noiDungId);
  const ndName = nd ? nd.ten : firstSub?.noiDungId;
  const subDesc = subItems.map(s => {
    const ndSub = ndMap.get(s.noiDungId);
    const outcomes = (s.maYCCD || []).map((code) => {
      const text = ndSub?.yccd.find((item) => item.ma === code)?.noiDung;
      return text ? `${code}: ${text}` : code;
    });
    return `ý ${s.y || 'a'}: Mức ${LEVEL_VI[s.muc] || s.muc} (YCCĐ [${outcomes.join('; ')}])`;
  }).join(', ');
  return `   - Câu ${qNum}: Bối cảnh chung cho 4 nhận định thuộc Nội dung "${ndName}". Chi tiết các ý: ${subDesc}`;
}).join('\n')}

3. PHẦN III (Tự luận - ${p4} câu):
${tlCau.map((c, i) => {
  const nd = ndMap.get(c.noiDungId);
  const ndName = nd ? nd.ten : c.noiDungId;
  const outcomes = c.maYCCD.map((code) => nd?.yccd.find((item) => item.ma === code)?.noiDung || code);
  return `   - Câu ${c.cauSo ?? i + 1}${c.y ? ` ý ${c.y} (${c.id})` : ''}: Mức ${c.muc}, Nội dung "${ndName}", YCCĐ: [${outcomes.join('; ')}], Điểm: ${c.diem}đ`;
}).join('\n')}
`;
  }

  const principlesInstruction = buildPrinciplesInstruction(subject, (config.uploadedDocs ?? []).map((d) => d.name))
    + (figures.length ? `
=== DANH MỤC HÌNH CÓ THẬT TRONG SGK ĐÃ TẢI (app đã định vị và sẽ TỰ CẮT ẢNH hình từ tệp) ===
${figureListText(figures)}
- Câu hình vẽ ("material" loại "hinh"/"so_do") CHỈ được dùng hình trong danh mục này; "figureRef" ghi ĐÚNG số hiệu (vd "${figures[0].label}"). KHÔNG dùng hình ngoài danh mục.
- Phân bổ để MỖI cụm 3 câu liên tiếp trong MỖI phần (câu 1–3, 4–6, …) có ít nhất 1 câu dùng một hình trong danh mục; một hình có thể dùng cho nhiều câu nhưng mỗi câu hỏi một khía cạnh khác nhau của hình.
- Câu nào nhắc "Hình …"/"sơ đồ" thì PHẢI có "material" hình tương ứng.
` : '')
    + (tables.length ? `
=== DANH MỤC BẢNG SỐ LIỆU CÓ THẬT TRONG SGK ĐÃ TẢI ===
${tableListText(tables)}
- Câu dùng bảng ("material" loại "bang") CHỈ dùng bảng trong danh mục này, chép ĐÚNG tiêu đề cột và số liệu; KHÔNG tự tạo bảng/số liệu.
` : figures.length ? `
=== SGK ĐÃ TẢI KHÔNG CÓ BẢNG SỐ LIỆU NÀO ===
- KHÔNG tạo câu dùng bảng số liệu ("material" loại "bang"), KHÔNG tự bịa bảng/số liệu; điều kiện "≥ 1 bảng số liệu" được miễn. Dùng hình/sơ đồ trong danh mục hình.
` : '');

  const isPrimary = config.gradeLevel === 'primary' || Number(config.grade) <= 5;
  const isVan = subject.toLowerCase().includes('văn') || subject.toLowerCase().includes('ngữ văn');

  let tierPromptRules = `
QUY CHUẨN ĐỀ THI GDPT 2018 (CV 7991):
1. Không hiển thị bất kỳ số tổng điểm nào do AI tự tính toán (Code của hệ thống sẽ kiểm soát 100% điểm số).
2. Tên chương, nội dung và YCCĐ bám sát danh mục đã cung cấp.
3. Đúng - Sai: Mỗi câu lớn có 4 nhận định a, b, c, d liên quan đến một ngữ cảnh chung.
4. Tự luận: Có barem bước giải chi tiết, mỗi dòng 0,25 điểm.
`;
  if (isPrimary) {
    tierPromptRules = `
QUY CHUẨN KHẢO THÍ TIỂU HỌC (THEO THÔNG TƯ 27/2020/TT-BGDĐT):
1. 3 MỨC ĐỘ NHẬN THỨC ĐẶC THÙ:
   - "Mức 1" (Nhận biết, nhắc lại): Nhận biết, nhắc lại, mô tả được kiến thức/kỹ năng trong tình huống quen thuộc (chiếm ~40-50%).
   - "Mức 2" (Thông hiểu, kết nối): Kết nối, sắp xếp để giải quyết tình huống tương tự (chiếm ~30-40%).
   - "Mức 3" (Vận dụng): Vận dụng vào tình huống mới hoặc liên hệ giải quyết vấn đề thực tế (chiếm ~20-30%).
2. ĐỊNH DẠNG CÂU HỎI TIỂU HỌC:
   - Trắc nghiệm 4 lựa chọn đơn giản (Phần I).
   - Tự luận viết ngắn, điền khuyết, hoặc bài toán có lời văn (Phần III).
3. ĐỘNG TỪ BẢN ĐẶC TẢ:
   - Mức 1: Đọc được, viết được, nhận biết được, tính nhẩm trực tiếp.
   - Mức 2: Thực hiện phép tính có nhớ, tóm tắt bài toán, so sánh số, điền dấu.
   - Mức 3: Giải bài toán có lời văn (2-3 bước tính), giải quyết tình huống thực tế đời sống.`;
  } else if (isVan) {
    tierPromptRules = `
QUY CHUẨN MÔN NGỮ VĂN THCS & THPT (THEO CÔNG VĂN 7991/BGDĐT-GDTrH):
1. 3 MỨC ĐỘ NHẬN THỨC: Nhận biết (40%), Thông hiểu (30%), Vận dụng (30%). TUYỆT ĐỐI KHÔNG chia "Vận dụng cao" thành cột riêng.
2. CẤU TRÚC ĐỀ MÔN NGỮ VĂN:
   - Phần I: ĐỌC HIỂU (4,0 điểm): Dùng ngữ liệu văn bản hoàn chỉnh ngoài SGK. Gồm các câu hỏi đọc hiểu mức độ Nhận biết, Thông hiểu và Vận dụng.
   - Phần II: VIẾT (6,0 điểm): Câu 1 viết đoạn văn (2,0đ) và Câu 2 viết bài văn hoàn chỉnh (4,0đ).
3. ĐỘNG TỪ CHUẨN GDPT 2018:
   - Nhận biết: Nhận biết được ngôi kể, nhân vật, thể thơ, từ ngữ, chi tiết, phương thức biểu đạt...
   - Thông hiểu: Phân tích được tác dụng biện pháp tu từ, giải thích ý nghĩa hình ảnh, thông điệp...
   - Vận dụng: Rút ra bài học, liên hệ thực tiễn, thể hiện thái độ/quan điểm bản thân.`;
  } else {
    tierPromptRules = `
QUY CHUẨN THCS & THPT (THEO CÔNG VĂN 7991/BGDĐT-GDTrH & THÔNG TƯ 22/2021/TT-BGDĐT):
1. CẤU TRÚC ĐỀ THEO MẪU 3 PHẦN CỦA GIÁO VIÊN (KHÔNG có phần Trả lời ngắn):
   - Phần I (Trắc nghiệm nhiều lựa chọn): ${p1} câu.
   - Phần II (Trắc nghiệm Đúng – Sai): ${p2} câu lớn, mỗi câu 4 ý a, b, c, d${dsRuleText ? ' (ý a Biết, ý b Hiểu, ý c và ý d Vận dụng)' : ''}.
   - Phần III (Tự luận): ${p4} câu.
   - Điểm từng câu do CODE gán theo cấu hình (tổng 10,0 điểm), AI không tự tính điểm.
2. TỶ LỆ MỨC ĐỘ NHẬN THỨC (theo bảng phân bổ đã chốt): Biết – Hiểu – Vận dụng; mỗi phần đều có câu/ý Vận dụng.
   - ĐIỀU KIỆN TIÊN QUYẾT: Mức Vận dụng MUST xuất hiện ở CẢ Trắc nghiệm LẪN Tự luận!
3. YÊU CẦU NỘI DUNG VÀ YCCĐ (NGUYÊN TẮC KHÔNG TỰ SÁNG TÁC):
   - Tên chương, đơn vị kiến thức và YCCĐ CHỈ ĐƯỢC LẤY từ thông tin/tài liệu giáo viên đã cung cấp.
   - Nếu nội dung thiếu YCCĐ, BẮT BUỘC ghi rõ nhãn "THIẾU YCCĐ – cần bổ sung", TUYỆT ĐỐI KHÔNG điền chữ chung chung suy đoán!`;
  }

  const essayGroups = groupedEssayPositions(cauList);
  const essayJsonInstruction = essayGroups.length ? `
TỰ LUẬN THEO TỪNG Ý (chỉ áp dụng part4):
- Mỗi câu lớn là một đối tượng JSON. Trường "question" chỉ ghi dữ kiện chung hoặc để trống.
- Bắt buộc dùng "essayParts": [{"positionId": "mã vị trí trong bảng", "question": "câu hỏi riêng của ý", "answer": "đáp án và hướng dẫn chấm riêng của ý"}].
- Dùng chính xác các mã sau, theo đúng thứ tự câu; mỗi mã đúng một lần. Giáo viên đã chốt điểm cho từng mã, hệ thống tự gán điểm.
${essayGroups.map(group => group.map(position => `${position.y}) ${position.id}`).join(', ')).join('\n')}
` : '';

  // Master Prompt
  const prompt = `Bạn là Chuyên gia Khảo thí và Đo lường Giáo dục hàng đầu của Bộ Giáo dục & Đào tạo Việt Nam.
${referenceContext}

Nhiệm vụ: Hãy biên soạn DUY NHẤT MỘT (01) BỘ ĐỀ KIỂM TRA GỐC (Master Exam) chuẩn mực tuân thủ tuyệt đối quy định Bộ GD&ĐT cho:
- Cấp học: ${isPrimary ? 'Tiểu học (Thông tư 27/2020)' : Number(config.grade) <= 9 ? 'THCS (Công văn 7991)' : 'THPT (Công văn 7991 & Cấu trúc 2025)'}
- Khối lớp: Lớp ${config.grade} | Môn học: ${subject}
- Bộ sách: ${config.textbook} | Thời gian: ${config.durationMinutes} phút
${isEquivalent ? 'CHÚ Ý: Chế độ TẠO ĐỀ TƯƠNG ĐƯƠNG (Đề B): Giữ nguyên ma trận nhưng thay mới 100% số liệu và ngữ cảnh.' : ''}

${principlesInstruction}

${tierPromptRules}

${questionBlueprint}
${essayJsonInstruction}

CẤU TRÚC SỐ LƯỢNG CÂU BẮT BUỘC (PHẢI KHỚP 100%) — ĐÚNG 3 PHẦN NHƯ MẪU, KHÔNG có phần Trả lời ngắn (không dùng "part3"/"short_answer"):
- Phần I (Trắc nghiệm nhiều lựa chọn, "part1"): ${p1} câu.
- Phần II (Trắc nghiệm Đúng/Sai 4 ý, "part2"): ${p2} câu.${dsRuleText ? `
${dsRuleText}` : ''}
- Phần III (Tự luận, "part4"): ${p4} câu. Giữ các ý a/b/... trong cùng câu lớn theo bảng phân bổ; thể hiện từng ý trong đề và hướng dẫn chấm.

ĐÁP ÁN – HƯỚNG DẪN CHẤM THEO MẪU (LUẬT CỨNG, app tự kiểm, thiếu là khóa xuất):
- Phần I: chỉ cần "correctAnswer" (A/B/C/D).
- Phần II: MỖI ý a, b, c, d bắt buộc có "explanation" = hướng dẫn giải thích ngắn gọn một câu (≥ ${MIN_TF_EXPLANATION_WORDS} từ) nêu vì sao ý đó ĐÚNG/SAI, khớp đúng "isCorrect".
  Ý có số liệu (nhận định hoặc câu dẫn có số kèm đơn vị/phép tính) thì "explanation" PHẢI ghi phép tính có dấu "=", thay số và kết quả kèm đơn vị, ví dụ: "W = m.g.h = 50.10.3,2 = 1600 J … v = 8 m/s".
- Phần III (Tự luận): "rubric" là các dòng chấm, MỖI dòng "point": 0.25 (đúng 0,25 điểm), số dòng = điểm câu / 0,25 (câu 1,0 điểm → 4 dòng; 1,5 điểm → 6 dòng). Tuyệt đối không có dòng 0,5 hay 1,0 điểm.
  "detail" của dòng tính toán ghi đủ công thức (ký hiệu đại lượng trước dấu "="), thay số và kết quả kèm đơn vị, ví dụ: "Wt = m.g.h = 1,2 . 10 . 5 = 60 J"; mọi công thức phải có bước thay số ngay sau (KHÔNG viết "Wt = mgh = 60 J"), dòng có 2 phép tính thì cả 2 đều thay số. Dòng lập luận ghi ngắn gọn ý cần đạt.${essayGroups.length ? `
  Với "essayParts", trường "answer" của mỗi ý viết thành các dòng "• nội dung | 0,25 điểm" (mỗi dòng một ý chấm, tổng bằng điểm ý).` : ''}

YÊU CẦU ĐỊNH DẠNG JSON (Mảng các đối tượng QuestionItem):
[
  {
    "question": "Nội dung câu hỏi rõ ràng, sư phạm, chuẩn mực...",
    "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
    "correctAnswer": "A",
    "explanation": "Lời giải chi tiết và căn cứ khoa học...",
    "level": "${isPrimary ? 'Mức 1' : 'Nhận biết'}" hoặc "${isPrimary ? 'Mức 2' : 'Thông hiểu'}" hoặc "${isPrimary ? 'Mức 3' : 'Vận dụng'}",
    "part": "part1" hoặc "part2" hoặc "part4",
    "type": "mcq_single" hoặc "true_false_group" hoặc "essay",
    "topic": "Tên chủ đề/bài học trọng tâm",
    "subItems": [
      {"id": "a", "label": "a", "statement": "...", "isCorrect": true, "explanation": "Giải thích ngắn gọn vì sao ý a đúng ..."},
      {"id": "b", "label": "b", "statement": "...", "isCorrect": false, "explanation": "W = m.g.h = 50.10.3,2 = 1600 J nên ý b sai"},
      {"id": "c", "label": "c", "statement": "...", "isCorrect": true, "explanation": "..."},
      {"id": "d", "label": "d", "statement": "...", "isCorrect": false, "explanation": "..."}
    ],
    "rubric": [
      {"step": "1", "point": 0.25, "detail": "Viết công thức / nêu ý chấm 1 ..."},
      {"step": "2", "point": 0.25, "detail": "Wt = m.g.h = 1,2 . 10 . 5 = 60 J"},
      {"step": "3", "point": 0.25, "detail": "..."},
      {"step": "4", "point": 0.25, "detail": "..."}
    ],
    "source": {"tai_lieu": "tên tệp tài liệu đã tải", "bai": "Bài ... (tên bài SGK)", "muc": "Mục ...", "tham_chieu": "Hình/Hoạt động/Thí nghiệm/Bảng ... trong SGK", "trich": "đoạn trích NGUYÊN VĂN ≥ ${MIN_QUOTE_WORDS} từ chép đúng từ tài liệu"},
    "isExtension": false,
    "context": "san_xuat" | "thi_nghiem" | "hien_tuong" | "thuc_te" | "ngu_lieu" | "ly_thuyet",
    "material": null hoặc {"type": "bang", "title": "...", "table": {"headers": ["...", "..."], "rows": [["...", "..."]]}, "sourceNote": "căn cứ: Bảng ... SGK / số liệu thí nghiệm ... SGK"}
              hoặc {"type": "do_thi", "title": "...", "chart": {"xLabel": "...", "yLabel": "...", "series": [{"name": "...", "points": [[0, 20], [2, 35]]}]}, "sourceNote": "..."}
              hoặc {"type": "hinh" | "so_do", "title": "...", "figureRef": "${figures.length ? 'Hình X.Y (đúng số hiệu trong danh mục hình)' : 'Hình ... SGK (giáo viên sẽ gắn ảnh thật)'}", "sourceNote": "..."},
    "highDifferentiation": false,
    "thinkingNote": "vì sao câu khó ở yêu cầu tư duy (bắt buộc với câu vận dụng cao)"
  }
]
`;

  requestParts.unshift({ text: prompt });

  const { data } = await fetchGeminiWithFallback(
    { contents: [{ parts: requestParts }] },
    apiKey,
    {
      temperature: 0.4,
      responseMimeType: 'application/json',
      maxOutputTokens: 65536, // Maximum output to prevent truncation
    }
  );

  const rawText = extractTextFromGeminiResponse(data);
  if (!rawText) throw new Error('AI không phản hồi nội dung đề thi.');

  const parsed = safeJsonParse(rawText);
  const questionsList = extractQuestionArray(parsed);

  if (questionsList && questionsList.length > 0) {
    return normalizeExamQuestions(questionsList).map((q) => ({ ...q, question: emphasizeCriterionWords(q.question) }));
  }

  throw new Error('Không bóc tách được mảng câu hỏi từ phản hồi AI.');
}



const KHTN_TREND = `XU HƯỚNG ĐỀ KIỂM TRA MÔN KHOA HỌC TỰ NHIÊN (bắt buộc tuân theo): tập trung khai thác sâu kĩ năng thực hành thí nghiệm và khả năng giải thích các hiện tượng tự nhiên trong đời sống; loại bỏ lối tiếp cận lí thuyết giáo điều, hàn lâm; câu hỏi mang tính ứng dụng, tích hợp hệ thống thí nghiệm trong SGK cùng hình ảnh minh họa trực quan, sắc nét; không bỏ qua phân tích đồ thị hay bảng biến thiên để bổ sung minh chứng cho lời giải thích/câu trả lời; mỗi phần bố trí 1–2 câu vận dụng cao để phân hóa sâu, bảo đảm điểm 10 là thước đo cho học sinh có tư duy vượt trội.`;

/** Đoạn prompt "SÁU NGUYÊN TẮC — LUẬT CỨNG" theo hồ sơ môn. */
export function buildPrinciplesInstruction(subject: string, docNames: string[] = []): string {
  const profile = subjectProfile(subject);
  const allowed = profile.allowed.map((c) => `"${c}" (${CONTEXT_LABELS[c]})`).join(', ');
  const required = profile.required.length
    ? `\n   - Bắt buộc có ít nhất 1 câu mỗi loại bối cảnh: ${profile.required.map((c) => `"${c}"`).join(', ')}.`
    : '';
  return `
=== SÁU NGUYÊN TẮC RA ĐỀ — LUẬT CỨNG (app sẽ tự kiểm từng câu, câu vi phạm bị khóa xuất) ===
CHỈ ĐƯỢC dùng kiến thức, hình ảnh, hoạt động, thí nghiệm, số liệu, dẫn chứng CÓ TRONG TÀI LIỆU SGK ĐÃ TẢI${docNames.length ? ` (${docNames.join('; ')})` : ''}. KHÔNG dựa trí nhớ, KHÔNG hư cấu, KHÔNG xa rời thực tế.
1. Bám sát kiến thức, hình ảnh và hoạt động học tập trong SGK; có thể MỞ RỘNG ra ngoài nhưng câu mở rộng phải đặt "isExtension": true, vẫn neo vào kiến thức SGK có trích dẫn, và không quá ${EXTENSION_MAX_RATIO * 100}% số câu/số điểm.
   - "isExtension": true CHỈ khi để trả lời đúng học sinh cần kiến thức KHÔNG có trong SGK (khái niệm, số liệu, công nghệ, quy trình ngoài sách). Câu Vận dụng đặt trong tình huống thực tế (nhà máy, xưởng, sản phẩm cụ thể…) mà đáp án suy ra được từ kiến thức SGK là câu BÁM SGK: đặt "isExtension": false. Trước khi trả kết quả, đếm số câu isExtension = true; vượt ${EXTENSION_MAX_RATIO * 100}% thì sửa các câu đó về kiến thức SGK.
   - MỖI câu bắt buộc có "source": tên tệp ("tai_lieu"), bài, mục, hình/hoạt động/thí nghiệm ("tham_chieu") và "trich" là đoạn CHÉP NGUYÊN VĂN ≥ ${MIN_QUOTE_WORDS} từ liên tiếp từ tài liệu (không diễn giải, không sửa chữ). App sẽ dò đoạn trích trong tài liệu; không tìm thấy là câu bị khóa.
2. Môn ${profile.label}: ${profile.promptGuide}
   - Ghi "context" cho mỗi câu, một trong: ${allowed}, hoặc "ly_thuyet" nếu chỉ hỏi lí thuyết.
   - MỌI câu Vận dụng và ít nhất ${CONTEXT_MIN_RATIO * 100}% số câu toàn đề phải có bối cảnh thực tế thuộc danh sách trên (không phải "ly_thuyet").${required}
3. Khai thác hình ảnh, sơ đồ, bảng dữ liệu hoặc đồ thị CÓ CĂN CỨ: ít nhất ${MIN_VISUAL_QUESTIONS} câu có "material"${profile.needsDataVisual ? ', trong đó ≥ 1 bảng số liệu ("bang") hoặc đồ thị ("do_thi") để phân tích làm minh chứng' : ''}. Mỗi "material" phải có "sourceNote" nêu căn cứ (Bảng/Hình/thí nghiệm nào trong SGK). Bảng và đồ thị: chép đúng số liệu từ tài liệu. Hình/sơ đồ: CHỈ ghi "figureRef" là tên hình có thật trong SGK (giáo viên sẽ gắn ảnh thật), TUYỆT ĐỐI không tự vẽ/tạo hình. Không viết "hình bên/bảng sau/đồ thị dưới đây" nếu câu không có "material" tương ứng.${profile.group !== 'van_su' ? ` LUẬT CỨNG: trong MỖI phần, cứ ${FIGURE_EVERY_N_QUESTIONS} câu liên tiếp (câu 1–3, 4–6, …; cụm cuối có thể ít hơn) phải có ít nhất 1 câu HÌNH VẼ ("material" loại "hinh", "so_do" hoặc "do_thi"); hình là dữ kiện học sinh phải đọc mới trả lời được (chỉ ra bộ phận/chuyển động, đọc kích thước, nhận hiện tượng…), không để trang trí và không lộ đáp án.` : ''}
4. Học sinh trung bình làm được phần cơ bản (câu Biết), học sinh khá thể hiện khả năng hiểu (câu Hiểu), học sinh giỏi có cơ hội thể hiện tư duy vận dụng: trong MỖI phần đánh dấu 1–2 câu ở vị trí mức Vận dụng là "highDifferentiation": true (vận dụng cao) và ghi "thinkingNote" nêu rõ yêu cầu tư duy (suy luận nhiều bước, phân tích số liệu, giải quyết tình huống mới).
5. Câu phân hóa khó ở YÊU CẦU TƯ DUY, không khó do diễn đạt đánh đố: không phủ định kép; từ phủ định trong lệnh hỏi phải viết HOA (KHÔNG, SAI); câu dẫn ngắn gọn (Phần I ≤ 100 từ, số liệu dài đưa vào bảng); không dùng phương án "tất cả các đáp án trên", "không có đáp án nào đúng", "cả A và B"; 4 phương án không trùng nhau.
6. Không trùng lặp kiến thức: mỗi câu hỏi một khía cạnh khác nhau, các câu cùng YCCĐ phải khác tình huống; mức nhận thức của từng câu phải ĐÚNG mức ghi trong bảng phân bổ (một chuyên gia độc lập sẽ chấm lại mức từng câu).
${profile.group === 'khtn' ? `\n${KHTN_TREND}\n` : ''}`;
}

function extractQuestionArray(parsed: unknown): QuestionItem[] | null {
  if (!parsed) return null;
  if (Array.isArray(parsed) && parsed.length > 0) {
    return parsed as QuestionItem[];
  }
  if (typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const candidateKeys = [
      'questions',
      'items',
      'data',
      'exam',
      'results',
      'content',
      'questionList',
      'list',
      'cauHoi',
      'deThi',
      'cau_hoi',
    ];
    for (const key of candidateKeys) {
      if (Array.isArray(obj[key]) && (obj[key] as unknown[]).length > 0) {
        return obj[key] as QuestionItem[];
      }
    }
    for (const val of Object.values(obj)) {
      if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'object') {
        return val as QuestionItem[];
      }
    }
  }
  return null;
}

export function applyScoringRules(
  questions: QuestionItem[],
  config: ExamConfig,
  cauList?: CauItem[],
  luat?: LuatConfig
): void {
  const targetTotal = config.totalScore || 10;
  if (questions.length === 0) return;

  const isPrimary = config.gradeLevel === 'primary' || Number(config.grade) <= 5;

  if (isPrimary) {
    // Primary School (TT 27/2020): Balanced between TN (MCQ) and TL (Essay/Short answers)
    const mcqQuestions = questions.filter((q) => q.part === 'part1' || q.type === 'mcq_single');
    const essayQuestions = questions.filter((q) => q.part !== 'part1' && q.type !== 'mcq_single');

    const tnRatio = (config.cognitiveDist?.['Mức 1'] ?? 50) >= 50 ? 0.5 : 0.4;
    const tnTotalTarget = Math.round(targetTotal * tnRatio * 10) / 10;
    const tlTotalTarget = targetTotal - tnTotalTarget;

    if (mcqQuestions.length > 0) {
      const perMcq = Number((tnTotalTarget / mcqQuestions.length).toFixed(2));
      mcqQuestions.forEach((q) => (q.score = perMcq));
    }

    if (essayQuestions.length > 0) {
      const perEssay = Number((tlTotalTarget / essayQuestions.length).toFixed(2));
      essayQuestions.forEach((q) => {
        q.score = perEssay;
      });
    }
  } else {
    // Secondary & High School (CV 7991):
    const part1 = questions.filter((q) => q.part === 'part1');
    const part2 = questions.filter((q) => q.part === 'part2');
    const part3 = questions.filter((q) => q.part === 'part3');
    const part4 = questions.filter((q) => q.part === 'part4');

    const nlcP = luat?.nlcPrice ?? 0.25;
    const dsP = (luat?.dsPricePerSub ?? 0.25) * (luat?.dsSubItems ?? 4);
    const tlnP = luat?.tlnPrice ?? 0.5;

    part1.forEach((q) => (q.score = nlcP));
    part2.forEach((q) => (q.score = dsP));
    part3.forEach((q) => (q.score = tlnP));

    const allocated =
      part1.reduce((s, q) => s + q.score, 0) +
      part2.reduce((s, q) => s + q.score, 0) +
      part3.reduce((s, q) => s + q.score, 0);

    if (part4.length > 0) {
      const remaining = Math.max(0, targetTotal - allocated);
      const perEssay = Number((remaining / part4.length).toFixed(2));
      part4.forEach((q) => {
        q.score = perEssay;
      });
    } else {
      const currentSum = questions.reduce((s, q) => s + (q.score || 0), 0);
      if (currentSum > 0) {
        questions.forEach((q) => {
          q.score = Number(((q.score / currentSum) * targetTotal).toFixed(2));
        });
      }
    }
  }

  const sum = Number(questions.reduce((s, q) => s + (q.score || 0), 0).toFixed(2));
  const diff = Number((targetTotal - sum).toFixed(2));
  if (diff !== 0 && questions.length > 0) {
    questions[questions.length - 1].score = Number(
      (questions[questions.length - 1].score + diff).toFixed(2)
    );
  }
  questions.filter((q) => q.part === 'part4' || q.type === 'essay' || (isPrimary && q.part !== 'part1'))
    .forEach(balanceRubric);
}

function delay(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

export function ensureExactQuestionCount(
  questions: QuestionItem[],
  config: ExamConfig,
  cauList?: CauItem[],
  chuDeList?: ChuDeItem[],
  luat?: LuatConfig
): QuestionItem[] {
  const p1 = cauList && cauList.length > 0 ? cauList.filter(c => c.dang === 'NLC').length : (luat?.nlcCount ?? config.sectionCounts.part1 ?? 12);
  const p2 = cauList && cauList.length > 0 ? new Set(cauList.filter(c => c.dang === 'DS').map(c => c.cauSo || 1)).size : (luat?.dsCount ?? config.sectionCounts.part2 ?? 4);
  const p3 = cauList && cauList.length > 0 ? cauList.filter(c => c.dang === 'TLN').length : (luat?.tlnCount ?? config.sectionCounts.part3 ?? 0);
  const p4 = cauList && cauList.length > 0 ? new Set(cauList.filter(c => c.dang === 'TL').map(c => c.cauSo || 1)).size : (luat?.tlCount ?? config.sectionCounts.part4 ?? 3);

  // 1. Strictly normalize part and type for all input questions
  const normalized = (Array.isArray(questions) ? questions : [])
    .filter(q => q && (safeString(q.question).trim().length > 1 || (q.part === 'part4' && q.essayParts?.length)))
    .map((q, idx) => {
    let part = q.part;
    let type = q.type;

    if (!part || !['part1', 'part2', 'part3', 'part4'].includes(part)) {
      if (type === 'mcq_single' || (q.options && q.options.length >= 2)) {
        part = 'part1';
      } else if (type === 'true_false_group' || (q.subItems && q.subItems.length > 0)) {
        part = 'part2';
      } else if (type === 'short_answer') {
        part = 'part3';
      } else if (type === 'essay') {
        part = 'part4';
      } else {
        part = 'part1';
      }
    }

    if (part === 'part1') type = 'mcq_single';
    if (part === 'part2') type = 'true_false_group';
    if (part === 'part3') type = 'short_answer';
    if (part === 'part4') type = 'essay';

    return {
      ...q,
      part,
      type,
      id: q.id || `q_${Date.now()}_${idx}`,
    };
  });

  const part1 = normalized.filter((q) => q.part === 'part1');
  const part2 = normalized.filter((q) => q.part === 'part2');
  const part3 = normalized.filter((q) => q.part === 'part3');
  const part4 = normalized.filter((q) => q.part === 'part4');

  // Không bịa câu đệm: thiếu câu so với cấu trúc → báo lỗi để giáo viên tạo lại (thừa câu thì cắt bớt như cũ)
  const parts = [
    { questions: part1, expected: p1, label: 'nhiều lựa chọn' },
    { questions: part2, expected: p2, label: 'Đúng–Sai' },
    { questions: part3, expected: p3, label: 'trả lời ngắn' },
    { questions: part4, expected: p4, label: 'tự luận' },
  ];
  const mismatch = parts.filter((part) => part.questions.length < part.expected);
  if (mismatch.length) {
    throw new Error(`Đề chưa đúng cấu trúc: ${mismatch.map((part) =>
      `phần ${part.label} cần ${part.expected} câu, nhận được ${part.questions.length}`).join('; ')}. Hãy tạo lại đề (app không tự bịa câu bù).`);
  }

  // Trim excesses if any to match exact section count
  const finalPart1 = part1.slice(0, p1);
  const finalPart2 = part2.slice(0, p2);
  const finalPart3 = part3.slice(0, p3);
  const finalPart4 = part4.slice(0, p4);

  const result = [...finalPart1, ...finalPart2, ...finalPart3, ...finalPart4];
  applyScoringRules(result, config, cauList, luat);
  return result;
}

/** Một giải thích AI viết bù cho đúng một ý (theo id câu + id ý); kèm nhận định/đáp án lúc gửi để đối chiếu. */
export interface TfExplanationPatch {
  questionId: string;
  subId: string;
  statement: string;
  isCorrect: boolean;
  explanation: string;
}

/**
 * Gộp giải thích AI vào bản câu MỚI NHẤT (không ghi đè cả câu bằng bản chụp cũ): chỉ điền vào ý còn đúng id,
 * nhận định và đáp án như lúc gửi, và ý đó vẫn đang thiếu/chưa đạt giải thích (giáo viên sửa trong lúc chờ thì giữ bản giáo viên).
 */
export function mergeTfExplanationPatches(questions: QuestionItem[], patches: TfExplanationPatch[]): { questions: QuestionItem[]; applied: number } {
  let applied = 0;
  const next = questions.map((q) => {
    const mine = patches.filter((p) => p.questionId === q.id);
    if (!mine.length || !q.subItems?.length) return q;
    const stem = [q.passage, q.question].filter(Boolean).join('\n');
    let changed = false;
    const subItems = q.subItems.map((sub, i) => {
      const patch = mine.find((p) => p.subId === (sub.id || sub.label || 'abcd'[i]));
      if (!patch || sub.statement !== patch.statement || sub.isCorrect !== patch.isCorrect || !tfExplanationIssue(stem, sub)) return sub;
      changed = true;
      applied++;
      return { ...sub, explanation: patch.explanation };
    });
    return changed ? { ...q, subItems } : q;
  });
  return { questions: next, applied };
}

export interface TfExplanationFillResult {
  /** Giải thích hợp lệ theo từng ý; gộp vào state mới nhất bằng mergeTfExplanationPatches. */
  patches: TfExplanationPatch[];
  filled: number;
  /** Ý AI trả lệch đúng/sai hoặc giải thích vẫn chưa đạt → bỏ, giữ nguyên để giáo viên tự viết. */
  rejected: number;
}

/**
 * AI viết bù "Hướng dẫn giải thích ngắn gọn" cho các ý Đúng/Sai còn thiếu.
 * Chỉ gửi các ý thiếu; KHÔNG đổi isCorrect hay statement. Kết quả AI có isCorrect lệch đáp án đã chốt thì bỏ.
 */
export async function fillMissingTrueFalseExplanations(
  questions: QuestionItem[],
  subject: string,
  apiKey?: string,
): Promise<TfExplanationFillResult> {
  const targets = questions.flatMap((q) => {
    const stem = [q.passage, q.question].filter(Boolean).join('\n');
    return tfExplanationIssues(q)
      .filter((issue) => typeof q.subItems?.[issue.index]?.isCorrect === 'boolean')
      .map((issue) => {
        const sub = q.subItems![issue.index];
        return {
          questionId: q.id,
          label: sub.label || 'abcd'[issue.index],
          stem,
          statement: sub.statement,
          isCorrect: sub.isCorrect as boolean,
          needsCalculation: tfItemNeedsCalculation(stem, sub.statement),
        };
      });
  });
  if (!targets.length) return { patches: [], filled: 0, rejected: 0 };
  const activeApiKey = resolveApiKey(apiKey);
  if (!activeApiKey) throw new Error('Chưa có Gemini API Key. Bấm "Cấu hình API Key" trên thanh Header.');

  const prompt = `Bạn là giáo viên môn ${subject}. Viết "Hướng dẫn giải thích ngắn gọn" cho từng ý Đúng/Sai dưới đây, theo mẫu đáp án của Bộ GD&ĐT.
LUẬT:
- Mỗi ý một câu giải thích (≥ ${MIN_TF_EXPLANATION_WORDS} từ) nêu vì sao ý đó ĐÚNG hoặc SAI. ĐÁP ÁN ĐÃ CHỐT, TUYỆT ĐỐI không đổi: giải thích phải khớp "isCorrect" đã cho.
- Ý có "needsCalculation": true bắt buộc ghi phép tính có dấu "=", thay số và kết quả kèm đơn vị, ví dụ "W = m.g.h = 50.10.3,2 = 1600 J".
- Không sửa nội dung nhận định, không thêm ý mới.
Trả về JSON mảng: [{"questionId": "...", "label": "a", "isCorrect": true, "explanation": "..."}] đúng thứ tự và đủ ${targets.length} ý.
DANH SÁCH Ý:
${JSON.stringify(targets, null, 1)}`;

  const { data } = await fetchGeminiWithFallback(
    { contents: [{ parts: [{ text: prompt }] }] },
    activeApiKey,
    { temperature: 0.2, responseMimeType: 'application/json', maxOutputTokens: 8192 },
  );
  const parsed = safeJsonParse(extractTextFromGeminiResponse(data) || '[]');
  const answers: Array<Record<string, unknown>> = Array.isArray(parsed)
    ? parsed as Array<Record<string, unknown>>
    : (extractQuestionArray(parsed) as unknown as Array<Record<string, unknown>> | null) ?? [];

  let filled = 0;
  let rejected = 0;
  const patches: TfExplanationPatch[] = [];
  for (const q of questions) {
    const mine = targets.filter((t) => t.questionId === q.id);
    if (!mine.length) continue;
    const stem = [q.passage, q.question].filter(Boolean).join('\n');
    (q.subItems ?? []).forEach((sub, i) => {
      const label = sub.label || 'abcd'[i];
      if (!mine.some((t) => t.label === label)) return;
      const reply = answers.find((a) => String(a?.questionId ?? '') === q.id && String(a?.label ?? '').trim().toLowerCase() === label);
      const explanation = safeString(reply?.explanation).trim();
      // Lệch đúng/sai so với đáp án đã chốt, hoặc vẫn chưa đạt luật giải thích → bỏ
      if (!reply || reply.isCorrect !== sub.isCorrect || tfExplanationIssue(stem, { statement: sub.statement, explanation })) {
        rejected++;
        return;
      }
      filled++;
      patches.push({ questionId: q.id, subId: sub.id || label, statement: sub.statement, isCorrect: sub.isCorrect as boolean, explanation });
    });
  }
  return { patches, filled, rejected };
}
