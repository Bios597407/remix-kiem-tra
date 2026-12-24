/*
 * Xưởng bản vẽ: vẽ chi tiết cơ khí theo thông số và tự tính đáp án bằng công thức, không nhờ AI.
 * Mọi toạ độ trên tờ vẽ tính bằng mm giấy, y hướng xuống. Hình chiếu theo góc chiếu thứ nhất.
 */
import type { CognitiveLevel, QuestionItem } from '../types/exam';

/* ---------- Tờ vẽ ---------- */
export type Stroke = 'dam' | 'manh' | 'dut' | 'tam';      // liền đậm, liền mảnh, đứt mảnh, gạch dài chấm mảnh
export type Mark =
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; s: Stroke }
  | { t: 'circle'; x: number; y: number; r: number; s: Stroke }
  | { t: 'arrow'; x: number; y: number; a: number }        // mũi nhọn tại (x, y), a: hướng chỉ
  | { t: 'text'; x: number; y: number; text: string; up: boolean };
export interface Dimension { from: [number, number]; to: [number, number]; label: string }
export interface Sheet { width: number; height: number; scale: number; marks: Mark[]; dims: Dimension[] }

export const TEXT = 3.5;                                   // cỡ chữ (mm)
const ARROW = 2.8;
const wide = (s: string) => s.length * TEXT * 0.56;

class Pen {
  marks: Mark[] = [];
  dims: Dimension[] = [];
  line(x1: number, y1: number, x2: number, y2: number, s: Stroke = 'dam') { this.marks.push({ t: 'line', x1, y1, x2, y2, s }); }
  path(points: Array<[number, number]>, s: Stroke = 'dam') { points.slice(1).forEach(([x, y], i) => this.line(points[i][0], points[i][1], x, y, s)); }
  circle(x: number, y: number, r: number, s: Stroke = 'dam') { this.marks.push({ t: 'circle', x, y, r, s }); }
  text(x: number, y: number, text: string, up = false) { this.marks.push({ t: 'text', x, y, text, up }); }
  /** Kích thước ngang: đường gióng từ (x1, y1), (x2, y2) tới đường kích thước ở độ cao y. */
  dimH(x1: number, y1: number, x2: number, y2: number, y: number, label: string) {
    const over = Math.sign(y - y1) * 2;
    this.line(x1, y1, x1, y + over, 'manh'); this.line(x2, y2, x2, y + over, 'manh');
    this.dims.push({ from: [x1, y], to: [x2, y], label });
    const inside = x2 - x1 >= ARROW * 2 + 2;
    const fits = x2 - x1 >= wide(label) + 1.8;
    if (inside) this.line(x1, y, x2, y, 'manh'); else this.line(x1 - 5, y, x2 + 5 + (fits ? 0 : wide(label)), y, 'manh');
    this.arrow(x1, y, inside ? Math.PI : 0); this.arrow(x2, y, inside ? 0 : Math.PI);
    this.text(fits ? (x1 + x2) / 2 : x2 + (inside ? 1 : 4) + wide(label) / 2, y - 0.9, label);
    if (inside && !fits) this.line(x2, y, x2 + 2 + wide(label), y, 'manh');
  }
  /** Kích thước đứng: chữ xoay, đọc từ bên phải. `at` là chỗ đặt chữ dọc theo đường kích thước (0–1). */
  dimV(x1: number, y1: number, x2: number, y2: number, x: number, label: string, at = 0.5) {
    const over = (from: number) => Math.sign(x - from) * 2;
    if (x1 !== x) this.line(x1, y1, x + over(x1), y1, 'manh');
    if (x2 !== x) this.line(x2, y2, x + over(x2), y2, 'manh');
    this.dims.push({ from: [x, y1], to: [x, y2], label });
    const inside = y2 - y1 >= ARROW * 2 + 2;
    const fits = y2 - y1 >= wide(label) + 1.8;
    if (inside) this.line(x, y1, x, y2, 'manh'); else this.line(x, y1 - 5 - (fits ? 0 : wide(label)), x, y2 + 5, 'manh');
    this.arrow(x, y1, inside ? -Math.PI / 2 : Math.PI / 2); this.arrow(x, y2, inside ? Math.PI / 2 : -Math.PI / 2);
    this.text(x - 0.9, fits ? y1 + (y2 - y1) * at : y1 - (inside ? 1 : 4) - wide(label) / 2, label, true);
    if (inside && !fits) this.line(x, y1, x, y1 - 2 - wide(label), 'manh');
  }
  arrow(x: number, y: number, a: number) { this.marks.push({ t: 'arrow', x, y, a }); }
  /** Gạch mặt cắt 45°; dùng chung một họ đường nên hai vùng kề nhau liền nét. */
  hatch(x0: number, y0: number, x1: number, y1: number) {
    const step = 2 * Math.SQRT2;
    for (let c = Math.ceil((x0 + y0) / step) * step; c < x1 + y1; c += step) {
      const xa = Math.max(x0, c - y1), xb = Math.min(x1, c - y0);
      if (xb - xa > 0.05) this.line(xa, c - xa, xb, c - xb, 'manh');
    }
  }
}

/* ---------- Số và chọn ngẫu nhiên có hạt giống ---------- */
export const num = (n: number) => {
  const [a, b] = String(Math.round(n * 100) / 100).split('.');
  return a.replace(/\B(?=(\d{3})+$)/g, a.length > 4 ? ' ' : '') + (b ? `,${b}` : '');
};
type Rng = () => number;
const rngOf = (seed: number): Rng => {
  let a = (seed * 2654435761) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};
