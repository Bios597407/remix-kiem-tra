'use strict';
/* Một nguồn dữ liệu duy nhất: mọi số trong ma trận (xem trước và Word) đều do build() tính ra. */
const LV = ['Biết', 'Hiểu', 'Vận dụng'];
const TL = [ {id:'C1', lv:0, pt:1}, {id:'C2a', lv:1, pt:0.5}, {id:'C2b', lv:2, pt:0.5}, {id:'C3', lv:2, pt:1} ];

const sum = a => a.reduce((x, y) => x + y, 0);
function fmt(v) {                       // 2 -> "2,0"; 0.75 -> "0,75"; 0 -> ""
  if (!v) return '';
  const s = (Math.round(v * 100) / 100).toString();
  return (s.includes('.') ? s : s + '.0').replace('.', ',');
}
const pct = v => (Math.round(v * 1000) / 10).toString().replace('.', ',');   // v là phần của 1
const units = S => S.chapters.flatMap((c, ci) => c.units.map((u, k) => ({u, c, ci, k})));

/* Xếp các ý Đúng–Sai vào 4 câu: nội dung đủ 4 ý thì trọn một câu, phần lẻ gộp vào câu còn lại. */
function packDS(list) {
  const blocks = [], rest = [];
  list.forEach(({u}, i) => {
    const left = u.d.slice();
    while (sum(left) >= 4) {
      const take = [0, 0, 0];
      const grab = l => { take[l]++; left[l]--; };
      [0, 1, 2].forEach(l => { if (left[l] > 0 && sum(take) < 4) grab(l); });
      while (sum(take) < 4) grab([0, 1, 2].find(l => left[l] > 0));
      blocks.push([0, 1, 2].flatMap(l => Array(take[l]).fill({i, l})));
    }
    [0, 1, 2].forEach(l => { for (let n = 0; n < left[l]; n++) rest.push({i, l}); });
  });
  for (let n = 0; n < rest.length; n += 4) blocks.push(rest.slice(n, n + 4));
  return blocks;
}

function build(S) {
  const list = units(S);
  let q = 0;
  const blocks = packDS(list);
  const rows = list.map(({u, c, ci, k}, i) => {
    const nlc = [0, 1, 2].map(l => {
      const nums = Array.from({length: u.n[l]}, () => ++q);
      return u.n[l] ? [String(u.n[l]), 'C' + nums.join(',')] : [''];
    });
    const ds = [0, 1, 2].map(l => {
      if (!u.d[l]) return [''];
      const codes = [];
      blocks.forEach((b, bi) => {
        const letters = b.map((y, j) => (y.i === i && y.l === l ? 'abcd'[j] : null)).filter(Boolean);
        if (letters.length) codes.push('C' + (bi + 1) + ': ' + letters.join(','));
      });
      return [String(u.d[l]), ...codes];
    });
    const tlItems = TL.filter((_, t) => S.tl[t] === i);
    const tl = [0, 1, 2].map(l => {
      const x = tlItems.filter(t => t.lv === l);
      return x.length ? [String(x.length), x.map(t => t.id).join(', ')] : [''];
    });
    const pts = [0, 1, 2].map(l => 0.25 * (u.n[l] + u.d[l]) + sum(tlItems.filter(t => t.lv === l).map(t => t.pt)));
    return {ci, k, size: c.units.length, tt: k ? '' : String(ci + 1), chap: k ? '' : c.name,
            name: u.name, nlc, ds, tl, pts, total: sum(pts)};
  });
  const col = f => [0, 1, 2].map(f);
  const nN = col(l => sum(list.map(x => x.u.n[l])));
  const nD = col(l => sum(list.map(x => x.u.d[l])));
  const nT = col(l => TL.filter((t, ti) => t.lv === l && S.tl[ti] >= 0 && S.tl[ti] < list.length).length);
  const lvPts = col(l => sum(rows.map(r => r.pts[l])));
  const info = `Môn: ${S.mon}  |  Phạm vi: ${S.phamvi}  |  Thời gian: ${S.phut} phút  |  Tổng điểm: 10`;
  return {info, rows, nN, nD, nT, all: col(l => nN[l] + nD[l] + nT[l]), lvPts, blocks};
}

function check(S) {
  const m = build(S), e = [];
  const list = units(S);
  if (!S.mon.trim() || !S.phamvi.trim()) e.push('Chưa nhập Môn hoặc Phạm vi.');
  if (!(S.phut > 0)) e.push('Thời gian phải lớn hơn 0.');
  if (!list.length) e.push('Chưa có nội dung nào.');
  if (S.chapters.some(c => !c.name.trim() || !c.units.length)) e.push('Có chủ đề thiếu tên hoặc chưa có nội dung.');
  if (list.some(x => !x.u.name.trim())) e.push('Có nội dung chưa đặt tên.');
  if (sum(m.nN) !== 12) e.push(`Nhiều lựa chọn đang có ${sum(m.nN)} câu, phải đúng 12.`);
  if (sum(m.nD) !== 16) e.push(`Đúng – Sai đang có ${sum(m.nD)} ý, phải đúng 16 (4 câu × 4 ý).`);
  if (sum(m.nT) !== 4) e.push('Có ý tự luận chưa được gán vào nội dung.');
  [4, 3, 3].forEach((t, l) => { if (Math.abs(m.lvPts[l] - t) > 1e-9) e.push(`Mức ${LV[l]} đang ${fmt(m.lvPts[l]) || '0'} điểm, phải là ${fmt(t)}.`); });
  m.rows.forEach(r => { if (!r.total) e.push(`Nội dung "${r.name}" chưa có câu nào.`); });
  return e;
}

