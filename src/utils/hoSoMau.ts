/*
 * Ma trận và bản đặc tả theo ĐÚNG file mẫu của giáo viên (src/assets/ma-tran-mau.docx, dac-ta-mau.docx).
 * Điền dữ liệu của app vào chính XML của file mẫu; màn hình và file Word dùng chung một kết quả.
 * Khi đổi file mẫu: thay file .docx và giải nén lại word/document.xml thành file .xml cùng tên.
 */
import JSZip from 'jszip';
import maTranXml from '../assets/ma-tran-mau.xml?raw';
import maTranUrl from '../assets/ma-tran-mau.docx?url';
import dacTaXml from '../assets/dac-ta-mau.xml?raw';
import dacTaUrl from '../assets/dac-ta-mau.docx?url';
import type { CauItem, ChuDeItem, CognitiveLevel, ExamConfig, LuatConfig, NoiDungItem, QuestionType } from '../types/exam';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const LEVELS: CognitiveLevel[] = ['Biet', 'Hieu', 'VanDung'];
const kids = (el: Element, name: string) => Array.from(el.children).filter((c) => c.localName === name);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const fmt = (v: number) => {
  if (!v) return '';
  const s = String(Math.round(v * 100) / 100);
  return (s.includes('.') ? s : s + '.0').replace('.', ',');
};
const pct = (points: number) => String(Math.round(points * 100) / 10).replace('.', ',');
const texts = (el: Element) => Array.from(el.getElementsByTagNameNS(W, 't'));
function setText(p: Element, value: string) {
  texts(p).forEach((t, i) => { t.textContent = i ? '' : value; if (!i) t.setAttribute('xml:space', 'preserve'); });
}

export type LoaiHoSo = 'maTran' | 'dacTa';
const TEMPLATES = {
  maTran: { xml: maTranXml, url: maTranUrl, file: 'Ma_tran' },
  dacTa: { xml: dacTaXml, url: dacTaUrl, file: 'Dac_ta' },
};
const LEVEL_NAMES = { Biet: 'Biết', Hieu: 'Hiểu', VanDung: 'Vận dụng' };

export interface HoSoInput {
  chuDeList: ChuDeItem[];
  cauList: CauItem[];
  luat?: LuatConfig;
  config?: ExamConfig;
}

/** Ghi số thứ tự câu của một ô: NLC/TLN "C1,2"; Đúng–Sai "C1: a,b"; Tự luận "C1, C2a". */
function codes(type: QuestionType, list: CauItem[]): string[] {
  const nums = Array.from(new Set(list.map((c) => c.cauSo || 1))).sort((a, b) => a - b);
  const letters = (n: number) => list.filter((c) => (c.cauSo || 1) === n && c.y).map((c) => c.y as string).sort();
  if (type === 'DS') return nums.map((n) => `C${n}: ${letters(n).join(',')}`);
  if (type === 'TL') return [nums.map((n) => (letters(n).length ? letters(n).map((y) => `C${n}${y}`).join(', ') : `C${n}`)).join(', ')];
  return ['C' + nums.join(',')];
}

/**
 * YCCĐ ghi dưới một mức của bản đặc tả: các YCCĐ giáo viên xếp ở đúng mức đó.
 * Nội dung có câu ở mức này mà không có YCCĐ cùng mức thì ghi YCCĐ (mức gần nhất) mà các câu đó đang đo.
 */
function yccdAt(nd: NoiDungItem, level: CognitiveLevel, questions: CauItem[]): string[] {
  if (!questions.length) return ['Không đánh giá ở nội dung này.'];
  const own = nd.yccd.filter((y) => y.mucToiDa === level);
  if (own.length) return own.map((y) => y.noiDung);
  const used = nd.yccd.filter((y) => questions.some((q) => q.maYCCD?.includes(y.ma)));
  const nearest = Math.min(...used.map((y) => LEVELS.indexOf(y.mucToiDa)));
  return used.length
    ? used.filter((y) => LEVELS.indexOf(y.mucToiDa) === nearest).map((y) => y.noiDung)
    : ['(Chưa nhập yêu cầu cần đạt cho mức này)'];
}