const shuffled = <T,>(list: T[], r: Rng) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------- Các dạng hình ---------- */
export type Params = Record<string, number>;
type Value = number | string;
export interface Ask {
  id: string;
  muc: CognitiveLevel;
  before?: (p: Params) => string;          // dữ kiện thêm, đứng trước câu hỏi
  name: (p: Params) => string;             // đại lượng được hỏi
  verb?: string;                           // mặc định "là"
  unit?: string;
  value: (p: Params) => Value;
  wrong: (p: Params) => Value[];           // mỗi giá trị ứng với một lỗi thật của học sinh
  why: (p: Params) => string;
}
interface Field { key: string; name: string; min: number; max: number; step: number }
export interface Kind {
  id: string; name: string; intro: string;
  fields: Field[];
  check: (p: Params) => string | undefined;
  draw: (p: Params) => Sheet;
  asks: Ask[];
}
const f = (key: string, name: string, min: number, max: number, step: number): Field => ({ key, name, min, max, step });
const sheet = (pen: Pen, width: number, height: number, scale: number): Sheet => ({ width, height, scale, marks: pen.marks, dims: pen.dims });
const whole = (n: number) => Math.abs(n - Math.round(n)) < 1e-9;

const truc: Kind = {
  id: 'truc', name: 'Trục bậc',
  intro: 'Một xưởng cơ khí gia công trục bậc bằng thép theo bản vẽ dưới đây (kích thước tính bằng mm).',
  fields: [f('d1', 'Đường kính đoạn trái', 20, 40, 2), f('d2', 'Đường kính đoạn giữa', 40, 60, 2), f('d3', 'Đường kính đoạn phải', 20, 40, 2),
    f('L1', 'Chiều dài đoạn trái', 25, 45, 5), f('L3', 'Chiều dài đoạn phải', 25, 45, 5), f('L', 'Chiều dài toàn bộ', 110, 160, 5),
    f('t', 'Chiều sâu cắt mỗi lần', 1, 2.5, 0.5), f('e', 'Lượng dư chiều dài phôi', 4, 10, 1)],
  check: (p) => p.d2 - Math.max(p.d1, p.d3) < 8 ? 'Đoạn giữa phải lớn hơn hai đoạn bên ít nhất 8 mm.'
    : p.d1 === p.d3 ? 'Hai đoạn bên cần đường kính khác nhau.' : p.L1 === p.L3 ? 'Hai đoạn bên cần chiều dài khác nhau.'
      : p.L - p.L1 - p.L3 < 30 ? 'Đoạn giữa phải dài ít nhất 30 mm.'
        : !whole((p.d2 - p.d1) / 2 / p.t) || (p.d2 - p.d1) / 2 / p.t < 2 || (p.d2 - p.d1) / 2 / p.t > 8 ? 'Lượng dư đoạn trái phải chia hết cho chiều sâu cắt, từ 2 đến 8 lần chạy dao.' : undefined,
  draw: ({ d1, d2, d3, L1, L3, L }) => {
    const s = Math.min(92 / L, 36 / d2), pen = new Pen();
    const x0 = 15, x1 = x0 + L1 * s, x2 = x0 + (L - L3) * s, x3 = x0 + L * s, y = 4 + (d2 * s) / 2;
    const [r1, r2, r3] = [d1, d2, d3].map((d) => (d * s) / 2);
    pen.path([[x0, y - r1], [x1, y - r1], [x1, y - r2], [x2, y - r2], [x2, y - r3], [x3, y - r3], [x3, y + r3], [x2, y + r3], [x2, y + r2], [x1, y + r2], [x1, y + r1], [x0, y + r1], [x0, y - r1]]);
    pen.line(x1, y - r1, x1, y + r1); pen.line(x2, y - r3, x2, y + r3);
    pen.line(x0 - 3, y, x3 + 3, y, 'tam');
    pen.dimV(x0, y - r1, x0, y + r1, x0 - 8, `Ø${num(d1)}`);
    pen.dimV(x3, y - r3, x3, y + r3, x3 + 9, `Ø${num(d3)}`);
    const xm = x1 + (x2 - x1) * 0.5;
    pen.dimV(xm, y - r2, xm, y + r2, xm, `Ø${num(d2)}`, 0.24);
    const row = y + r2 + 7;
    pen.dimH(x0, y + r1, x1, y + r2, row, num(L1)); pen.dimH(x2, y + r2, x3, y + r3, row, num(L3));
    pen.dimH(x0, y + r1, x3, y + r3, row + 8, num(L));
    return sheet(pen, x3 + 14, row + 12, s);
  },
  asks: [
    { id: 'dmax', muc: 'Biet', name: () => 'Đường kính lớn nhất của trục', unit: 'mm', value: (p) => p.d2, wrong: (p) => [p.d1, p.d3, p.L1, p.L3], why: (p) => `Trên bản vẽ, đường kính lớn nhất là Ø${num(p.d2)}.` },
    { id: 'dai', muc: 'Biet', name: () => 'Chiều dài toàn bộ của trục', unit: 'mm', value: (p) => p.L, wrong: (p) => [p.L1 + p.L3, p.L + p.L1 + p.L3, p.L - p.L1, p.L - p.L3], why: (p) => `Kích thước ngoài cùng ${num(p.L)} là chiều dài toàn bộ.` },
    { id: 'dtrai', muc: 'Biet', name: (p) => `Chiều dài đoạn trục Ø${num(p.d1)}`, unit: 'mm', value: (p) => p.L1, wrong: (p) => [p.L3, p.L - p.L1 - p.L3, p.L - p.L1, p.L], why: (p) => `Đoạn Ø${num(p.d1)} ở bên trái, kích thước ghi trực tiếp là ${num(p.L1)}.` },
    { id: 'giua', muc: 'Hieu', name: (p) => `Chiều dài đoạn trục Ø${num(p.d2)}`, unit: 'mm', value: (p) => p.L - p.L1 - p.L3, wrong: (p) => [p.L - p.L1, p.L - p.L3, p.L1 + p.L3, p.L], why: (p) => `${num(p.L)} − ${num(p.L1)} − ${num(p.L3)} = ${num(p.L - p.L1 - p.L3)} mm.` },
    { id: 'bac', muc: 'Hieu', name: (p) => `Chiều cao bậc trục giữa đoạn Ø${num(p.d2)} và đoạn Ø${num(p.d1)} (tính theo bán kính)`, unit: 'mm', value: (p) => (p.d2 - p.d1) / 2, wrong: (p) => [p.d2 - p.d1, (p.d2 - p.d3) / 2, p.d2 - p.d3, p.d1 / 2], why: (p) => `(${num(p.d2)} − ${num(p.d1)}) : 2 = ${num((p.d2 - p.d1) / 2)} mm.` },
    { id: 'dao', muc: 'VanDung', before: (p) => `Thợ tiện ngoài phôi tròn Ø${num(p.d2)} để có đoạn Ø${num(p.d1)}, mỗi lần chạy dao có chiều sâu cắt ${num(p.t)} mm.`, name: () => 'Số lần chạy dao cần thực hiện', unit: 'lần', value: (p) => (p.d2 - p.d1) / 2 / p.t, wrong: (p) => { const n = (p.d2 - p.d1) / 2 / p.t; return [2 * n, n + 1, n - 1, n + 2]; }, why: (p) => `Lượng dư một phía: (${num(p.d2)} − ${num(p.d1)}) : 2 = ${num((p.d2 - p.d1) / 2)} mm; số lần chạy dao: ${num((p.d2 - p.d1) / 2)} : ${num(p.t)} = ${num((p.d2 - p.d1) / 2 / p.t)}.` },
    { id: 'phoi', muc: 'VanDung', before: (p) => `Xưởng cắt phôi từ thanh thép dài 1000 mm; mỗi phôi dài hơn trục ${num(p.e)} mm để gia công hai mặt đầu; bỏ qua bề rộng mạch cắt.`, name: () => 'Số phôi nhiều nhất cắt được từ một thanh', unit: 'phôi', value: (p) => Math.floor(1000 / (p.L + p.e)), wrong: (p) => { const n = Math.floor(1000 / (p.L + p.e)); return [Math.floor(1000 / p.L), n + 1, n - 1, n + 2]; }, why: (p) => `Mỗi phôi dài ${num(p.L)} + ${num(p.e)} = ${num(p.L + p.e)} mm; 1000 : ${num(p.L + p.e)} ≈ ${num(1000 / (p.L + p.e))}, lấy phần nguyên được ${Math.floor(1000 / (p.L + p.e))} phôi.` },
  ],
};

