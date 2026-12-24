/*
 * Chia câu vào nội dung. Mỗi câu là một khối (Đúng – Sai: cả 4 ý; tự luận: cả các ý) có điểm và mức cố định;
 * tìm cách xếp khối vào nội dung sao cho điểm từng nội dung sát số tiết nhất trên TOÀN ĐỀ, rồi mới đánh số câu.
 */
import type { CauItem, ChuDeItem, CognitiveLevel, LuatConfig, NoiDungItem, QuestionType } from '../types/exam';

const LEVELS: CognitiveLevel[] = ['Biet', 'Hieu', 'VanDung'];
const TYPES: QuestionType[] = ['NLC', 'DS', 'TLN', 'TL'];
type Dist = Record<CognitiveLevel, number>;
export interface TypeLevelPlan { nlcDist: Dist; dsDist: Dist; tlnDist: Dist; tlDist: Dist }

interface Block { type: QuestionType; parts: Array<{ muc: CognitiveLevel; diem: number }>; split: boolean; score: number; from: number; pair?: Block }

/** Cấu trúc 12 – 4 – 0 – 3 (4 – 3 – 3 điểm): đúng quy luật của file mẫu ma trận RÚT GỌN. */
export const isTemplateStructure = (l: LuatConfig) =>
  l.nlcCount === 12 && l.nlcPrice === 0.25 && l.dsCount === 4 && l.dsSubItems === 4 && l.dsPricePerSub === 0.25
  && !l.tlnCount && l.tlCount === 3 && l.tlUnit === 'cau' && l.tlPrice === 1
  && l.bietTarget === 4 && l.hieuTarget === 3 && l.vanDungTarget === 3;

const [B, H, V] = LEVELS;
const TEMPLATE = {
  nlc: { Biet: 6, Hieu: 4, VanDung: 2 } as Dist,
  ds: [[B, B, H, H], [B, B, H, V], [B, H, H, V], [B, H, V, V]],
  tl: [[{ muc: B, diem: 1 }], [{ muc: H, diem: 0.5 }, { muc: V, diem: 0.5 }], [{ muc: V, diem: 1 }]],
};

/** Trải số ý mỗi mức ra các câu Đúng – Sai để câu nào cũng đi từ dễ đến khó, câu sau khó hơn câu trước. */
function mixTrueFalse(dist: Dist, count: number, size: number): CognitiveLevel[][] {
  const share = (total: number, i: number) => Math.floor(total / count) + (i < total % count ? 1 : 0);
  return Array.from({ length: count }, (_, i) => {
    const easy = share(dist.Biet * size, i);
    const hard = share(dist.VanDung * size, count - 1 - i);
    return [...Array(easy).fill(B), ...Array(size - easy - hard).fill(H), ...Array(hard).fill(V)];
  });
}

function blocksOf(luat: LuatConfig, plan: TypeLevelPlan, unitCount: number): Block[] {
  const template = isTemplateStructure(luat);
  const make = (type: QuestionType, parts: Block['parts'], split = false): Block =>
    ({ type, parts, split, score: parts.reduce((s, p) => s + p.diem, 0), from: 0 });
  const single = (type: QuestionType, dist: Dist, diem: number) =>
    LEVELS.flatMap((muc) => Array.from({ length: dist[muc] }, () => make(type, [{ muc, diem }])));
  const ds = template ? TEMPLATE.ds : mixTrueFalse(plan.dsDist, luat.dsCount, luat.dsSubItems || 4);
  const dsBlocks = ds.map((levels) => make('DS', levels.map((muc) => ({ muc, diem: luat.dsPricePerSub })), true));
  // File mẫu: mỗi bài có câu Đúng – Sai riêng, câu cuối còn dư thì ghép hai bài (ý a ở bài trước, các ý sau ở bài sau)
  if (template && unitCount > 1 && unitCount < dsBlocks.length) {
    const { parts } = dsBlocks.pop()!;
    const head = make('DS', parts.slice(0, 1), true), rest = { ...make('DS', parts.slice(1), true), from: 1 };
    head.pair = rest; rest.pair = head;
    dsBlocks.push(head, rest);
  }
  return [
    ...single('NLC', template ? TEMPLATE.nlc : plan.nlcDist, luat.nlcPrice),
    ...dsBlocks,
    ...single('TLN', plan.tlnDist, luat.tlnPrice),
    ...(template ? TEMPLATE.tl.map((parts) => make('TL', parts, parts.length > 1)) : single('TL', plan.tlDist, luat.tlPrice)),
  ];
}

