import { QuestionItem, ChuDeItem } from '../types/exam';

export const SAMPLE_CHUDE_LIST: ChuDeItem[] = [
  {
    id: 'cd_1',
    ten: 'Ứng dụng đạo hàm để khảo sát và vẽ đồ thị của hàm số',
    noiDung: [
      {
        id: 'nd_1',
        ten: 'Tính đơn điệu và cực trị của hàm số',
        trongSo: 8,
        yccd: [
          { ma: 'YCCD_1.1', noiDung: 'Nhận biết tính đồng biến, nghịch biến của hàm số', mucToiDa: 'Biet' },
          { ma: 'YCCD_1.2', noiDung: 'Nhận biết điểm cực trị và giá trị cực trị của hàm số', mucToiDa: 'Biet' },
          { ma: 'YCCD_1.3', noiDung: 'Tìm giá trị lớn nhất, giá trị nhỏ nhất của hàm số', mucToiDa: 'Hieu' },
        ],
      },
      {
        id: 'nd_2',
        ten: 'Khảo sát sự biến thiên và bài toán thực tế',
        trongSo: 6,
        yccd: [
          { ma: 'YCCD_2.1', noiDung: 'Tìm các đường tiệm cận của đồ thị hàm số', mucToiDa: 'Hieu' },
          { ma: 'YCCD_2.2', noiDung: 'Vận dụng đạo hàm giải bài toán tối ưu thực tiễn', mucToiDa: 'VanDung' },
        ],
      },
    ],
  },
  {
    id: 'cd_2',
    ten: 'Tọa độ trong không gian Oxyz',
    noiDung: [
      {
        id: 'nd_3',
        ten: 'Vectơ và các phép toán vectơ trong không gian',
        trongSo: 8,
        yccd: [
          { ma: 'YCCD_3.1', noiDung: 'Tìm tọa độ điểm và tọa độ vectơ trong không gian', mucToiDa: 'Biet' },
          { ma: 'YCCD_3.2', noiDung: 'Tính độ dài vectơ, khoảng cách giữa hai điểm', mucToiDa: 'Biet' },
          { ma: 'YCCD_3.3', noiDung: 'Tính tích vô hướng và góc giữa hai vectơ', mucToiDa: 'Hieu' },
          { ma: 'YCCD_3.4', noiDung: 'Phương trình mặt cầu trong không gian Oxyz', mucToiDa: 'Hieu' },
        ],
      },
    ],
  },
  {
    id: 'cd_3',
    ten: 'Các số đặc trưng đo mức độ phân tán của mẫu số liệu ghép nhóm',
    noiDung: [
      {
        id: 'nd_4',
        ten: 'Khoảng biến thiên, phương sai và độ lệch chuẩn',
        trongSo: 6,
        yccd: [
          { ma: 'YCCD_4.1', noiDung: 'Nhận biết khoảng biến thiên và khoảng tứ phân vị', mucToiDa: 'Biet' },
          { ma: 'YCCD_4.2', noiDung: 'Tính phương sai và độ lệch chuẩn của mẫu ghép nhóm', mucToiDa: 'Hieu' },
          { ma: 'YCCD_4.3', noiDung: 'So sánh mức độ phân tán giữa hai mẫu số liệu', mucToiDa: 'VanDung' },
        ],
      },
    ],
  },
];

const base = { level: '', topic: '', explanation: '' };
const mcq = (id: string, question: string, options: string[], correctAnswer: string, explanation: string): QuestionItem =>
  ({ ...base, id, part: 'part1', type: 'mcq_single', score: 0.25, question, options, correctAnswer, explanation });
const trueFalse = (id: string, question: string, items: Array<[string, boolean, string]>): QuestionItem => ({
  ...base, id, part: 'part2', type: 'true_false_group', score: 1, question, correctAnswer: '',
  subItems: items.map(([statement, isCorrect, explanation], i) => ({ id: 'abcd'[i], label: 'abcd'[i] as 'a', statement, isCorrect, explanation })),
});