const hop = (a: number, b: number, c: number) => `${num(a)} × ${num(b)} × ${num(c)}`;
const gia: Kind = {
  id: 'gia', name: 'Giá chữ L (ba hình chiếu)',
  intro: 'Giá đỡ chữ L được biểu diễn bằng ba hình chiếu vuông góc theo góc chiếu thứ nhất như bản vẽ dưới đây (kích thước tính bằng mm).',
  fields: [f('L', 'Chiều dài', 70, 90, 2), f('W', 'Chiều rộng', 40, 52, 2), f('H', 'Chiều cao', 60, 76, 2), f('h', 'Chiều dày đế', 12, 18, 2), f('b', 'Chiều dày thành đứng', 12, 20, 2),
    f('r', 'Chiều rộng rãnh', 12, 20, 2), f('s', 'Chiều sâu rãnh', 18, 30, 2), f('d', 'Đường kính lỗ', 14, 24, 2), f('c', 'Độ cao tâm lỗ', 34, 50, 2)],
  check: (p) => p.c - p.d / 2 < p.h + 4 ? 'Lỗ phải nằm cao hơn mặt đế ít nhất 4 mm.' : p.H - p.c - p.d / 2 < 5 ? 'Mép lỗ phải cách mặt trên thành đứng ít nhất 5 mm.'
    : (p.W - p.d) / 2 < 5 || (p.W - p.r) / 2 < 6 ? 'Lỗ hoặc rãnh quá rộng so với chiều rộng của giá.' : p.s > p.L - p.b - 14 ? 'Rãnh sâu quá, sát thành đứng.'
      : (p.H - p.c) === p.W / 2 ? 'Mép lỗ cách đều hai phía, hãy đổi độ cao tâm lỗ.' : p.r === p.d ? 'Rãnh và lỗ cần kích thước khác nhau.' : undefined,
  draw: ({ L, W, H, h, b, r, s: sr, d, c }) => {
    const s = 0.52, pen = new Pen(), k = (v: number) => v * s;
    const x = 14, y = 10, X = x + k(L) + 20, Y = y + k(H) + 14;            // góc trên trái của hình chiếu đứng, cạnh (X), bằng (Y)
    const right = x + k(L), floor = y + k(H), wall = x + k(b), top = floor - k(h), hole = floor - k(c), R = k(d) / 2;
    // Hình chiếu đứng
    pen.path([[x, y], [wall, y], [wall, top], [right, top], [right, floor], [x, floor], [x, y]]);
    pen.line(x, hole - R, wall, hole - R, 'dut'); pen.line(x, hole + R, wall, hole + R, 'dut'); pen.line(x - 2.5, hole, wall + 2.5, hole, 'tam');
    pen.line(right - k(sr), top, right - k(sr), floor, 'dut');
    // Hình chiếu bằng
    const my = Y + k(W) / 2, end = Y + k(W), notch = right - k(sr), q = k(r) / 2;
    pen.path([[x, Y], [right, Y], [right, my - q], [notch, my - q], [notch, my + q], [right, my + q], [right, end], [x, end], [x, Y]]);
    pen.line(wall, Y, wall, end);
    pen.line(x, my - R, wall, my - R, 'dut'); pen.line(x, my + R, wall, my + R, 'dut'); pen.line(x - 2.5, my, right + 2.5, my, 'tam');
    // Hình chiếu cạnh (nhìn từ trái)
    const mx = X + k(W) / 2, far = X + k(W);
    pen.path([[X, y], [far, y], [far, floor], [X, floor], [X, y]]);
    pen.circle(mx, hole, R); pen.line(mx - R - 2.5, hole, mx + R + 2.5, hole, 'tam'); pen.line(mx, hole - R - 2.5, mx, hole + R + 2.5, 'tam');
    pen.line(X, top, far, top, 'dut'); pen.line(mx - q, top, mx - q, floor, 'dut'); pen.line(mx + q, top, mx + q, floor, 'dut');
    // Kích thước
    pen.dimH(x, y, wall, y, y - 5, num(b)); pen.dimV(x, y, x, floor, x - 8, num(H)); pen.dimV(right, top, right, floor, right + 7, num(h));
    pen.dimH(x, floor, right, floor, floor + 7, num(L));
    pen.dimV(x, Y, x, end, x - 8, num(W)); pen.dimV(right, my - q, right, my + q, right + 9, num(r)); pen.dimH(notch, my + q, right, end, end + 7, num(sr));
    pen.dimH(mx - R, hole, mx + R, hole, y - 5, `Ø${num(d)}`); pen.dimV(mx + R, hole, far, floor, far + 8, num(c));
    return sheet(pen, far + 13, end + 11, s);
  },
  asks: [
    { id: 'cao', muc: 'Biet', name: () => 'Chiều cao toàn bộ của giá đỡ', unit: 'mm', value: (p) => p.H, wrong: (p) => [p.c, p.L, p.W, p.H - p.h], why: (p) => `Kích thước ${num(p.H)} ghi trên hình chiếu đứng là chiều cao toàn bộ.` },
    { id: 'lo', muc: 'Biet', name: () => 'Đường kính lỗ trên thành đứng', unit: 'mm', value: (p) => p.d, wrong: (p) => [p.r, p.d / 2, p.b, p.s], why: (p) => `Kí hiệu Ø${num(p.d)} cho biết đường kính lỗ là ${num(p.d)} mm.` },
    { id: 'ranh', muc: 'Biet', name: () => 'Chiều rộng của rãnh trên đế', unit: 'mm', value: (p) => p.r, wrong: (p) => [p.s, p.d, p.W - p.r, p.h], why: (p) => `Trên hình chiếu bằng, chiều rộng rãnh ghi ${num(p.r)}.` },
    { id: 'nho', muc: 'Hieu', name: () => 'Phần thành đứng nhô cao hơn mặt trên của đế', unit: 'mm', value: (p) => p.H - p.h, wrong: (p) => [p.H, p.H - p.c, p.c - p.h, p.H - p.b, p.c], why: (p) => `${num(p.H)} − ${num(p.h)} = ${num(p.H - p.h)} mm.` },
    { id: 'net', muc: 'Hieu', name: () => 'Hai nét đứt nằm ngang trên thành đứng ở hình chiếu đứng', verb: 'biểu diễn', value: (p) => `đường bao khuất của lỗ Ø${num(p.d)}`, wrong: () => ['đường bao khuất của rãnh trên đế', 'trục đối xứng của lỗ', 'đường gióng của kích thước chiều cao'], why: () => 'Lỗ xuyên ngang thành đứng nên nhìn từ trước bị che khuất, đường bao khuất vẽ bằng nét đứt mảnh.' },
    { id: 'hop', muc: 'Hieu', name: () => 'Kích thước (dài × rộng × cao) của phôi hình hộp nhỏ nhất đủ để phay ra giá đỡ', unit: 'mm', value: (p) => hop(p.L, p.W, p.H), wrong: (p) => [hop(p.L, p.W, p.h), hop(p.L - p.b, p.W, p.H), hop(p.L - p.s, p.W, p.H)], why: (p) => `Phôi phải bao trọn chi tiết: dài ${num(p.L)}, rộng ${num(p.W)}, cao ${num(p.H)}.` },
    { id: 'mong', muc: 'VanDung', name: () => 'Bề dày kim loại nhỏ nhất giữa mép lỗ và các mép ngoài của thành đứng', unit: 'mm', value: (p) => Math.min(p.H - p.c - p.d / 2, (p.W - p.d) / 2), wrong: (p) => [Math.max(p.H - p.c - p.d / 2, (p.W - p.d) / 2), p.W - p.d, p.H - p.c, p.W / 2], why: (p) => `Phía trên: ${num(p.H)} − ${num(p.c)} − ${num(p.d / 2)} = ${num(p.H - p.c - p.d / 2)} mm; hai bên: (${num(p.W)} − ${num(p.d)}) : 2 = ${num((p.W - p.d) / 2)} mm. Lấy giá trị nhỏ hơn.` },
    { id: 'phay', muc: 'VanDung', name: () => 'Thể tích kim loại phải phay bỏ để tạo rãnh trên đế', unit: 'mm³', value: (p) => p.r * p.s * p.h, wrong: (p) => [p.r * p.s * p.H, p.W * p.s * p.h, p.r * (p.L - p.s) * p.h], why: (p) => `Rãnh thông suốt chiều dày đế: ${num(p.r)} × ${num(p.s)} × ${num(p.h)} = ${num(p.r * p.s * p.h)} mm³.` },
  ],
};

