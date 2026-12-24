/* Công cụ dùng chung cho các file Word mẫu: đọc/ghi XML, công thức toán, hiển thị XML Word thành HTML, đóng gói .docx. */
import JSZip from 'jszip';
import katex from 'katex';

export const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
export const kids = (el: Element, name: string) => Array.from(el.children).filter((c) => c.localName === name);
export const child = (el: Element | undefined, name: string) => (el ? kids(el, name)[0] : undefined);
export const attr = (el: Element | undefined, name: string) => el?.getAttributeNS(W, name) || el?.getAttribute(`w:${name}`) || '';
export const val = (el: Element | undefined) => attr(el, 'val');
export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
export const texts = (el: Element) => Array.from(el.getElementsByTagNameNS(W, 't'));
export const textOf = (el: Element) => texts(el).map((t) => t.textContent).join('');
export function setText(p: Element, value: string) {
  const sample = kids(p, 'r')[0];
  if (sample && value.search(MATH) >= 0) {       // có công thức: viết lại các run theo định dạng của run đầu
    kids(p, 'r').forEach((r) => p.removeChild(r));
    addText(p, sample, value);
    return;
  }
  texts(p).forEach((t, i) => { t.textContent = i ? '' : value; if (!i) t.setAttribute('xml:space', 'preserve'); });
}

/* ---------- Công thức toán ---------- */
const latexOf = new WeakMap<Element, string>();
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
/** Dấu phẩy thập phân kiểu Việt Nam không bị giãn cách trong công thức. */
const decimalComma = (latex: string) => latex.replace(/(\d),(?=\d)/g, '$1{,}');

/** Phần nguyên, dấu phẩy, phần thập phân đang ở ba run liền nhau. */
const DECIMAL = /(\d)<\/m:t><\/m:r><m:r>(?:(?!<m:r>).)*?<m:t xml:space="preserve">,<\/m:t><\/m:r><m:r>(?:(?!<m:r>).)*?<m:t xml:space="preserve">(\d)/g;

/** Ghép các phần liền nhau; mọi cặp ngoặc, kể cả nửa khoảng [a; b), thành ngoặc công thức của Word. */
function sequence(nodes: Element[]): string {
  const stack: Array<{ open: string; html: string }> = [{ open: '', html: '' }];
  const plain = (text: string) => `<m:r><w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t xml:space="preserve">${text}</m:t></m:r>`;
  nodes.forEach((n) => {
    const top = stack[stack.length - 1];
    const text = n.localName === 'mo' ? (n.textContent || '').trim() : '';
    if (text === '(' || text === '[') stack.push({ open: text, html: '' });
    else if ((text === ')' || text === ']') && stack.length > 1) {
      stack.pop();
      stack[stack.length - 1].html += `<m:d><m:dPr><m:begChr m:val="${top.open}"/><m:endChr m:val="${text}"/></m:dPr><m:e>${top.html}</m:e></m:d>`;
    } else top.html += omml(n);
  });
  while (stack.length > 1) {                     // ngoặc mở không có ngoặc đóng: giữ nguyên chữ
    const top = stack.pop()!;
    stack[stack.length - 1].html += plain(top.open) + top.html;
  }
  return stack[0].html;
}

