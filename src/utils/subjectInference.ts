/** Đoán môn, bộ sách, khối lớp từ tài liệu bằng chữ (không dùng AI). */

export const STANDARD_SUBJECTS = [
  'Toán học',
  'Ngữ văn',
  'Tiếng Anh',
  'Khoa học tự nhiên',
  'Lịch sử & Địa lý',
  'Vật lý',
  'Hóa học',
  'Sinh học',
  'Lịch sử',
  'Địa lý',
  'Tin học',
  'Giáo dục công dân',
  'Giáo dục Kinh tế & Pháp luật',
  'Công nghệ',
] as const;

export const STANDARD_TEXTBOOKS = [
  'Kết nối tri thức với cuộc sống',
  'Cánh diều',
  'Chân trời sáng tạo',
  'Tự do / Chung các bộ sách',
] as const;

export interface InferredExamMeta {
  subject?: string;            // không có: chưa đoán được, giữ môn đang chọn
  textbook?: string;
  grade?: string;
}

/**
 * Chuẩn hóa tên môn học về danh sách chuẩn của hệ thống
 */
export function normalizeSubject(raw?: string): string {
  if (!raw) return 'Toán học';
  const clean = raw.trim().toLowerCase();

  if (clean.includes('toán') || clean === 'math' || clean === 'mathematics') {
    return 'Toán học';
  }
  if (clean.includes('văn') || clean.includes('ngữ văn') || clean === 'literature') {
    return 'Ngữ văn';
  }
  if (clean.includes('tiếng anh') || clean.includes('ngoại ngữ') || clean === 'english' || clean === 'anh') {
    return 'Tiếng Anh';
  }
  if (clean.includes('khtn') || clean.includes('khoa học tự nhiên') || clean.includes('khoa học tn')) {
    return 'Khoa học tự nhiên';
  }
  if (clean.includes('sử & địa') || clean.includes('lịch sử và địa') || clean.includes('lịch sử & địa')) {
    return 'Lịch sử & Địa lý';
  }
  if (clean.includes('vật lý') || clean.includes('vật lí') || clean === 'physics') {
    return 'Vật lý';
  }
  if (clean.includes('hóa học') || clean.includes('hoá học') || clean === 'hóa' || clean === 'hoá' || clean === 'chemistry') {
    return 'Hóa học';
  }
  if (clean.includes('sinh học') || clean === 'sinh' || clean === 'biology') {
    return 'Sinh học';
  }
  if (clean.includes('lịch sử') || clean === 'sử' || clean === 'history') {
    return 'Lịch sử';
  }
  if (clean.includes('địa lý') || clean.includes('địa lí') || clean === 'địa' || clean === 'geography') {
    return 'Địa lý';
  }
  if (clean.includes('tin học') || clean.includes('tin') || clean === 'computer science' || clean === 'it') {
    return 'Tin học';
  }
  if (clean.includes('kinh tế') || clean.includes('pháp luật') || clean.includes('ktpl') || clean.includes('gdkt')) {
    return 'Giáo dục Kinh tế & Pháp luật';
  }
  if (clean.includes('công dân') || clean.includes('gdcd')) {
    return 'Giáo dục công dân';
  }
  if (clean.includes('công nghệ') || clean === 'technology') {
    return 'Công nghệ';
  }

  // Khớp gần đúng trong danh sách
  for (const s of STANDARD_SUBJECTS) {
    if (clean.includes(s.toLowerCase())) return s;
  }

  return raw;
}

/**
 * Chuẩn hóa tên bộ sách
 */
