import {
  ExamConfig,
  GradeLevel,
  ChuDeItem,
  NoiDungItem,
  YccdItem,
  CognitiveLevel,
} from '../types/exam';
import {
  fetchGeminiWithFallback,
  extractTextFromGeminiResponse,
  tryRepairJson,
} from '../utils/geminiModels';
import { safeString } from '../utils/dataNormalizer';
import { isFiller } from '../utils/lessons';
import { translateErrorToVietnamese } from './aiGenerator';
import { docParts } from './docParts';
import {
  inferSubjectAndTextbook,
  normalizeSubject,
  normalizeTextbook,
} from '../utils/subjectInference';

export interface StructuredExtractionResult {
  cap: GradeLevel;
  khoi: string;
  mon: string;
  textbook: string;
  chuDeList: ChuDeItem[];
  rawTopicsStr: string;
  rawOutcomesStr: string;
  readingPassageStr: string;
}

/**
 * Action Verb Table for automatic `mucToiDa` suggestion:
 * - Biết: kể tên, nêu, nhận biết, liệt kê, gọi tên, trình bày, chỉ ra...
 * - Hiểu: giải thích, mô tả, so sánh, phân biệt, tóm tắt, minh họa, phân loại...
 * - Vận dụng: vận dụng, tính toán, đề xuất, phân tích, thiết kế, giải quyết, đánh giá, tối ưu hóa...
 */
export function inferMucToiDaFromVerb(verb: string, text: string): CognitiveLevel {
  const combined = (safeString(verb) + ' ' + safeString(text)).toLowerCase();

  const vdVerbs = ['vận dụng', 'tính toán', 'đề xuất', 'phân tích', 'thiết kế', 'giải quyết', 'đánh giá', 'tối ưu', 'mô hình', 'sáng tạo'];
  const hieuVerbs = ['giải thích', 'mô tả', 'so sánh', 'phân biệt', 'tóm tắt', 'minh họa', 'phân loại', 'suy luận', 'trình bày'];

  for (const v of vdVerbs) {
    if (combined.includes(v)) return 'VanDung';
  }
  for (const v of hieuVerbs) {
    if (combined.includes(v)) return 'Hieu';
  }

  return 'Biet';
}

/**
 * Đổi kết quả AI đọc tài liệu thành danh sách bài. Chỉ nhận yêu cầu cần đạt AI trích được:
 * thiếu mức nào thì để trống mức đó, không đọc được bài nào thì trả danh sách rỗng.
 */