export function buildHoSoDocument(loai: LoaiHoSo, { chuDeList, cauList, config }: HoSoInput): Document {
  const spec = loai === 'dacTa';
  const q0 = spec ? 4 : 3;              // cột đầu tiên ghi số câu
  const doc = new DOMParser().parseFromString(TEMPLATES[loai].xml, 'application/xml');
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  const paragraphs = kids(body, 'p');
  const tbl = doc.getElementsByTagNameNS(W, 'tbl')[0];
  const trs = kids(tbl, 'tr');

  const units = chuDeList.flatMap((chuDe) => chuDe.noiDung.map((nd, k) => ({ chuDe, nd, k, size: chuDe.noiDung.length })));
  const ids = new Set(units.map((u) => u.nd.id));
  const used = cauList.filter((c) => ids.has(c.noiDungId));
  const of = (type: QuestionType, level?: CognitiveLevel, noiDungId?: string) => used.filter((c) =>
    c.dang === type && (!level || c.muc === level) && (!noiDungId || c.noiDungId === noiDungId));
  const points = (list: CauItem[]) => Math.round(sum(list.map((c) => c.diem || 0)) * 100) / 100;

  // Dòng thông tin dưới tiêu đề
  if (config) {
    const names = units.map((u) => u.nd.ten);
    setText(paragraphs[1], `Môn: ${config.subject} ${config.grade}${config.textbook ? ` – ${config.textbook}` : ''}  |  Phạm vi: ${names.join('; ')}  |  Thời gian: ${config.durationMinutes} phút  |  Tổng điểm: ${fmt(points(used)).replace(',0', '') || '0'}`);
    if (spec) setText(paragraphs[2], `Căn cứ: ma trận đề đã duyệt (Công đoạn 1) và yêu cầu cần đạt của chương trình môn ${config.subject}`);
  }

  // Các dòng nội dung: nhân bản đúng dòng dữ liệu của file mẫu
  const first = trs[4].cloneNode(true) as Element;
  const tail = trs[7];
  const sample = (i: number) => kids(kids(first, 'tc')[i], 'p');
  const pNum = sample(q0)[0], pCode = sample(q0)[1], empty = sample(q0 + 2)[0];
  const [pLevel, pYccd] = spec ? sample(3) : [];
  [4, 5, 6].forEach((i) => tbl.removeChild(trs[i]));
  const fill = (tc: Element, lines: string[], base: Element, next: Element = base) => {
    kids(tc, 'p').forEach((p) => tc.removeChild(p));
    const values = lines.filter(Boolean);
    if (!values.length) { tc.appendChild(empty.cloneNode(true)); return; }
    values.forEach((v, i) => {
      const p = (i ? next : base).cloneNode(true) as Element;
      setText(p, v);
      tc.appendChild(p);
    });
  };
  const border = (tc: Element, side: 'top' | 'bottom', on: boolean) => {
    const edge = kids(tc.getElementsByTagNameNS(W, 'tcBorders')[0], side)[0];
    edge.setAttributeNS(W, 'w:val', on ? 'single' : 'none');
    edge.setAttributeNS(W, 'w:sz', on ? '4' : '0');
    edge.setAttributeNS(W, 'w:color', on ? '000000' : 'FFFFFF');
  };
  let chapter = 0;
  units.forEach(({ chuDe, nd, k, size }) => {
    if (!k) chapter++;
    const tr = first.cloneNode(true) as Element;
    const c = kids(tr, 'tc');
    const own = (i: number) => sample(i)[0];
    fill(c[0], [k ? '' : String(chapter)], own(0));
    fill(c[1], [k ? '' : chuDe.ten], own(1));
    fill(c[2], [nd.ten], own(2));
    if (spec) {
      kids(c[3], 'p').forEach((p) => c[3].removeChild(p));
      const add = (base: Element, value: string) => {
        const p = base.cloneNode(true) as Element;
        setText(p, value);
        c[3].appendChild(p);
      };
      LEVELS.forEach((level) => {
        add(pLevel, `${LEVEL_NAMES[level]}:`);
        yccdAt(nd, level, used.filter((x) => x.noiDungId === nd.id && x.muc === level)).forEach((y) => add(pYccd, `– ${y}`));
      });
    }
    (['NLC', 'DS', 'TLN', 'TL'] as QuestionType[]).forEach((type, t) => LEVELS.forEach((level, l) => {
      const list = of(type, level, nd.id);
      fill(c[q0 + t * 3 + l], list.length ? [String(list.length), ...codes(type, list)] : [], pNum, pCode);
    }));
    if (!spec) {
      const inUnit = used.filter((x) => x.noiDungId === nd.id);
      LEVELS.forEach((level, l) => fill(c[15 + l], [fmt(points(inUnit.filter((x) => x.muc === level)))], own(15)));
      fill(c[18], [pct(points(inUnit))], own(18));
    }
    [0, 1].forEach((j) => { border(c[j], 'top', k === 0); border(c[j], 'bottom', k === size - 1); });
    tbl.insertBefore(tr, tail);
  });

  // Ba dòng tổng
  const count = kids(tail, 'tc');
  const byTypeLevel = (['NLC', 'DS', 'TLN', 'TL'] as QuestionType[]).flatMap((type) => LEVELS.map((level) => of(type, level).length));
  const byLevel = LEVELS.map((level) => used.filter((c) => c.muc === level).length);
  [...byTypeLevel, ...(spec ? [] : byLevel)].forEach((v, j) => {
    const p = kids(count[1 + j], 'p')[0];
    if (texts(p).length) setText(p, v ? String(v) : '');
    else if (v) {                       // ô Trả lời ngắn trong mẫu để trống, chưa có chữ
      const filled = kids(count[1], 'p')[0].cloneNode(true) as Element;
      setText(filled, String(v));
      count[1 + j].replaceChild(filled, p);
    }
  });
  // Chỉ thay chữ đầu tiên để giữ số chú thích nhỏ (3, 5) của file mẫu
  const first_t = (tc: Element, v: string) => { texts(tc)[0].textContent = v; };
  const typePoints = (['NLC', 'DS', 'TLN', 'TL'] as QuestionType[]).map((type) => points(of(type)));
  const levelPoints = LEVELS.map((level) => points(used.filter((c) => c.muc === level)));
  [8, 9].forEach((ri) => {
    const c = kids(trs[ri], 'tc');
    const show = (v: number) => (ri === 8 ? fmt(v) || '0' : pct(v));
    typePoints.forEach((v, t) => first_t(c[1 + t], t === 2 && !v ? (ri === 8 ? 'Không dùng' : '–') : show(v)));
    if (!spec) levelPoints.forEach((v, l) => first_t(c[5 + l], show(v)));
  });

  // Chú thích và "Cách ghi": các con số phải theo đúng đề đang lập
  const note = (start: string) => paragraphs.find((p) => texts(p).map((t) => t.textContent).join('').trimStart().startsWith(start));
  const note3 = note('3 ');
  if (note3) {
    const t = texts(note3).find((x) => x.textContent?.includes('Đề này không dùng'));
    const [, dsPts, tln] = typePoints;
    if (t && (tln || dsPts !== 4)) {
      const general = ' Đối với môn học không sử dụng dạng này thì chuyển toàn bộ số điểm cho dạng “Đúng – Sai”.';
      t.textContent = tln ? general : `${general} Đề này không dùng Trả lời ngắn; phần Đúng – Sai đang có ${fmt(dsPts) || '0'} điểm.`;
    }
  }
  const howTo = note('Cách ghi');
  const t = howTo && texts(howTo).find((x) => x.textContent?.includes('Phần I'));
  if (t) {
    const name = { NLC: 'nhiều lựa chọn', DS: 'Đúng – Sai', TLN: 'trả lời ngắn', TL: 'tự luận' };
    const more = { NLC: '', DS: ', ghi “C2: a,b” nghĩa là Câu 2, các ý a, b', TLN: '', TL: ', “C2a” là ý a của Câu 2' };
    const parts = (['NLC', 'DS', 'TLN', 'TL'] as QuestionType[]).filter((type) => of(type).length).map((type, i) => {
      const range = `Câu 1 đến ${Math.max(...of(type).map((c) => c.cauSo || 1))}`;
      const part = `Phần ${['I', 'II', 'III', 'IV'][i]}`;
      return spec ? `${part} ${range}` : `${part} (${name[type]}) ${range}${more[type]}`;
    }).join('; ');
    t.textContent = spec
      ? t.textContent!.replace(/Phần I Câu 1.*?(?=\))/, parts)
      : t.textContent!.replace(/Phần I \(nhiều lựa chọn\).*?“C2a” là ý a của Câu 2\./, `${parts}.`);
  }
  return doc;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const val = (el: Element | undefined) => el?.getAttributeNS(W, 'val') ?? el?.getAttribute('w:val') ?? '';