function omml(node: Element): string {
  const c = Array.from(node.children);
  const all = () => sequence(c);
  const e = (tag: string, n?: Element) => `<m:${tag}>${n ? omml(n) : ''}</m:${tag}>`;
  const run = (text: string, normal = false) => (text ? `<m:r>${normal ? '<m:rPr><m:nor/></m:rPr>' : ''}<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t xml:space="preserve">${esc(text)}</m:t></m:r>` : '');
  switch (node.localName) {
    case 'mi': {
      const name = (node.textContent || '').replace(/[\u2061-\u2064]/g, '');
      if (node.getAttribute('mathvariant') === 'double-struck') return run({ R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ' }[name] ?? name);
      return run(name, name.length > 1);         // lim, sin, max… chữ đứng
    }
    case 'mn': case 'mo': case 'ms': return run((node.textContent || '').replace(/[\u2061-\u2064]/g, ''));
    case 'mtext': return run(node.textContent || '', true);
    case 'mspace': return parseFloat(node.getAttribute('width') || '0') > 0 ? run(' ', true) : '';
    case 'annotation': return '';
    case 'mfrac': return `<m:f>${e('num', c[0])}${e('den', c[1])}</m:f>`;
    case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${all()}</m:e></m:rad>`;
    case 'mroot': return `<m:rad>${e('deg', c[1])}${e('e', c[0])}</m:rad>`;
    case 'msup': return `<m:sSup>${e('e', c[0])}${e('sup', c[1])}</m:sSup>`;
    case 'msub': return `<m:sSub>${e('e', c[0])}${e('sub', c[1])}</m:sSub>`;
    case 'msubsup': return `<m:sSubSup>${e('e', c[0])}${e('sub', c[1])}${e('sup', c[2])}</m:sSubSup>`;
    case 'munder': return `<m:limLow>${e('e', c[0])}${e('lim', c[1])}</m:limLow>`;
    case 'mover': {
      const mark = (c[1]?.textContent || '').trim();
      if (/^[ˉ¯‾―]$/.test(mark)) return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${e('e', c[0])}</m:bar>`;
      if (/^[⃗→^ˆ~˜˙]$/.test(mark)) {
        const chr = { '→': '\u20d7', '⃗': '\u20d7', '^': '\u0302', 'ˆ': '\u0302', '~': '\u0303', '˜': '\u0303', '˙': '\u0307' }[mark];
        return `<m:acc><m:accPr><m:chr m:val="${chr}"/></m:accPr>${e('e', c[0])}</m:acc>`;
      }
      return `<m:limUpp>${e('e', c[0])}${e('lim', c[1])}</m:limUpp>`;
    }
    case 'munderover': return `<m:limUpp><m:e><m:limLow>${e('e', c[0])}${e('lim', c[1])}</m:limLow></m:e>${e('lim', c[2])}</m:limUpp>`;
    case 'mtable': return `<m:m>${c.map((r) => `<m:mr>${Array.from(r.children).map((d) => e('e', d)).join('')}</m:mr>`).join('')}</m:m>`;
    case 'mrow': {
      const fence = (n?: Element) => n?.localName === 'mo' && n.getAttribute('fence') === 'true';
      if (c.length > 2 && fence(c[0]) && fence(c[c.length - 1])) {
        const chr = (n: Element) => esc((n.textContent || '').trim());
        return `<m:d><m:dPr><m:begChr m:val="${chr(c[0])}"/><m:endChr m:val="${chr(c[c.length - 1])}"/></m:dPr><m:e>${sequence(c.slice(1, -1))}</m:e></m:d>`;
      }
      return all();
    }
    default: return c.length ? all() : run(node.textContent || '');
  }
}

/** Công thức LaTeX thành công thức của Word; công thức hỏng thì trả về undefined để giữ nguyên chữ cho giáo viên thấy mà sửa. */
export function mathXml(latex: string): string | undefined {
  try {
    const html = katex.renderToString(decimalComma(latex), { output: 'mathml', throwOnError: true });
    const math = new DOMParser().parseFromString(html, 'text/html').querySelector('math');
    return math ? `<m:oMath xmlns:m="${M}" xmlns:w="${W}">${omml(math).replace(DECIMAL, '$1,$2')}</m:oMath>` : undefined;
  } catch {
    return undefined;
  }
}

function mathNode(doc: Document, latex: string): Element | undefined {
  const xml = mathXml(latex);
  if (!xml) return undefined;
  const node = doc.importNode(new DOMParser().parseFromString(xml, 'application/xml').documentElement, true);
  latexOf.set(node, latex);
  return node;
}

/** $$...$$, $...$, \\(...\\), \\[...\\] */
export const MATH = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;

/** Thêm chữ vào đoạn theo định dạng của run mẫu; "\n" là xuống dòng, "\t" là tab, $...$ là công thức. */
export function addText(p: Element, sampleRun: Element, value: string) {
  const doc = p.ownerDocument;
  const rPr = child(sampleRun, 'rPr');
  const run = (...content: Element[]) => {
    const r = doc.createElementNS(W, 'w:r');
    if (rPr) r.appendChild(rPr.cloneNode(true));
    content.forEach((x) => r.appendChild(x));
    p.appendChild(r);
  };
  const plain = (s: string) => s.split(/(\n|\t)/).filter(Boolean).forEach((part) => {
    if (part === '\n' || part === '\t') { run(doc.createElementNS(W, part === '\n' ? 'w:br' : 'w:tab')); return; }
    const t = doc.createElementNS(W, 'w:t');
    t.setAttribute('xml:space', 'preserve');
    t.textContent = part;
    run(t);
  });
  const source = value.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?(?:b|i|u|em|strong)>/gi, '').replace(/\*\*([^*\n]+)\*\*/g, '$1');
  let at = 0;
  for (const m of source.matchAll(MATH)) {
    plain(source.slice(at, m.index));
    const node = mathNode(doc, (m[1] ?? m[2] ?? m[3] ?? m[4]).trim());
    if (node) p.appendChild(node); else plain(m[0]);
    at = m.index! + m[0].length;
  }
  plain(source.slice(at));
}