const bac: Kind = {
  id: 'bac', name: 'Bạc có vai (hình cắt)',
  intro: 'Bạc lót có vai được biểu diễn bằng hình cắt toàn bộ như bản vẽ dưới đây (kích thước tính bằng mm).',
  fields: [f('D1', 'Đường kính vai', 64, 84, 2), f('D', 'Đường kính ngoài thân', 44, 60, 2), f('d', 'Đường kính lỗ', 24, 40, 2), f('L', 'Chiều dài toàn bộ', 50, 80, 2), f('t', 'Chiều dày vai', 8, 14, 1),
    f('d0', 'Đường kính lỗ khoan trước', 14, 34, 1), f('a', 'Chiều sâu cắt mỗi lần', 0.5, 1.5, 0.5), f('m', 'Chiều dày thân máy', 20, 50, 2)],
  check: (p) => p.D1 - p.D < 12 ? 'Vai phải lớn hơn thân ít nhất 12 mm.' : p.D - p.d < 12 ? 'Thành bạc mỏng quá, cần dày ít nhất 6 mm.' : p.D1 - p.D === p.D - p.d ? 'Vai và thành bạc cần bề dày khác nhau.'
    : p.d - p.d0 < 3 || !whole((p.d - p.d0) / 2 / p.a) || (p.d - p.d0) / 2 / p.a < 2 || (p.d - p.d0) / 2 / p.a > 8 ? 'Lượng dư lỗ phải chia hết cho chiều sâu cắt, từ 2 đến 8 lần chạy dao.'
      : p.L - p.t - p.m < 4 ? 'Thân bạc phải dài hơn chiều dày thân máy ít nhất 4 mm.' : undefined,
  draw: ({ D1, D, d, L, t }) => {
    const s = Math.min(58 / L, 46 / D1), pen = new Pen(), k = (v: number) => v * s;
    const x = 15, x1 = x + k(t), x2 = x + k(L), y = 4 + k(D1) / 2, [A, B, C] = [D1, D, d].map((v) => k(v) / 2);
    [-1, 1].forEach((m) => {
      const at = (v: number) => y + m * v;
      pen.path([[x, at(C)], [x, at(A)], [x1, at(A)], [x1, at(B)], [x2, at(B)], [x2, at(C)], [x, at(C)]]);
      pen.hatch(x, Math.min(at(C), at(A)), x1, Math.max(at(C), at(A)));
      pen.hatch(x1, Math.min(at(C), at(B)), x2, Math.max(at(C), at(B)));
    });
    pen.line(x, y - C, x, y + C); pen.line(x2, y - C, x2, y + C); pen.line(x - 3, y, x2 + 3, y, 'tam');
    pen.dimV(x, y - A, x, y + A, x - 8, `Ø${num(D1)}`);
    pen.dimV(x2, y - C, x2, y + C, x2 + 9, `Ø${num(d)}`); pen.dimV(x2, y - B, x2, y + B, x2 + 17, `Ø${num(D)}`);
    const row = y + A + 6;
    pen.dimH(x, y + A, x1, y + A, row, num(t)); pen.dimH(x, y + A, x2, y + B, row + 8, num(L));
    return sheet(pen, x2 + 22, row + 12, s);
  },
  asks: [
    { id: 'lo', muc: 'Biet', name: () => 'Đường kính lỗ của bạc', unit: 'mm', value: (p) => p.d, wrong: (p) => [p.D, p.D1, p.d / 2, p.L], why: (p) => `Kích thước lỗ ghi Ø${num(p.d)}.` },
    { id: 'gach', muc: 'Biet', name: () => 'Các đường gạch gạch song song trên hình cắt', verb: 'biểu diễn', value: () => 'phần vật liệu bị mặt phẳng cắt cắt qua', wrong: () => ['bề mặt được mài bóng', 'phần lỗ rỗng bên trong bạc', 'đường bao khuất của bạc'], why: () => 'Kí hiệu gạch gạch dùng cho phần vật thể tiếp xúc với mặt phẳng cắt; phần lỗ rỗng để trắng.' },
    { id: 'dai', muc: 'Biet', name: () => 'Chiều dài toàn bộ của bạc', unit: 'mm', value: (p) => p.L, wrong: (p) => [p.L + p.t, p.D, p.D1, p.L - p.t], why: (p) => `Kích thước ngoài cùng ${num(p.L)} là chiều dài toàn bộ, đã gồm vai.` },
    { id: 'thanh', muc: 'Hieu', name: () => 'Bề dày thành bạc ở phần thân (không kể vai)', unit: 'mm', value: (p) => (p.D - p.d) / 2, wrong: (p) => [p.D - p.d, (p.D1 - p.d) / 2, (p.D1 - p.D) / 2, p.d / 2], why: (p) => `(${num(p.D)} − ${num(p.d)}) : 2 = ${num((p.D - p.d) / 2)} mm.` },
    { id: 'than', muc: 'Hieu', name: () => 'Chiều dài phần thân không có vai', unit: 'mm', value: (p) => p.L - p.t, wrong: (p) => [p.L, p.L + p.t, p.L - 2 * p.t, p.D], why: (p) => `${num(p.L)} − ${num(p.t)} = ${num(p.L - p.t)} mm.` },
    { id: 'tien', muc: 'VanDung', before: (p) => `Lỗ được khoan trước Ø${num(p.d0)}, sau đó tiện rộng đến kích thước trên bản vẽ, mỗi lần chạy dao có chiều sâu cắt ${num(p.a)} mm.`, name: () => 'Số lần chạy dao cần thực hiện', unit: 'lần', value: (p) => (p.d - p.d0) / 2 / p.a, wrong: (p) => { const n = (p.d - p.d0) / 2 / p.a; return [2 * n, n + 1, n - 1, n + 2]; }, why: (p) => `Lượng dư một phía: (${num(p.d)} − ${num(p.d0)}) : 2 = ${num((p.d - p.d0) / 2)} mm; số lần chạy dao: ${num((p.d - p.d0) / 2)} : ${num(p.a)} = ${num((p.d - p.d0) / 2 / p.a)}.` },
    { id: 'lap', muc: 'VanDung', before: (p) => `Bạc được ép vào lỗ xuyên của thân máy dày ${num(p.m)} mm cho đến khi vai tì sát mặt thân máy.`, name: () => 'Phần thân bạc nhô ra ở mặt bên kia', unit: 'mm', value: (p) => p.L - p.t - p.m, wrong: (p) => [p.L - p.m, p.L - p.t, p.t + p.m, p.m - p.t], why: (p) => `Thân bạc dài ${num(p.L)} − ${num(p.t)} = ${num(p.L - p.t)} mm; nhô ra ${num(p.L - p.t)} − ${num(p.m)} = ${num(p.L - p.t - p.m)} mm.` },
  ],
};