/* Gợi ý chia câu theo số tiết. Chỉ là gợi ý, giáo viên sửa được từng ô. */
function autoFill(S) {
  const list = units(S);
  const tiet = list.map(x => Math.max(Number(x.u.periods) || 0, 0));
  const all = sum(tiet) || list.length;
  const need = tiet.map(t => (sum(tiet) ? t : 1) / all * 10);
  list.forEach(x => { x.u.n = [0, 0, 0]; x.u.d = [0, 0, 0]; });
  const best = score => need.map((_, i) => i).sort((a, b) => need[b] - need[a] || score(a) - score(b) || a - b)[0];
  const load = i => sum(list[i].u.n) + sum(list[i].u.d);
  const c1 = best(load); need[c1] -= 1;
  const c2 = best(load); need[c2] -= 1;
  const c3 = best(load); need[c3] -= 1;
  S.tl = [c1, c2, c2, c3];
  [['d', [6, 6, 4]], ['n', [6, 4, 2]]].forEach(([key, quota]) => {
    [2, 1, 0].forEach(l => {
      for (let s = 0; s < quota[l]; s++) {
        const i = best(j => list[j].u[key][l] * 10 + load(j));
        list[i].u[key][l]++; need[i] -= 0.25;
      }
    });
  });
}

/* ---------- Điền vào chính file mẫu ---------- */
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const kids = (el, n) => Array.from(el.childNodes).filter(c => c.nodeType === 1 && c.localName === n);

function setText(p, text) {
  const ts = Array.from(p.getElementsByTagNameNS(W, 't'));
  ts.forEach((t, i) => { t.textContent = i ? '' : text; });
  if (ts.length) ts[0].setAttribute('xml:space', 'preserve');
}

function fillDocument(doc, S, proto) {
  const m = build(S);
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  setText(kids(body, 'p')[1], m.info);
  const tbl = doc.getElementsByTagNameNS(W, 'tbl')[0];
  const trs = kids(tbl, 'tr');
  const first = trs[4].cloneNode(true);
  const tail = trs[7];
  const pNum = kids(kids(first, 'tc')[3], 'p')[0].cloneNode(true);
  const pCode = kids(kids(first, 'tc')[3], 'p')[1].cloneNode(true);
  [4, 5, 6].forEach(i => tbl.removeChild(trs[i]));

  const fill = (tc, lines, base, code) => {
    kids(tc, 'p').forEach(p => tc.removeChild(p));
    const values = lines.filter(x => x !== '');
    if (!values.length) { tc.appendChild(base.empty.cloneNode(true)); return; }
    values.forEach((v, i) => {
      const p = (i && code ? code : base.full).cloneNode(true);
      setText(p, v); tc.appendChild(p);
    });
  };
  const emptyP = kids(kids(first, 'tc')[5], 'p')[0];
  const own = i => ({full: kids(kids(first, 'tc')[i], 'p')[0], empty: emptyP});
  const num = {full: pNum, empty: emptyP};
  const border = (tc, side, on) => {
    const b = tc.getElementsByTagNameNS(W, 'tcBorders')[0];
    const e = kids(b, side)[0];
    e.setAttributeNS(W, 'w:val', on ? 'single' : 'none');
    e.setAttributeNS(W, 'w:sz', on ? '4' : '0');
    e.setAttributeNS(W, 'w:color', on ? '000000' : 'FFFFFF');
  };

  m.rows.forEach(r => {
    const tr = first.cloneNode(true);
    const c = kids(tr, 'tc');
    fill(c[0], [r.tt], own(0));
    fill(c[1], [r.chap], own(1));
    fill(c[2], [r.name], own(2));
    [...r.nlc, ...r.ds].forEach((lines, j) => fill(c[3 + j], lines, num, pCode));
    [9, 10, 11].forEach(j => fill(c[j], [''], num));
    r.tl.forEach((lines, j) => fill(c[12 + j], lines, num, pCode));
    r.pts.forEach((v, j) => fill(c[15 + j], [fmt(v)], own(15)));
    fill(c[18], [pct(r.total / 10)], own(18));
    [0, 1].forEach(j => { border(c[j], 'top', r.k === 0); border(c[j], 'bottom', r.k === r.size - 1); });
    tbl.insertBefore(tr, tail);
  });

  const cnt = kids(tail, 'tc');
  [...m.nN, ...m.nD, '', '', '', ...m.nT, ...m.all].forEach((v, j) => {
    if (v !== '') setText(kids(cnt[1 + j], 'p')[0], String(v));
  });
  [8, 9].forEach(ri => {
    const c = kids(trs[ri], 'tc');
    m.lvPts.forEach((v, l) => setText(kids(c[5 + l], 'p')[0], ri === 8 ? fmt(v) : pct(v / 10)));
  });
  return doc;
}

if (typeof module !== 'undefined') module.exports = {build, check, autoFill, fmt, pct};