/* ---------- Hình ---------- */
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006';
const imagesOf = new WeakMap<Document, Map<string, string>>();     // rId → dataUrl

/** Thêm hình vào đoạn: giữ tỉ lệ, in ở 150 điểm/inch, không quá 9,5 × 6,5 cm (sơ đồ nằm ngang rộng tới 15 cm, sơ đồ đứng cao tới 12 cm để đọc được chữ). */
export function addImage(p: Element, image: { dataUrl: string; width: number; height: number; widthCm?: number; label?: string }) {
  const doc = p.ownerDocument;
  const images = imagesOf.get(doc) ?? new Map<string, string>();
  imagesOf.set(doc, images);
  const n = images.size + 1;
  images.set(`rIdHinh${n}`, image.dataUrl);
  const maxWidth = image.width > image.height * 3.5 ? 15 : 9.5;
  const maxHeight = image.height > image.width * 1.4 ? 12 : 6.5;
  const cm = image.widthCm ? image.widthCm / image.width : Math.min(2.54 / 150, maxWidth / image.width, maxHeight / image.height);
  const [cx, cy] = [image.width, image.height].map((v) => Math.round(v * cm * 360000));
  const name = esc(image.label || `Hình ${n}`);
  const xml = `<w:r xmlns:w="${W}"><w:drawing><wp:inline xmlns:wp="${DRAWING}/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${1000 + n}" name="Hinh ${n}" descr="${name}"/><a:graphic xmlns:a="${DRAWING}/main"><a:graphicData uri="${DRAWING}/picture"><pic:pic xmlns:pic="${DRAWING}/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="hinh${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rIdHinh${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  p.appendChild(doc.importNode(new DOMParser().parseFromString(xml, 'application/xml').documentElement, true));
}

const descendant = (el: Element, name: string) => Array.from(el.getElementsByTagName('*')).find((x) => x.localName === name);
/** Chiều cao (twip) của hình trong đoạn, 0 nếu không có hình. */
export const imageHeight = (p: Element) => Number(descendant(p, 'extent')?.getAttribute('cy') ?? 0) / 635;

function imageHtml(drawing: Element): string {
  const id = descendant(drawing, 'blip')?.getAttribute('r:embed') ?? '';
  const extent = descendant(drawing, 'extent');
  const src = imagesOf.get(drawing.ownerDocument)?.get(id) ?? '';
  return `<img src="${esc(src)}" alt="${esc(descendant(drawing, 'docPr')?.getAttribute('descr') ?? '')}" style="display:inline-block;width:${Number(extent?.getAttribute('cx')) / 360000}cm;max-width:100%;height:auto">`;
}

/* ---------- Hiển thị XML Word thành HTML ---------- */
const pt = (twips: string) => (Number(twips) || 0) / 20;

export function paragraphHtml(p: Element): string {
  const pPr = child(p, 'pPr');
  const align = val(child(pPr, 'jc'));
  const ind = child(pPr, 'ind');
  const gap = child(pPr, 'spacing');
  const style = [
    `margin:${pt(attr(gap, 'before'))}pt 0 ${pt(attr(gap, 'after'))}pt`,
    child(pPr, 'keepNext') ? 'break-after:avoid;break-inside:avoid' : '',
    ind ? `padding-left:${pt(attr(ind, 'left'))}pt;text-indent:${pt(attr(ind, 'firstLine')) - pt(attr(ind, 'hanging'))}pt` : '',
    `text-align:${align === 'both' ? 'justify' : align || 'left'}`,
    /^-{40,}$/.test(textOf(p)) ? 'white-space:nowrap;overflow:hidden' : '',      // đường kẻ bằng dấu gạch
  ].filter(Boolean).join(';');
  const pieces = Array.from(p.children).map((r) => {
    if (r.localName === 'oMath') return katex.renderToString(decimalComma(latexOf.get(r) || ''), { throwOnError: false });
    if (r.localName !== 'r') return '';
    const rPr = child(r, 'rPr');
    let html = Array.from(r.children).map((x) =>
      x.localName === 't' ? esc(x.textContent || '') : x.localName === 'br' && attr(x, 'type') !== 'page' ? '<br>' : x.localName === 'tab' ? '\t' : x.localName === 'drawing' ? imageHtml(x) : '').join('');
    if (!html || html === '\t' || html === '<br>') return html;
    const on = (name: string) => !!child(rPr, name) && val(child(rPr, name)) !== '0';
    if (val(child(rPr, 'vertAlign')) === 'superscript') html = `<sup>${html}</sup>`;
    if (on('b')) html = `<b>${html}</b>`;
    if (on('i')) html = `<i>${html}</i>`;
    const size = Number(val(child(rPr, 'sz')));
    const color = val(child(rPr, 'color'));
    const css = (size ? `font-size:${size / 2}pt;` : '') + (color && color !== 'auto' ? `color:#${color};` : '');
    return css ? `<span style="${css}">${html}</span>` : html;
  }).join('');
  const body = pieces.includes('\t')
    ? `<span style="display:grid;grid-template-columns:1fr 1fr;column-gap:12pt">${pieces.split('\t').map((x) => `<span>${x}</span>`).join('')}</span>`
    : pieces || '&nbsp;';
  return `<p style="${style}">${body}</p>`;
}