const diem = (x: number, y: number) => `(${num(x)}; ${num(y)})`;
const tam: Kind = {
  id: 'tam', name: 'Tấm bốn lỗ',
  intro: 'Tấm thép có bốn lỗ bố trí đối xứng qua hai trục của tấm như bản vẽ dưới đây (kích thước tính bằng mm).',
  fields: [f('A', 'Chiều dài tấm', 100, 150, 5), f('B', 'Chiều rộng tấm', 60, 90, 5), f('p', 'Khoảng cách tâm theo chiều dài', 50, 100, 5), f('q', 'Khoảng cách tâm theo chiều rộng', 25, 55, 5), f('d', 'Đường kính lỗ', 10, 18, 1), f('x', 'Khoan rộng thêm', 1, 4, 1)],
  check: (p) => (p.A - p.p) / 2 - p.d < 6 || (p.B - p.q) / 2 - p.d / 2 < 5 ? 'Lỗ quá sát mép tấm.' : p.q - p.d < 8 || p.p - p.d < 15 ? 'Các lỗ quá sát nhau.'
    : p.A - p.p === p.B - p.q ? 'Khoảng cách tới hai mép cần khác nhau.' : p.p <= p.q ? 'Khoảng cách tâm theo chiều dài phải lớn hơn theo chiều rộng.' : undefined,
  draw: ({ A, B, p, q, d }) => {
    const s = Math.min(70 / A, 44 / B), pen = new Pen(), k = (v: number) => v * s;
    const x = 22, y = 4, x1 = x + k(A), y1 = y + k(B), cx = x + k(A) / 2, cy = y + k(B) / 2, R = k(d) / 2;
    const [xa, xb, ya, yb] = [cx - k(p) / 2, cx + k(p) / 2, cy - k(q) / 2, cy + k(q) / 2];
    pen.path([[x, y], [x1, y], [x1, y1], [x, y1], [x, y]]);
    [xa, xb].forEach((u) => [ya, yb].forEach((v) => { pen.circle(u, v, R); pen.line(u - R - 2, v, u + R + 2, v, 'tam'); pen.line(u, v - R - 2, u, v + R + 2, 'tam'); }));
    pen.line(x - 3, cy, x1 + 3, cy, 'tam'); pen.line(cx, y - 3, cx, y1 + 3, 'tam');
    pen.dimH(xa, yb, xb, yb, y1 + 7, num(p)); pen.dimH(x, y1, x1, y1, y1 + 15, num(A));
    pen.dimV(xa, ya, xa, yb, x - 7, num(q)); pen.dimV(x, y, x, y1, x - 15, num(B));
    // Đường dẫn ghi lỗ
    const g = Math.PI / 4, [px, py] = [xb + R * Math.cos(g), ya + R * Math.sin(g)], [ex, ey] = [x1 + 5, py + (x1 + 5 - px) * 0.45], label = `4 lỗ Ø${num(d)}`;
    pen.arrow(px, py, Math.atan2(py - ey, px - ex)); pen.line(px, py, ex, ey, 'manh'); pen.line(ex, ey, ex + wide(label) + 2, ey, 'manh'); pen.text(ex + 1 + wide(label) / 2, ey - 0.9, label);
    return sheet(pen, ex + wide(label) + 5, y1 + 19, s);
  },
  asks: [
    { id: 'tam', muc: 'Biet', name: () => 'Khoảng cách tâm hai lỗ theo chiều dài tấm', unit: 'mm', value: (p) => p.p, wrong: (p) => [p.A, p.q, p.A - p.p, p.B], why: (p) => `Kích thước ${num(p.p)} ghi giữa hai đường tâm lỗ.` },
    { id: 'lo', muc: 'Biet', name: () => 'Đường kính mỗi lỗ trên tấm', unit: 'mm', value: (p) => p.d, wrong: (p) => [p.d / 2, 4, p.d * 2, p.d * 4], why: (p) => `Ghi chú “4 lỗ Ø${num(p.d)}”: có bốn lỗ, mỗi lỗ đường kính ${num(p.d)} mm.` },
    { id: 'mep', muc: 'Hieu', name: () => 'Khoảng cách từ tâm lỗ bên trái đến mép trái của tấm', unit: 'mm', value: (p) => (p.A - p.p) / 2, wrong: (p) => [p.A - p.p, (p.B - p.q) / 2, p.p / 2, p.A / 2], why: (p) => `Các lỗ đối xứng nên khoảng cách này là (${num(p.A)} − ${num(p.p)}) : 2 = ${num((p.A - p.p) / 2)} mm.` },
    { id: 'giua', muc: 'Hieu', name: () => 'Phần kim loại nằm giữa mép hai lỗ cạnh nhau theo chiều dài tấm', unit: 'mm', value: (p) => p.p - p.d, wrong: (p) => [p.p, p.p - 2 * p.d, p.p - p.d / 2, p.p + p.d], why: (p) => `Trừ hai bán kính, tức một đường kính: ${num(p.p)} − ${num(p.d)} = ${num(p.p - p.d)} mm.` },
    { id: 'toado', muc: 'VanDung', before: () => 'Khi lập trình khoan, người thợ lấy góc dưới bên trái của tấm làm gốc toạ độ, trục x theo chiều dài, trục y theo chiều rộng của tấm.', name: () => 'Toạ độ (x; y) của tâm lỗ phía trên bên phải', value: (p) => diem((p.A + p.p) / 2, (p.B + p.q) / 2), wrong: (p) => [diem(p.p, p.q), diem((p.A - p.p) / 2, (p.B - p.q) / 2), diem(p.A - p.p, p.B - p.q)], why: (p) => `x = (${num(p.A)} + ${num(p.p)}) : 2 = ${num((p.A + p.p) / 2)}; y = (${num(p.B)} + ${num(p.q)}) : 2 = ${num((p.B + p.q) / 2)}.` },
    { id: 'rong', muc: 'VanDung', before: (p) => `Khách hàng yêu cầu tăng đường kính các lỗ thêm ${num(p.x)} mm, vị trí tâm giữ nguyên.`, name: () => 'Phần kim loại còn lại giữa mép lỗ bên trái và mép trái của tấm', unit: 'mm', value: (p) => (p.A - p.p) / 2 - (p.d + p.x) / 2, wrong: (p) => [(p.A - p.p) / 2 - p.d - p.x, (p.A - p.p) / 2 - p.d / 2 - p.x, (p.A - p.p) / 2 - p.d / 2, (p.A - p.p) / 2], why: (p) => `Tâm lỗ cách mép (${num(p.A)} − ${num(p.p)}) : 2 = ${num((p.A - p.p) / 2)} mm; bán kính mới (${num(p.d)} + ${num(p.x)}) : 2 = ${num((p.d + p.x) / 2)} mm; còn lại ${num((p.A - p.p) / 2 - (p.d + p.x) / 2)} mm.` },
  ],
};