/** Mức cao nhất mà YCCĐ của nội dung cho phép hỏi (0 Biết, 1 Hiểu, 2 Vận dụng). */
const ceiling = (nd: NoiDungItem) => Math.max(-1, ...nd.yccd.filter((y) => !y.noiDung?.includes('THIẾU YCCĐ')).map((y) => LEVELS.indexOf(y.mucToiDa)));

export function allocate(chuDeList: ChuDeItem[], luat: LuatConfig, plan: TypeLevelPlan): CauItem[] {
  const units = chuDeList.flatMap((cd) => (cd.noiDung ?? []).map((nd) => ({ chuDeId: cd.id, nd, top: ceiling(nd) })));
  const blocks = blocksOf(luat, plan, units.length);
  // Hai nửa của câu ghép tính chung là một câu
  const share1 = (b: Block) => (b.pair ? b.parts.length / (b.parts.length + b.pair.parts.length) : 1);
  const weights = units.map((u) => (u.nd.trongSo > 0 ? u.nd.trongSo : 1));
  const share = weights.map((w) => w / weights.reduce((a, b) => a + b, 0));
  const total = blocks.reduce((s, b) => s + b.score, 0);
  const amount = TYPES.map((type) => blocks.filter((b) => b.type === type).reduce((n, b) => n + share1(b), 0));
  const load = units.map(() => ({ score: 0, over: 0, types: [0, 0, 0, 0], levels: [0, 0, 0], cells: [0, 0, 0] }));
  const levelPoints = LEVELS.map((_, l) => blocks.reduce((s, b) => s + b.parts.reduce((x, p) => x + (LEVELS.indexOf(p.muc) === l ? p.diem : 0), 0), 0));

  const choices = LEVELS.map((muc) => blocks.filter((b) => b.type === 'NLC' && b.parts[0].muc === muc).length);

  // Ưu tiên lần lượt: không hỏi quá mức của YCCĐ, điểm sát số tiết, không bỏ trống bài, dạng và mức trải đều
  const cost = (i: number) => {
    const u = load[i];
    return u.over * 400 + (((u.score - total * share[i]) / 0.25) ** 2) * 10 + (u.score ? 0 : 60)
      + u.types.reduce((s, n, t) => s + (n - amount[t] * share[i]) ** 2 + (!n && amount[t] >= units.length ? 40 : 0), 0) * 2
      + u.levels.reduce((s, n, l) => s + (n - levelPoints[l] * share[i]) ** 2, 0) * 4
      + u.cells.reduce((s, n, l) => s + (n - choices[l] * share[i]) ** 2, 0) * 4;
  };
  const head = blocks.find((b) => b.pair && !b.from);
  const where = new Map<Block, number>();
  /** Câu ghép phải nằm ở hai bài khác nhau, ý a ở bài đứng trước. */
  const linkCost = () => (head && where.has(head) && where.has(head.pair!) && where.get(head)! >= where.get(head.pair!)! ? 5000 : 0);
  const put = (b: Block, i: number, sign: 1 | -1) => {
    if (sign > 0) where.set(b, i); else where.delete(b);
    const u = load[i];
    u.score += sign * b.score;
    u.types[TYPES.indexOf(b.type)] += sign * share1(b);
    if (b.type === 'NLC') u.cells[LEVELS.indexOf(b.parts[0].muc)] += sign;
    b.parts.forEach((p) => {
      const l = LEVELS.indexOf(p.muc);
      u.levels[l] += sign * p.diem;
      if (l > units[i].top) u.over += sign;
    });
  };
  let at = new Map<Block, number>();
  const pairCost = (i: number, j: number) => cost(i) + (i === j ? 0 : cost(j)) + linkCost();

  // Thử nhiều thứ tự xếp (cố định, nên cùng dữ liệu luôn ra cùng ma trận) và giữ cách tốt nhất
  let bestCost = Infinity, bestAt = at;
  for (let turn = 0; turn < (units.length > 10 ? 4 : 16); turn++) {
    let seed = turn;
    const key = new Map(blocks.map((b) => [b, turn ? (seed = (seed * 9301 + 49297) % 233280) : 0]));
    const order = [...blocks].sort((a, b) => b.score - a.score || key.get(a)! - key.get(b)!);
    order.forEach((b) => {
      let best = 0, bestGain = Infinity;
      units.forEach((_, i) => {
        const before = cost(i);
        put(b, i, 1);
        const gain = cost(i) - before + linkCost();
        put(b, i, -1);
        if (gain < bestGain - 1e-9) { best = i; bestGain = gain; }
      });
      put(b, best, 1);
      at.set(b, best);
    });
    // Cải thiện dần: chuyển một câu, hoặc đổi chỗ hai câu, đến khi không còn cách nào tốt hơn
    for (let improved = true, guard = 0; improved && guard < 200; guard++) {
      improved = false;
      blocks.forEach((a, x) => {
        units.forEach((_, j) => {
          const i = at.get(a)!;
          if (i === j) return;
          const before = pairCost(i, j);
          put(a, i, -1); put(a, j, 1);
          if (pairCost(i, j) < before - 1e-9) { at.set(a, j); improved = true; } else { put(a, j, -1); put(a, i, 1); }
        });
        blocks.slice(x + 1).forEach((b) => {
          const i = at.get(a)!, j = at.get(b)!;
          if (i === j) return;
          const before = pairCost(i, j);
          put(a, i, -1); put(b, j, -1); put(a, j, 1); put(b, i, 1);
          if (pairCost(i, j) < before - 1e-9) { at.set(a, j); at.set(b, i); improved = true; } else {
            put(a, j, -1); put(b, i, -1); put(a, i, 1); put(b, j, 1);
          }
        });
      });
    }
    const result = units.reduce((s, _, i) => s + cost(i), linkCost());
    if (result < bestCost - 1e-9) { bestCost = result; bestAt = new Map(at); }
    blocks.forEach((b) => put(b, at.get(b)!, -1));
  }
  at = bestAt;

  // Đánh số như file mẫu: theo thứ tự nội dung, trong mỗi nội dung từ dễ đến khó; YCCĐ dùng luân phiên
  const used = new Map<string, number>();
  const pick = (nd: NoiDungItem, muc: CognitiveLevel): string[] => {
    const l = LEVELS.indexOf(muc);
    const own = nd.yccd.filter((y) => y.mucToiDa === muc);
    const higher = nd.yccd.filter((y) => LEVELS.indexOf(y.mucToiDa) > l);
    const pool = own.length ? own : higher;
    if (!pool.length) return [];
    const count = (y: { ma: string }) => used.get(`${nd.id}|${y.ma}`) ?? 0;
    const chosen = pool.reduce((a, b) => (count(b) < count(a) ? b : a));
    used.set(`${nd.id}|${chosen.ma}`, count(chosen) + 1);
    return [chosen.ma];
  };
  const hardness = (b: Block) => b.parts.reduce((s, p) => s + LEVELS.indexOf(p.muc) * p.diem, 0);
  return TYPES.flatMap((type) => blocks.filter((b) => b.type === type)
    .sort((a, b) => Number(!!a.pair) - Number(!!b.pair) || a.from - b.from || at.get(a)! - at.get(b)! || hardness(a) - hardness(b))
    .flatMap((b, order) => {
      const n = order - (b.from ? 1 : 0);          // nửa sau của câu ghép mang cùng số câu với nửa đầu
      const { chuDeId, nd } = units[at.get(b)!];
      return b.parts.map((p, k): CauItem => {
        const y = b.split ? ('abcd'[k + b.from] as CauItem['y']) : undefined;
        return {
          id: `${type}${n + 1}${y ? `_${y}` : ''}`, noiDungId: nd.id, chuDeId, dang: type, muc: p.muc, cauSo: n + 1,
          ...(y ? { y } : {}), diem: p.diem, maYCCD: pick(nd, p.muc), nguon: `Nguồn tài liệu ${nd.ten}`,
        };
      });
    }));
}