export function tableHtml(tbl: Element, minWidth = 0): string {
  const widths = kids(kids(tbl, 'tblGrid')[0], 'gridCol').map((g) => Number(attr(g, 'w')));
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
    const edge = (side: string) => {
      const b = child(borders, side);
      if (!b) return '';
      return val(b) === 'none' ? `border-${side}:0 hidden;` : `border-${side}:1px solid #${attr(b, 'color').replace('auto', '000000') || '000000'};`;
    };
    const fill = attr(child(c.pr, 'shd'), 'fill');
    const bg = fill && fill !== 'auto' ? `background:#${fill};` : '';
    const valign = val(child(c.pr, 'vAlign')) === 'center' ? 'middle' : 'top';
    return `<td colspan="${c.span}" rowspan="${c.rowSpan}" style="padding:2px 4px;vertical-align:${valign};${['top', 'right', 'bottom', 'left'].map(edge).join('')}${bg}">${kids(c.tc, 'p').map(paragraphHtml).join('')}</td>`;
  }).join('') + '</tr>').join('');
  return `<table style="width:100%;${minWidth ? `min-width:${minWidth}px;` : ''}table-layout:fixed;border-collapse:collapse"><colgroup>${widths.map((w) => `<col style="width:${(w / total) * 100}%">`).join('')}</colgroup><tbody>${html}</tbody></table>`;
}

export function bodyHtml(doc: Document, minTableWidth = 0): string {
  return Array.from(doc.getElementsByTagNameNS(W, 'body')[0].children).map((el) =>
    el.localName === 'tbl' ? tableHtml(el, minTableWidth) : el.localName === 'p' ? paragraphHtml(el) : '').join('');
}

/* ---------- Đóng gói .docx ---------- */
export async function docxBlob(templateUrl: string, doc: Document): Promise<Blob> {
  const zip = await JSZip.loadAsync(await (await fetch(templateUrl)).arrayBuffer());
  zip.file('word/document.xml', new XMLSerializer().serializeToString(doc));
  const images = imagesOf.get(doc);
  if (images?.size) {
    const edit = async (path: string, end: string, added: string) => {
      const xml = await zip.file(path)!.async('string');
      zip.file(path, xml.replace(end, added + end));
    };
    let rels = '';
    images.forEach((dataUrl, id) => {
      const file = `media/${id}.${/^data:image\/png/.test(dataUrl) ? 'png' : 'jpg'}`;
      zip.file(`word/${file}`, dataUrl.split(',')[1], { base64: true, createFolders: false });
      rels += `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${file}"/>`;
    });
    await edit('word/_rels/document.xml.rels', '</Relationships>', rels);
    const types = await zip.file('[Content_Types].xml')!.async('string');
    const missing = [['jpg', 'image/jpeg'], ['png', 'image/png']].filter(([ext]) => !new RegExp(`Extension="${ext}"`, 'i').test(types) && rels.includes(`.${ext}"`));
    zip.file('[Content_Types].xml', types.replace(/(<Types[^>]*>)/, `$1${missing.map(([ext, mime]) => `<Default Extension="${ext}" ContentType="${mime}"/>`).join('')}`));
  }
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

export function saveBlob(blob: Blob, download: string) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