export const KINDS: Kind[] = [truc, gia, bac, tam];
export const kindOf = (id: string) => KINDS.find((k) => k.id === id)!;

/* ---------- Câu hỏi ---------- */
export interface DrawingSpec { kind: string; params: Params; asks: string[]; seed: number }

const show = (v: Value, unit?: string) => `${typeof v === 'number' ? num(v) : v}${unit ? ` ${unit}` : ''}`;
/** Ba phương án sai khác nhau và khác đáp án; không đủ ba thì bộ số này không dùng được cho câu hỏi đó. */
function wrongOf(ask: Ask, p: Params): Value[] {
  const right = show(ask.value(p));
  const seen = new Set([right]);
  return ask.wrong(p).filter((v) => { const s = show(v); if (seen.has(s) || (typeof v === 'number' && v <= 0)) return false; seen.add(s); return true; }).slice(0, 3);
}

/** Lời báo nếu bộ số không vẽ được hoặc làm phương án trùng nhau. */
export function paramError(kind: Kind, p: Params, asks: string[] = []): string | undefined {
  if (kind.fields.some(({ key }) => !Number.isFinite(p[key]) || p[key] <= 0)) return 'Mỗi ô cần một số lớn hơn 0.';
  const outside = kind.fields.find(({ key, min, max }) => p[key] < min * 0.6 || p[key] > max * 1.6);
  if (outside) return `${outside.name} nên trong khoảng ${num(outside.min)}–${num(outside.max)} để hình cân đối.`;
  return kind.check(p) ?? (asks.some((id) => wrongOf(kind.asks.find((a) => a.id === id)!, p).length < 3) ? 'Bộ số này làm các phương án trùng nhau. Hãy đổi một số.' : undefined);
}