export function topicsFromAi(root: any): ChuDeItem[] {
  const clean = (v: unknown) => safeString(v).replace(/\[\?\]\s*/g, '').trim();
  const list = (v: unknown): any[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  let unitNo = 0;
  return list(root?.chuDe).map((cd, i) => ({
    id: `CD${i + 1}`,
    ten: clean(cd.ten) || `Chủ đề ${i + 1}`,
    noiDung: list(cd.noiDung).filter((nd) => clean(nd.ten)).map((nd): NoiDungItem => {
      const id = `ND${++unitNo}`;
      const yccd = (Array.isArray(nd.yccd) ? nd.yccd : [])
        .map((y: any) => ({ text: clean(typeof y === 'object' ? y?.noiDung ?? y?.text : y), muc: clean(y?.muc), verb: clean(y?.dongTu), nangLuc: y?.nangLuc }))
        .filter((y: { text: string }) => y.text && !isFiller(y.text))
        .map((y: any, k: number): YccdItem => ({
          ma: `${id}.${k + 1}`,
          noiDung: y.text,
          dongTu: y.verb || y.text.split(' ')[0],
          mucToiDa: /vận dụng/i.test(y.muc) ? 'VanDung' : /hiểu/i.test(y.muc) ? 'Hieu' : /biết/i.test(y.muc) ? 'Biet' : inferMucToiDaFromVerb(y.verb, y.text),
          ...(y.nangLuc ? { nangLuc: y.nangLuc } : {}),
        }));
      return { id, ten: clean(nd.ten), trongSo: Number(nd.trongSo) || 1, yccd };
    }),
  })).filter((cd) => cd.noiDung.length);
}

export async function extractStructuredContentFromDocs(
  docs: Array<{ id: string; name: string; content: string; size: number; mimeType?: string }>,
  config: Partial<ExamConfig>,
  apiKey?: string,
  onProgress?: (msg: string) => void
): Promise<StructuredExtractionResult> {
  const cleanKey = (k?: string) => {
    if (!k) return '';
    const trimmed = k.trim();
    if (trimmed === 'undefined' || trimmed === 'null' || trimmed === '""') return '';
    return trimmed;
  };

  const userKey =
    cleanKey(apiKey) ||
    cleanKey(localStorage.getItem('exam_ai_gemini_key_v2') || '') ||
    cleanKey(localStorage.getItem('exam_ai_gemini_key') || '') ||
    cleanKey(localStorage.getItem('gemini_api_key') || '');

  const envKey =
    cleanKey(import.meta.env.VITE_GEMINI_API_KEY as string) ||
    (typeof process !== 'undefined'
      ? cleanKey(process.env?.GEMINI_API_KEY) || cleanKey(process.env?.VITE_GEMINI_API_KEY)
      : '');

  const activeApiKey = userKey || envKey;

  if (!activeApiKey) {
    throw new Error(
      'Chưa có mã Gemini API Key. Bấm “Cấu hình AI” ở đầu trang để dán mã.'
    );
  }

  // Kết hợp nội dung và tên file để suy luận nền tảng bằng heuristic
  const combinedDocText = docs.map((d) => d.content || '').join('\n\n');
  const combinedFileNames = docs.map((d) => d.name).join(' ');
  const heuristic = inferSubjectAndTextbook(combinedDocText, combinedFileNames);

  const promptText = `
Bạn là chuyên gia Khảo thí và Chương trình Giáo dục Phổ thông (GDPT) 2018 Việt Nam.
NHIỆM VỤ ĐẶC BIỆT: Phân tích toàn diện tài liệu được nạp vào để:
1. TỰ ĐỘNG SUY LUẬN VÀ NHẬN DIỆN MÔN HỌC ("mon"):
   BẮT BUỘC đọc kỹ các thuật ngữ, công thức, bài học, văn bản trong tài liệu để suy ra môn học chính xác.
   CHỌN CHUẨN XÁC 1 TRONG CÁC MÔN SAU:
   - "Toán học": nếu có đạo hàm, tích phân, lượng giác, tọa độ, véc tơ, phương trình, hàm số, hình học, số học...
   - "Vật lý": nếu có dao động điều hòa, con lắc, sóng cơ, sóng ánh sáng, điện từ, dòng điện xoay chiều, cơ năng...
   - "Hóa học": nếu có cân bằng hóa học, este, lipit, amino acid, kim loại, phản ứng, electron, dung dịch, pH...
   - "Sinh học": nếu có tế bào, ADN, ARN, di truyền, biến dị, nhiễm sắc thể, đột biến, quang hợp, sinh thái...
   - "Khoa học tự nhiên": nếu là môn tích hợp KHTN THCS (Lớp 6, 7, 8, 9) gồm lí, hóa, sinh.
   - "Ngữ văn": nếu có tác phẩm văn học, tác giả, bài thơ, truyện ngắn, đoạn trích, biện pháp tu từ, nghị luận...
   - "Tiếng Anh": nếu tài liệu bằng tiếng Anh (vocabulary, grammar, reading comprehension, pronunciation...).
   - "Lịch sử": nếu có chiến dịch, phong trào cách mạng, kháng chiến, triều đại, hiệp định, mốc lịch sử...
   - "Địa lý": nếu có khí hậu, địa hình, sông ngòi, atlat, dân số, các ngành và vùng kinh tế...
   - "Lịch sử & Địa lý": nếu là môn tích hợp Lịch sử và Địa lí THCS (Lớp 6, 7, 8, 9).
   - "Tin học": nếu có lập trình, thuật toán, Python, Pascal, cơ sở dữ liệu, mạng máy tính, bảng tính Excel...
   - "Giáo dục Kinh tế & Pháp luật": nếu có kinh tế thị trường, cung cầu, pháp luật, hiến pháp, doanh nghiệp...
   - "Giáo dục công dân": nếu là môn GDCD THCS.
   - "Công nghệ": nếu có cơ khí chế tạo, công nghệ điện, trồng trọt, chăn nuôi, bản vẽ kỹ thuật...
   TUYỆT ĐỐI KHÔNG mặc định là Toán học nếu nội dung rõ ràng thuộc môn học khác!

2. TỰ ĐỘNG NHẬN DIỆN BỘ SÁCH GIÁO KHOA ("textbook"):
   CHỌN CHUẨN XÁC 1 TRONG CÁC BỘ SÁCH SAU:
   - "Kết nối tri thức với cuộc sống": nếu có cụm từ Kết nối tri thức, KNTT, NXB Giáo dục Việt Nam...
   - "Cánh diều": nếu có Cánh diều, VEPIC...
   - "Chân trời sáng tạo": nếu có Chân trời sáng tạo, CTST...
   - "Tự do / Chung các bộ sách": nếu không xác định được bộ sách cụ thể.

3. TỰ ĐỘNG NHẬN DIỆN KHỐI LỚP ("khoi") VÀ CẤP HỌC ("cap"):
   - "khoi": '6', '7', '8', '9', '10', '11', '12' (dựa trên tên file, tiêu đề hoặc nội dung bài học).
   - "cap": 'THPT' (khối 10-12) hoặc 'THCS' (khối 6-9).

4. TRÍCH CHỦ ĐỀ, BÀI VÀ YÊU CẦU CẦN ĐẠT CÓ THẬT TRONG TÀI LIỆU:
   - Đọc hết mọi trang, kể cả trang là ảnh chụp. Tên bài giữ nguyên văn (VD: "Bài 11. Quá trình sản xuất cơ khí").
   - Yêu cầu cần đạt CHỈ lấy từ tài liệu: khung "Học xong bài này, em sẽ", "Yêu cầu cần đạt", "Mục tiêu" ở đầu bài, hoặc bản kế hoạch, ma trận, chương trình giáo viên nạp vào. Chép nguyên văn, mỗi yêu cầu một mục; một câu gồm nhiều yêu cầu thì tách ra.
   - "muc" là mức cao nhất mà động từ của yêu cầu đó cho phép hỏi: "Biết", "Hiểu" hoặc "Vận dụng".
   - TUYỆT ĐỐI KHÔNG tự viết thêm yêu cầu cho đủ ba mức. Bài nào thiếu mức nào thì cứ để thiếu; bài nào tài liệu không ghi yêu cầu cần đạt thì để "yccd": []. Giáo viên sẽ tự bổ sung.

THÔNG TIN TÀI LIỆU NẠP VÀO:
- App đoán sơ bộ bằng chữ trong tệp (có thể sai, tài liệu là căn cứ cuối cùng): ${[heuristic.subject && `Môn ${heuristic.subject}`, heuristic.textbook && `Bộ sách ${heuristic.textbook}`, heuristic.grade && `Lớp ${heuristic.grade}`].filter(Boolean).join(', ') || 'chưa đoán được'}
- Tài liệu: gửi kèm bên dưới (${docs.length} tệp).

RÀNG BUỘC NGHIÊM NGẶT SCHEMA JSON:
TRẢ VỀ DUY NHẤT MỘT JSON OBJECT CÓ CẤU TRÚC:
{
  "cap": "THPT" | "THCS",
  "khoi": "12",
  "mon": "Tên môn học chuẩn trong danh sách trên",
  "textbook": "Tên bộ sách chuẩn trong danh sách trên",
  "chuDe": [
    {
      "id": "CD1",
      "ten": "Tên Chủ đề / Chương 1",
      "noiDung": [
        {
          "id": "ND1",
          "ten": "Tên Bài học / đơn vị kiến thức 1",
          "trongSo": 1,
          "yccd": [
            { "noiDung": "nguyên văn yêu cầu trong tài liệu", "muc": "Biết" | "Hiểu" | "Vận dụng", "dongTu": "động từ chính" }
          ]
        }
      ]
    }
  ]
}
`;

  onProgress?.('Đang gửi yêu cầu trích xuất cấu trúc chuẩn sang Gemini AI...');

  let rootObj: any;
  try {
    const { data } = await fetchGeminiWithFallback(
      { contents: [{ parts: [{ text: promptText }, ...(await docParts(docs))] }] },
      activeApiKey,
      { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 32768 }
    );
    rootObj = tryRepairJson(extractTextFromGeminiResponse(data));
  } catch (error) {
    throw new Error(translateErrorToVietnamese(error instanceof Error ? error.message : String(error)));
  }
  if (Array.isArray(rootObj)) rootObj = rootObj.find((item) => item?.chuDe) ?? { chuDe: rootObj };
  const chuDeList = topicsFromAi(rootObj);
  if (!chuDeList.length) {
    throw new Error('AI chưa đọc được bài học nào trong tài liệu. App không tự điền thay. Hãy bấm phân tích lại, hoặc nhập tên bài và yêu cầu cần đạt bằng tay.');
  }
  const units = chuDeList.flatMap((cd) => cd.noiDung);

  return {
    cap: (rootObj?.cap as GradeLevel) || (config.gradeLevel as GradeLevel) || 'THPT',
    khoi: String(rootObj?.khoi || heuristic.grade || config.grade || '12'),
    mon: normalizeSubject(rootObj?.mon || heuristic.subject || config.subject),
    textbook: normalizeTextbook(rootObj?.textbook || heuristic.textbook || config.textbook),
    chuDeList,
    rawTopicsStr: units.map((nd) => nd.ten).join('\n'),
    rawOutcomesStr: units.flatMap((nd) => nd.yccd.map((y) => `[${nd.ten}] ${y.ma}: ${y.noiDung}`)).join('\n'),
    readingPassageStr: docs.map((d) => d.content || '').join('\n\n'),
  };
}