/** Thứ tự các câu dưới đây đi đúng theo các vị trí của ma trận mặc định (12 nhiều lựa chọn, 4 Đúng – Sai, 3 tự luận). */
export const SAMPLE_QUESTIONS_CV7991: QuestionItem[] = [
  // Nội dung 1: Câu 1–3 Biết, Câu 4–5 Hiểu
  mcq('q1', 'Cho hàm số $y = f(x)$ có $f\'(x) > 0$ trên $(-\\infty; -1)$ và $(2; +\\infty)$, $f\'(x) < 0$ trên $(-1; 2)$. Hàm số đã cho đồng biến trên khoảng nào dưới đây?',
    ['$(-1; 2)$', '$(-\\infty; -1)$', '$(-\\infty; 2)$', '$(-1; +\\infty)$'], 'B', 'Hàm số đồng biến trên các khoảng mà $f\'(x) > 0$.'),
  mcq('q2', 'Hàm số $y = f(x)$ đạt cực đại tại $x = 1$, giá trị cực đại bằng 3. Điểm cực đại của đồ thị hàm số là',
    ['$M(1; -3)$', '$N(3; 1)$', '$P(-1; 3)$', '$Q(1; 3)$'], 'D', 'Điểm cực đại của đồ thị có hoành độ là điểm cực đại, tung độ là giá trị cực đại.'),
  mcq('q3', 'Cho hàm số $y = f(x)$ có $f\'(x) < 0$ trên $(1; 4)$, $f\'(x) > 0$ trên $(4; +\\infty)$ và $f(4) = -5$. Khẳng định nào sau đây đúng?',
    ['Hàm số đạt cực tiểu tại $x = -5$.', 'Giá trị cực tiểu của hàm số bằng 4.', 'Giá trị cực tiểu của hàm số bằng $-5$.', 'Hàm số đạt cực đại tại $x = 4$.'], 'C',
    'Qua $x = 4$ đạo hàm đổi dấu từ âm sang dương nên hàm số đạt cực tiểu tại $x = 4$, giá trị cực tiểu là $f(4) = -5$.'),
  mcq('q4', 'Giá trị nhỏ nhất của hàm số $f(x) = x^3 - 3x + 2$ trên đoạn $[0; 2]$ bằng',
    ['$-2$', '0', '2', '4'], 'B', '$f\'(x) = 0$ tại $x = 1$ thuộc $[0; 2]$; $f(0) = 2$, $f(1) = 0$, $f(2) = 4$.'),
  mcq('q5', 'Giá trị lớn nhất của hàm số $f(x) = x + \\dfrac{4}{x}$ trên đoạn $[1; 3]$ bằng',
    ['5', '4', '$\\dfrac{13}{3}$', '2'], 'A', '$f\'(x) = 0$ tại $x = 2$; $f(1) = 5$, $f(2) = 4$, $f(3) = \\dfrac{13}{3}$.'),
  // Nội dung 2: Câu 6 Vận dụng
  mcq('q6', 'Một vật chuyển động theo quy luật $s(t) = -t^3 + 6t^2$ (m), với $t$ tính bằng giây, $0 \\le t \\le 4$. Vận tốc lớn nhất của vật trong khoảng thời gian đó bằng',
    ['6 m/s', '8 m/s', '16 m/s', '12 m/s'], 'D', '$v(t) = s\'(t) = -3t^2 + 12t$; $v\'(t) = 0$ khi $t = 2$, $v(2) = 12$; $v(0) = v(4) = 0$.'),
  // Nội dung 3: Câu 7–9 Biết, Câu 10–11 Hiểu
  mcq('q8', 'Trong không gian $Oxyz$, cho hai điểm $A(1; 2; -3)$ và $B(3; 0; 1)$. Tọa độ của vectơ $\\vec{AB}$ là',
    ['$(4; 2; -2)$', '$(2; -2; 4)$', '$(-2; 2; -4)$', '$(2; -1; 2)$'], 'B', '$\\vec{AB} = (3 - 1; 0 - 2; 1 - (-3)) = (2; -2; 4)$.'),
  mcq('q9', 'Trong không gian $Oxyz$, độ dài của vectơ $\\vec{u} = (2; -1; 2)$ bằng',
    ['$\\sqrt{5}$', '5', '9', '3'], 'D', '$\\sqrt{2^2 + (-1)^2 + 2^2} = 3$.'),
  mcq('q10', 'Trong không gian $Oxyz$, cho $\\vec{OM} = 2\\vec{i} - 3\\vec{j} + \\vec{k}$. Tọa độ của điểm $M$ là',
    ['$(2; -3; 1)$', '$(2; 3; 1)$', '$(-2; 3; -1)$', '$(1; -3; 2)$'], 'A', 'Tọa độ điểm $M$ là các hệ số của $\\vec{i}$, $\\vec{j}$, $\\vec{k}$.'),
  mcq('q11', 'Trong không gian $Oxyz$, cho $\\vec{a} = (1; 0; 2)$ và $\\vec{b} = (-2; 3; 1)$. Góc giữa hai vectơ $\\vec{a}$ và $\\vec{b}$ bằng',
    ['30°', '60°', '90°', '120°'], 'C', '$\\vec{a} \\cdot \\vec{b} = 1 \\cdot (-2) + 0 \\cdot 3 + 2 \\cdot 1 = 0$ nên hai vectơ vuông góc.'),
  mcq('q12', 'Trong không gian $Oxyz$, mặt cầu $(x - 1)^2 + (y + 2)^2 + z^2 = 16$ có tâm $I$ và bán kính $R$ là',
    ['$I(1; -2; 0)$, $R = 4$', '$I(-1; 2; 0)$, $R = 4$', '$I(1; -2; 0)$, $R = 16$', '$I(-1; 2; 0)$, $R = 16$'], 'A', 'Đối chiếu với $(x - a)^2 + (y - b)^2 + (z - c)^2 = R^2$.'),
  // Nội dung 4: Câu 12 Vận dụng
  mcq('q13', 'Bốn máy đóng gói có cùng thời gian đóng gói trung bình 12 giây mỗi gói. Máy I có độ lệch chuẩn 1,8 giây; máy II có phương sai 4; máy III có phương sai 2,25; máy IV có độ lệch chuẩn 1,6 giây. Máy có thời gian đóng gói ổn định nhất là',
    ['máy I.', 'máy II.', 'máy III.', 'máy IV.'], 'C', 'Đổi về độ lệch chuẩn: 1,8; $\\sqrt{4} = 2$; $\\sqrt{2,25} = 1,5$; 1,6. Máy III có độ lệch chuẩn nhỏ nhất.'),

  // ĐÚNG – SAI
  {
    id: 'q_p2_1',
    part: 'part2',
    type: 'true_false_group',
    level: '',
    topic: '',
    score: 1.0,
    question: 'Nhiệt độ ngoài trời $T(t)$ (°C) tại một địa phương trong một ngày là hàm số liên tục theo thời gian $t$ (giờ, $0 \\le t \\le 24$). Nhiệt độ giảm từ 24 °C lúc 0 giờ xuống 21 °C lúc 4 giờ, tăng lên 33 °C lúc 14 giờ, rồi giảm xuống 25 °C lúc 24 giờ.',
    subItems: [
      { id: 'a', label: 'a', statement: 'Hàm số $T(t)$ đồng biến trên khoảng $(4; 14)$.', isCorrect: true, explanation: 'Từ 4 giờ đến 14 giờ nhiệt độ tăng nên hàm số đồng biến.' },
      { id: 'b', label: 'b', statement: 'Hàm số $T(t)$ nghịch biến trên khoảng $(0; 4)$.', isCorrect: true, explanation: 'Từ 0 giờ đến 4 giờ nhiệt độ giảm nên hàm số nghịch biến.' },
      { id: 'c', label: 'c', statement: 'Hàm số $T(t)$ đạt cực đại tại $t = 4$.', isCorrect: false, explanation: 'Tại $t = 4$ hàm số chuyển từ nghịch biến sang đồng biến nên đạt cực tiểu.' },
      { id: 'd', label: 'd', statement: 'Giá trị cực đại của hàm số $T(t)$ bằng 33.', isCorrect: true, explanation: 'Hàm số đạt cực đại tại $t = 14$, giá trị cực đại là 33.' },
    ],
    correctAnswer: '',
    explanation: '',
  },  trueFalse('ds2', 'Một doanh nghiệp có chi phí sản xuất $x$ sản phẩm $(0 < x \\le 800)$ là $C(x) = x^2 + 400x + 250000$ (nghìn đồng). Chi phí trung bình cho mỗi sản phẩm là $\\bar{C}(x) = \\dfrac{C(x)}{x}$.', [
    ['$\\bar{C}(x) = x + 400 + \\dfrac{250000}{x}$.', true, 'Chia từng số hạng của $C(x)$ cho $x$.'],
    ['Khi sản xuất 100 sản phẩm, chi phí trung bình là 2500 nghìn đồng mỗi sản phẩm.', false, '$\\bar{C}(100) = 100 + 400 + 2500 = 3000$ (nghìn đồng).'],
    ['Hàm số $\\bar{C}(x)$ nghịch biến trên khoảng $(0; 500)$.', true, '$\\bar{C}\'(x) = 1 - \\dfrac{250000}{x^2} < 0$ khi $0 < x < 500$.'],
    ['Để chi phí trung bình thấp nhất, doanh nghiệp cần sản xuất 400 sản phẩm.', false, 'Chi phí trung bình nhỏ nhất tại $x = 500$, khi đó bằng 1400 nghìn đồng mỗi sản phẩm.'],
  ]),
  trueFalse('ds3', 'Tuổi thọ (nghìn giờ) của 20 bóng đèn ở lô I được ghép vào các nhóm $[2; 4)$, $[4; 6)$, $[6; 8)$, $[8; 10)$ với tần số lần lượt là 4, 6, 6, 4.', [
    ['Khoảng biến thiên của mẫu số liệu ghép nhóm bằng 8 nghìn giờ.', true, '$R = 10 - 2 = 8$.'],
    ['Giá trị đại diện của nhóm $[4; 6)$ bằng 5.', true, 'Giá trị đại diện là trung điểm của nhóm: $\\dfrac{4 + 6}{2} = 5$.'],
    ['Phương sai của mẫu số liệu bằng 4,8.', false, 'Số trung bình bằng 6; $s^2 = \\dfrac{4 \\cdot 9 + 6 \\cdot 1 + 6 \\cdot 1 + 4 \\cdot 9}{20} = 4,2$.'],
    ['Lô II có tuổi thọ trung bình 6 nghìn giờ và độ lệch chuẩn 1,5 nghìn giờ. Vậy tuổi thọ của lô II kém đồng đều hơn lô I.', false, 'Lô I có $s = \\sqrt{4,2} \\approx 2,05 > 1,5$ nên lô II đồng đều hơn.'],
  ]),
  trueFalse('ds4', 'Hai máy tiện cùng gia công một loại chốt. Đo đường kính (mm) 20 chốt của mỗi máy, ghép vào các nhóm $[19,8; 19,9)$, $[19,9; 20,0)$, $[20,0; 20,1)$, $[20,1; 20,2)$. Tần số của máy A là 2, 8, 8, 2; của máy B là 6, 4, 4, 6.', [
    ['Hai mẫu số liệu có cùng khoảng biến thiên bằng 0,4 mm.', true, 'Cả hai mẫu đều có $R = 20,2 - 19,8 = 0,4$.'],
    ['Phương sai của mẫu số liệu máy A bằng 0,0065.', true, 'Số trung bình 20,0; $s_A^2 = \\dfrac{4 \\cdot 0,15^2 + 16 \\cdot 0,05^2}{20} = 0,0065$.'],
    ['Máy B gia công ổn định hơn máy A.', false, '$s_B^2 = \\dfrac{12 \\cdot 0,15^2 + 8 \\cdot 0,05^2}{20} = 0,0145 > s_A^2$ nên máy A ổn định hơn.'],
    ['Nếu mọi chốt của máy B đều lớn thêm đúng 0,05 mm thì phương sai của mẫu số liệu máy B không đổi.', true, 'Cộng cùng một số vào mọi giá trị thì số trung bình tăng theo, độ lệch so với trung bình giữ nguyên.'],
  ]),

  // TỰ LUẬN
  {
    ...base, id: 'tl1', part: 'part4', type: 'essay', score: 1, correctAnswer: '',
    question: 'Một người thợ làm một thùng tôn hình hộp chữ nhật không nắp, đáy là hình vuông cạnh $x$ (dm), thể tích bằng 500 dm³. Bỏ qua mép gấp và mối hàn.',
    essayParts: [
      { positionId: 'TL1_a', question: 'Tính diện tích tôn cần dùng $S(x)$ theo $x$.', answer: 'Chiều cao thùng $h = \\dfrac{500}{x^2}$ (dm), $x > 0$ (0,25 điểm); $S(x) = x^2 + 4xh = x^2 + \\dfrac{2000}{x}$ (dm²) (0,25 điểm).' },
      { positionId: 'TL1_b', question: 'Tìm $x$ để tốn ít tôn nhất và tính diện tích tôn khi đó.', answer: '$S\'(x) = 2x - \\dfrac{2000}{x^2} = 0 \\Leftrightarrow x = 10$ (0,25 điểm); $S\'(x)$ đổi dấu từ âm sang dương qua $x = 10$ nên $S$ nhỏ nhất bằng $S(10) = 300$ dm² (0,25 điểm).' },
    ],
  },
  {
    ...base, id: 'tl2', part: 'part4', type: 'essay', score: 1, correctAnswer: '',
    question: 'Trong không gian $Oxyz$, cho hai điểm $A(2; -1; 3)$ và $B(4; 1; 2)$.\na) (0,5 điểm) Tìm tọa độ của vectơ $\\vec{AB}$ và tọa độ trung điểm $I$ của đoạn thẳng $AB$.\nb) (0,5 điểm) Tính độ dài đoạn thẳng $AB$.',
    rubric: [
      { step: '1', point: 0.25, detail: '$\\vec{AB} = (4 - 2; 1 - (-1); 2 - 3) = (2; 2; -1)$.' },
      { step: '2', point: 0.25, detail: '$I\\left(\\dfrac{2 + 4}{2}; \\dfrac{-1 + 1}{2}; \\dfrac{3 + 2}{2}\\right) = \\left(3; 0; \\dfrac{5}{2}\\right)$.' },
      { step: '3', point: 0.25, detail: '$AB = |\\vec{AB}| = \\sqrt{2^2 + 2^2 + (-1)^2}$.' },
      { step: '4', point: 0.25, detail: '$AB = 3$.' },
    ],
  },
  {
    id: 'q_p4_3',
    part: 'part4',
    type: 'essay',
    level: '',
    topic: '',
    score: 1.0,
    question: 'Hai tổ công nhân cùng lắp một loại sản phẩm. Thời gian lắp (phút) của 20 sản phẩm ở mỗi tổ được ghép vào các nhóm $[10; 12)$, $[12; 14)$, $[14; 16)$, $[16; 18)$, $[18; 20)$ với tần số lần lượt là:\n– Tổ A: 2, 4, 8, 4, 2.\n– Tổ B: 5, 3, 4, 3, 5.\nTính số trung bình, phương sai của mỗi mẫu số liệu và cho biết tổ nào có thời gian lắp ổn định hơn.',
    correctAnswer: '',
    explanation: '',
    rubric: [
      { step: '1', point: 0.25, detail: 'Giá trị đại diện các nhóm là 11, 13, 15, 17, 19. Số trung bình: $\\bar{x}_A = \\bar{x}_B = 15$ (phút).' },
      { step: '2', point: 0.25, detail: 'Phương sai của tổ A: $s_A^2 = \\dfrac{2 \\cdot 16 + 4 \\cdot 4 + 8 \\cdot 0 + 4 \\cdot 4 + 2 \\cdot 16}{20} = 4,8$.' },
      { step: '3', point: 0.25, detail: 'Phương sai của tổ B: $s_B^2 = \\dfrac{5 \\cdot 16 + 3 \\cdot 4 + 4 \\cdot 0 + 3 \\cdot 4 + 5 \\cdot 16}{20} = 9,2$.' },
      { step: '4', point: 0.25, detail: 'Hai tổ có thời gian trung bình bằng nhau, $s_A^2 < s_B^2$ nên thời gian lắp của tổ A ổn định hơn.' },
    ],
  },];