export function randomParams(kind: Kind, asks: string[], r: Rng): Params {
  for (let i = 0; i < 4000; i++) {
    const p = Object.fromEntries(kind.fields.map(({ key, min, max, step }) => [key, min + Math.floor(r() * (Math.floor((max - min) / step + 1e-9) + 1)) * step]));
    if (!paramError(kind, p, asks)) return p;
  }
  throw new Error(`Chưa tìm được bộ số hợp lệ cho ${kind.name}.`);
}
export const newSpec = (kindId: string, asks: string[], seed: number): DrawingSpec => ({ kind: kindId, asks, seed, params: randomParams(kindOf(kindId), asks, rngOf(seed)) });

/** Bộ số của mã đề thứ `index`: mã gốc giữ nguyên, các mã sau khác nhau cả số lẫn đáp án (nếu đáp án là số). */
export function paramsFor(spec: DrawingSpec, index: number): Params {
  const kind = kindOf(spec.kind);
  const asks = spec.asks.map((id) => kind.asks.find((a) => a.id === id)!);
  const sign = (p: Params) => asks.map((a) => show(a.value(p))).join('|');
  const same = (a: Params, b: Params) => kind.fields.every(({ key }) => a[key] === b[key]);
  const used = [spec.params];
  for (let k = 1; k <= index; k++) {
    const r = rngOf(spec.seed * 131 + k);
    let p = randomParams(kind, spec.asks, r);
    for (let i = 0; i < 60 && used.some((u) => same(u, p) || sign(u) === sign(p)); i++) p = randomParams(kind, spec.asks, r);
    used.push(p);
  }
  return used[index];
}