const child = (el: Element | undefined, name: string) => (el ? kids(el, name)[0] : undefined);

function paragraphHtml(p: Element): string {
  const align = val(child(child(p, 'pPr'), 'jc'));
  const ind = child(child(p, 'pPr'), 'ind');
  const twips = (name: string) => (Number(ind?.getAttributeNS(W, name)) || 0) / 20;
  const indent = ind ? `padding-left:${twips('left')}pt;text-indent:${twips('firstLine') - twips('hanging')}pt;` : '';
  const runs = Array.from(p.getElementsByTagNameNS(W, 'r')).map((r) => {
    const rPr = child(r, 'rPr');
    let html = esc(texts(r).map((t) => t.textContent).join(''));
    if (!html) return '';
    const size = Number(val(child(rPr, 'sz')));
    if (val(child(rPr, 'vertAlign')) === 'superscript') html = `<sup>${html}</sup>`;
    if (child(rPr, 'b') && val(child(rPr, 'b')) !== '0') html = `<b>${html}</b>`;
    if (child(rPr, 'i') && val(child(rPr, 'i')) !== '0') html = `<i>${html}</i>`;
    return size ? `<span style="font-size:${size / 2}pt">${html}</span>` : html;
  }).join('');
  return `<p style="margin:0;${indent}text-align:${align === 'both' ? 'justify' : align || 'left'}">${runs || '&nbsp;'}</p>`;
}