export function normalizeTextbook(raw?: string): string {
  if (!raw) return 'Kết nối tri thức với cuộc sống';
  const clean = raw.trim().toLowerCase();

  if (clean.includes('kết nối') || clean.includes('kntt') || clean.includes('tri thức với cuộc sống')) {
    return 'Kết nối tri thức với cuộc sống';
  }
  if (clean.includes('cánh diều') || clean.includes('canh dieu')) {
    return 'Cánh diều';
  }
  if (clean.includes('chân trời') || clean.includes('ctst') || clean.includes('sáng tạo')) {
    return 'Chân trời sáng tạo';
  }
  if (clean.includes('tự do') || clean.includes('chung') || clean.includes('tổng hợp')) {
    return 'Tự do / Chung các bộ sách';
  }

  for (const tb of STANDARD_TEXTBOOKS) {
    if (clean.includes(tb.toLowerCase())) return tb;
  }

  return 'Kết nối tri thức với cuộc sống';
}

/* Mỗi môn: cách ghi tên môn (có dấu, dùng cho nội dung) và cách ghi không dấu (dùng cho tên tệp). Môn ghép đứng trước môn lẻ. */
const NAMES: Array<[subject: string, text: string, file: string]> = [
  ['Khoa học tự nhiên', 'khoa học tự nhiên|khtn', 'khoa hoc tu nhien|khtn'],
  ['Lịch sử & Địa lý', 'lịch sử\\s*(?:và|&)\\s*địa lí', 'lich su (?:va )?dia l[iy]'],
  ['Giáo dục Kinh tế & Pháp luật', '(?:giáo dục )?kinh tế\\s*(?:và|&)\\s*pháp luật|gdkt\\s*&?\\s*pl|ktpl', '(?:giao duc )?kinh te (?:va )?phap luat|gdktpl|gdkt pl|ktpl'],
  ['Giáo dục công dân', 'giáo dục công dân|gdcd', 'giao duc cong dan|gdcd'],
  ['Công nghệ', 'công nghệ', 'cong nghe'],
  ['Toán học', 'toán(?: học)?', 'toan(?: hoc)?'],
  ['Ngữ văn', 'ngữ văn', 'ngu van'],
  ['Tiếng Anh', 'tiếng anh|english', 'tieng anh|english'],
  ['Vật lý', 'vật lí', 'vat l[iy]'],
  ['Hóa học', 'hóa học', 'hoa hoc'],
  ['Sinh học', 'sinh học', 'sinh hoc'],
  ['Lịch sử', 'lịch sử', 'lich su'],
  ['Địa lý', 'địa lí', 'dia l[iy]'],
  ['Tin học', 'tin học', 'tin hoc'],
];