/** Câu hỏi hỏi được ở dạng và mức cần dùng. */
export const asksFor = (kind: Kind, muc: CognitiveLevel, type: 'NLC' | 'DS' | 'TLN') =>
  kind.asks.filter((a) => a.muc === muc && (type !== 'TLN' || !!a.unit && a.id !== 'hop'));

/** Chọn bốn ý Đúng – Sai theo đúng mức của từng ý; thiếu câu hỏi ở mức nào thì trả undefined. */
export function pickStatements(kind: Kind, levels: CognitiveLevel[], seed: number): string[] | undefined {
  const r = rngOf(seed), left = new Map<CognitiveLevel, Ask[]>();
  const ids = levels.map((muc) => {
    if (!left.has(muc)) left.set(muc, shuffled(asksFor(kind, muc, 'DS'), r));
    return left.get(muc)!.pop()?.id;
  });
  return ids.every(Boolean) ? ids as string[] : undefined;
}

const sentence = (a: Ask, p: Params, v: Value) => `${a.before ? `${a.before(p)} ` : ''}${a.name(p)} ${a.verb ?? 'là'} ${show(v, a.unit)}.`;

export interface Written { question: string; options?: string[]; correctAnswer: string; explanation: string; subItems?: NonNullable<QuestionItem['subItems']> }

/** Viết câu hỏi và đáp án của mã đề thứ `index`. */
export function writeQuestion(spec: DrawingSpec, type: 'NLC' | 'DS' | 'TLN', index = 0): { params: Params; written: Written } {
  const kind = kindOf(spec.kind), p = paramsFor(spec, index), r = rngOf(spec.seed * 977 + index);
  const asks = spec.asks.map((id) => kind.asks.find((a) => a.id === id)!);
  if (type === 'DS') {
    let truth = asks.map(() => r() < 0.5);
    if (truth.every((x) => x === truth[0])) truth = truth.map((x, i) => (i === index % truth.length ? !x : x));   // không để cả câu toàn Đúng hoặc toàn Sai
    const subItems = asks.map((a, i) => {
      const label = 'abcd'[i] as 'a', wrong = wrongOf(a, p);
      return { id: label, label, isCorrect: truth[i], statement: sentence(a, p, truth[i] ? a.value(p) : wrong[Math.floor(r() * wrong.length)]), explanation: a.why(p) };
    });
    return { params: p, written: { question: kind.intro, subItems, correctAnswer: subItems.map((s) => `${s.label}: ${s.isCorrect ? 'Đ' : 'S'}`).join(', '), explanation: subItems.map((s) => `${s.label}) ${s.explanation}`).join(' ') } };
  }
  const [a] = asks, stem = `${kind.intro}${a.before ? ` ${a.before(p)}` : ''} ${a.name(p)}`;
  if (type === 'TLN') return { params: p, written: { question: `${stem} bằng bao nhiêu ${a.unit}?`, correctAnswer: show(a.value(p)), explanation: a.why(p) } };
  const values = shuffled([a.value(p), ...wrongOf(a, p)], r);
  return { params: p, written: { question: `${stem} ${a.verb ?? 'là'}`, options: values.map((v) => `${show(v, a.unit)}.`), correctAnswer: 'ABCD'[values.findIndex((v) => show(v) === show(a.value(p)))], explanation: a.why(p) } };
}