function tableHtml(tbl: Element): string {
  const widths = kids(kids(tbl, 'tblGrid')[0], 'gridCol').map((g) => Number(g.getAttributeNS(W, 'w') ?? g.getAttribute('w:w')));
  const total = sum(widths);
  const rows = kids(tbl, 'tr').map((tr) => {
    let col = 0;
    return kids(tr, 'tc').map((tc) => {
      const pr = child(tc, 'tcPr');
      const span = Number(val(child(pr, 'gridSpan'))) || 1;
      const merge = child(pr, 'vMerge');
      const cell = { tc, pr, col, span, merged: !!merge && val(merge) !== 'restart', rowSpan: 1 };
      col += span;
      return cell;
    });
  });
  rows.forEach((row, r) => row.forEach((cell) => {
    if (cell.merged) return;
    while (rows[r + cell.rowSpan]?.some((c) => c.col === cell.col && c.merged)) cell.rowSpan++;
  }));
  const html = rows.map((row) => '<tr>' + row.filter((c) => !c.merged).map((c) => {
    const borders = child(c.pr, 'tcBorders');
    const off = (['top', 'bottom'] as const).filter((side) => val(child(borders, side)) === 'none')
      .map((side) => `border-${side}-style:hidden;`).join('');
    const fillColor = child(c.pr, 'shd')?.getAttributeNS(W, 'fill');
    const bg = fillColor && fillColor !== 'auto' ? `background:#${fillColor};` : '';
    return `<td colspan="${c.span}" rowspan="${c.rowSpan}" style="border:1px solid #000;padding:2px 4px;vertical-align:middle;${off}${bg}">${kids(c.tc, 'p').map(paragraphHtml).join('')}</td>`;
  }).join('') + '</tr>').join('');
  return `<table style="width:100%;min-width:900px;table-layout:fixed;border-collapse:collapse"><colgroup>${widths.map((w) => `<col style="width:${(w / total) * 100}%">`).join('')}</colgroup><tbody>${html}</tbody></table>`;
}

/** Toàn bộ trang ma trận hoặc đặc tả (tiêu đề, bảng, chú thích) dạng HTML, đọc từ XML đã điền. */
export function hoSoHtml(loai: LoaiHoSo, input: HoSoInput): string {
  const body = buildHoSoDocument(loai, input).getElementsByTagNameNS(W, 'body')[0];
  return Array.from(body.children).map((el) =>
    el.localName === 'tbl' ? tableHtml(el) : el.localName === 'p' ? paragraphHtml(el) : '').join('');
}

export async function exportHoSoDocx(loai: LoaiHoSo, input: HoSoInput): Promise<void> {
  const zip = await JSZip.loadAsync(await (await fetch(TEMPLATES[loai].url)).arrayBuffer());
  zip.file('word/document.xml', new XMLSerializer().serializeToString(buildHoSoDocument(loai, input)));
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: `${TEMPLATES[loai].file}_Lop_${input.config?.grade ?? ''}.docx` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