/* Thuật ngữ riêng của từng môn. Không để chữ thường gặp ở môn khác (biến, hàm, gen, sắt, so sánh, bản đồ...). */
const TERMS: Record<string, string[]> = {
  'Toán học': ['đạo hàm', 'tích phân', 'nguyên hàm', 'lượng giác', 'vectơ', 'xác suất', 'số phức', 'bất đẳng thức', 'hàm số', 'tiệm cận', 'cực trị',
    'đồng biến', 'nghịch biến', 'cấp số cộng', 'cấp số nhân', 'logarit', 'lũy thừa', 'tứ diện', 'hình chóp', 'khối lăng trụ', 'mặt cầu', 'nhị thức newton', 'phương trình bậc'],
  'Ngữ văn': ['tác phẩm', 'đoạn trích', 'nghị luận xã hội', 'nghị luận văn học', 'biện pháp tu từ', 'ẩn dụ', 'hoán dụ', 'điệp từ', 'thể thơ', 'nhan đề',
    'truyện ngắn', 'tiểu thuyết', 'thơ lục bát', 'tùy bút', 'truyện thơ', 'nhân vật trữ tình'],
  'Tiếng Anh': ['vocabulary', 'grammar', 'pronunciation', 'reading passage', 'choose the correct', 'present perfect', 'past continuous', 'conditional sentence',
    'passive voice', 'reported speech', 'relative clause', 'synonym', 'antonym', 'fill in the blank'],
  'Vật lý': ['dao động điều hòa', 'con lắc lò xo', 'con lắc đơn', 'sóng cơ', 'sóng âm', 'giao thoa sóng', 'dòng điện xoay chiều', 'điện trường', 'từ trường',
    'cảm ứng điện từ', 'thấu kính', 'động năng', 'thế năng', 'cơ năng', 'định luật newton', 'lực lorentz', 'tần số góc', 'quang phổ'],
  'Hóa học': ['cân bằng hóa học', 'phản ứng thuận nghịch', 'hằng số cân bằng', 'este', 'ester', 'lipit', 'lipid', 'cacbohiđrat', 'carbohydrate', 'glucozơ', 'glucose',
    'amino axit', 'amino acid', 'peptit', 'peptide', 'polime', 'polymer', 'kim loại kiềm', 'oxi hóa khử', 'cấu hình electron', 'bảng tuần hoàn', 'ancol', 'alcohol',
    'anđehit', 'aldehyde', 'axit cacboxylic', 'carboxylic acid', 'dung dịch đệm'],
  'Sinh học': ['adn', 'arn', 'dna', 'rna', 'nhiễm sắc thể', 'đột biến gen', 'nguyên phân', 'giảm phân', 'thụ tinh', 'di truyền', 'menđen', 'quần thể', 'quần xã',
    'hệ sinh thái', 'chuỗi thức ăn', 'lưới thức ăn', 'tiến hóa', 'quang hợp', 'hô hấp tế bào', 'chọn lọc tự nhiên'],
  'Khoa học tự nhiên': ['vật sống', 'chất tinh khiết', 'tế bào thực vật', 'tế bào động vật', 'hệ tiêu hóa', 'hệ tuần hoàn', 'trái đất và bầu trời'],
  'Lịch sử': ['chiến dịch', 'kháng chiến', 'phong trào cách mạng', 'triều đại', 'hiệp định', 'chiến tranh thế giới', 'liên hợp quốc', 'mặt trận việt minh',
    'cách mạng tháng tám', 'thực dân pháp', 'đế quốc', 'khởi nghĩa'],
  'Địa lý': ['nhiệt đới ẩm gió mùa', 'địa hình', 'sông ngòi', 'khoáng sản', 'thổ nhưỡng', 'đô thị hóa', 'cơ cấu kinh tế', 'ngành dịch vụ', 'vùng kinh tế trọng điểm',
    'đồng bằng sông hồng', 'đồng bằng sông cửu long', 'atlat địa lí'],
  'Tin học': ['thuật toán', 'lập trình', 'python', 'vòng lặp', 'cơ sở dữ liệu', 'mạng máy tính', 'bảng tính', 'an toàn thông tin', 'hệ điều hành', 'trí tuệ nhân tạo'],
  'Giáo dục Kinh tế & Pháp luật': ['kinh tế thị trường', 'cung cầu', 'lạm phát', 'thất nghiệp', 'ngân sách nhà nước', 'vi phạm pháp luật', 'trách nhiệm pháp lí', 'quyền bình đẳng',
    'hiến pháp', 'bộ máy nhà nước'],
  'Giáo dục công dân': ['chuẩn mực đạo đức', 'lòng tự trọng', 'yêu thương con người', 'tôn trọng sự thật', 'quyền trẻ em'],
  'Công nghệ': ['bản vẽ kĩ thuật', 'hình chiếu vuông góc', 'hình chiếu trục đo', 'cơ khí chế tạo', 'sản xuất cơ khí', 'vật liệu cơ khí', 'gia công cơ khí', 'chi tiết máy', 'chế tạo phôi',
    'máy tiện', 'máy phay', 'dung sai', 'động cơ đốt trong', 'mạch điện tử', 'điện dân dụng', 'trồng trọt', 'chăn nuôi', 'thủy sản', 'lâm nghiệp', 'thiết kế kĩ thuật', 'an toàn lao động'],
};

const LEFT = '(?<![\\p{L}\\p{N}])', RIGHT = '(?![\\p{L}\\p{N}])';        // chữ đứng riêng, tính cả chữ có dấu
const word = (pattern: string, flags = 'u') => new RegExp(LEFT + '(?:' + pattern + ')' + RIGHT, flags);
/** Một cách viết: chữ thường, dấu dựng sẵn, "kỹ/lý/hoá" như "kĩ/lí/hóa". */
const plain = (text: string) => text.normalize('NFC').toLowerCase().replace(/kỹ/g, 'kĩ').replace(/lý/g, 'lí').replace(/hoá/g, 'hóa').replace(/luỹ/g, 'lũy').replace(/thuỷ/g, 'thủy').replace(/\s+/g, ' ');
const inClass = (value?: string) => (value && Number(value) >= 6 && Number(value) <= 12 ? String(Number(value)) : undefined);

/**
 * Đoán môn, bộ sách, khối lớp từ chữ trong tệp và tên tệp. Chỉ trả về điều có chữ làm chứng;
 * không đủ căn cứ (ví dụ ảnh chụp) thì bỏ trống để app giữ lựa chọn của giáo viên.
 */
export function inferSubjectAndTextbook(text: string, fileName = ''): InferredExamMeta {
  const body = plain(text.replace(/^\[(?:Tài liệu|Lỗi đọc)[^\]]*\]?/gmu, '').slice(0, 30000));
  const head = body.slice(0, 1500);
  const file = fileName.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9\n]+/g, ' ');
  const all = `${plain(fileName)} ${body}`;

  const textbook = /kết nối tri thức|tri thức với cuộc sống/u.test(all) || word('kntt').test(all) ? 'Kết nối tri thức với cuộc sống'
    : /cánh diều/u.test(all) || word('vepic').test(all) ? 'Cánh diều'
      : /chân trời sáng tạo/u.test(all) || word('ctst').test(all) ? 'Chân trời sáng tạo' : undefined;

  // Tên môn đi kèm "Môn:", "SGK" hoặc số lớp thì chắc chắn hơn thuật ngữ
  const N = '(\\d{1,2})';
  let subject: string | undefined, numbered: string | undefined;
  for (const [name, inText, inFile] of NAMES) {
    const m = word(`(?:${inFile}) (?:(?:lop|khoi|k) ?)?${N}`).exec(file)
      ?? word(`(?:${inText})\\s*(?:-\\s*)?(?:(?:lớp|khối)\\s*)?${N}`).exec(head);
    const labelled = m && inClass(m[1]) ? m : word(`(?:môn(?: học| thi)?|sgk|sách giáo khoa)\\s*:?\\s*(?:${inText})`).exec(head);
    if (labelled) { subject = name; numbered = inClass(m?.[1]); break; }
  }
  if (!subject) subject = NAMES.find(([, , inFile]) => word(inFile).test(file) && inFile !== 'toan(?: hoc)?')?.[0];
  if (!subject) {
    const ranked = Object.entries(TERMS).map(([name, terms]) => ({ name, hits: terms.filter((t) => word(t).test(all)).length })).sort((a, b) => b.hits - a.hits);
    if (ranked[0].hits >= 2 && ranked[0].hits > ranked[1].hits) subject = ranked[0].name;
  }

  let grade = inClass(word(`(?:lop|khoi) ?${N}`).exec(file)?.[1]) ?? inClass(word(`(?:lớp|khối|grade)\\s*${N}`).exec(body)?.[1]) ?? numbered;
  // Tài liệu Công nghệ không ghi lớp: suy từ mạch nội dung của chương trình 2018
  if (!grade && subject === 'Công nghệ') {
    grade = /cơ khí chế tạo|sản xuất cơ khí|gia công cơ khí|động cơ đốt trong|chăn nuôi/u.test(all) ? '11'
      : /điện tử|lâm nghiệp|thủy sản/u.test(all) ? '12'
        : /vẽ kĩ thuật|thiết kế kĩ thuật|trồng trọt/u.test(all) ? '10' : undefined;
  }
  if (grade && Number(grade) <= 9) {
    if (subject === 'Vật lý' || subject === 'Hóa học' || subject === 'Sinh học') subject = 'Khoa học tự nhiên';
    else if (subject === 'Lịch sử' || subject === 'Địa lý') subject = 'Lịch sử & Địa lý';
  }
  return { subject, textbook, grade };
}
