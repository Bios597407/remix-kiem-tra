/*
 * Đề kiểm tra và đáp án – hướng dẫn chấm theo ĐÚNG file mẫu của giáo viên (src/assets/de-kiem-tra-mau.docx).
 * Mỗi đoạn, mỗi bảng được nhân bản từ chính file mẫu rồi thay chữ; màn hình và file Word dùng chung một kết quả.
 * Khi đổi file mẫu: thay file .docx và giải nén lại word/document.xml thành de-kiem-tra-mau.xml.
 */
import templateXml from '../assets/de-kiem-tra-mau.xml?raw';
import templateUrl from '../assets/de-kiem-tra-mau.docx?url';
import type { ExamConfig, QuestionItem } from '../types/exam';
import { bareCode } from './codeName';
import { W, addImage, addText, attr, bodyHtml, child, docxBlob, imageHeight, kids, saveBlob, sum, textOf } from './wordMau';

export type PhanDe = 'full' | 'examOnly' | 'answersOnly';

const fmt = (v: number) => {
  const s = String(Math.round(v * 100) / 100);
  return (s.includes('.') ? s : s + '.0').replace('.', ',');
};
const runsOf = (p: Element) => kids(p, 'r');
const firstP = (cell: Element) => kids(cell, 'p')[0];

/** Nhân bản một đoạn mẫu, thay toàn bộ chữ. Mỗi phần: [run mẫu lấy định dạng, chữ]. */
function para(sample: Element, ...parts: Array<[Element, string]>): Element {
  const p = sample.cloneNode(true) as Element;
  Array.from(p.children).forEach((c) => { if (c.localName !== 'pPr') p.removeChild(c); });
  parts.forEach(([run, text]) => addText(p, run, text));
  return p;
}

let pen: CanvasRenderingContext2D | null = null;
/** Bề rộng (twip) của chữ Times New Roman 11pt; công thức chỉ ước tính theo các kí tự còn lại. */
function textWidth(text: string): number {
  pen ??= document.createElement('canvas').getContext('2d')!;
  pen.font = '110px "Times New Roman", "Liberation Serif", Tinos, serif';
  const plain = text.replace(/\\(?:d?frac|sqrt|left|right|vec|bar|text|mathbb|mathrm)|[${}^_]/g, '').replace(/\\[a-zA-Z]+/g, 'm');
  return pen.measureText(plain).width * 2;
}

const TAB = 4900;      // vị trí cột phương án B, D (twip)

export function buildDeDocument(config: ExamConfig, questions: QuestionItem[], examCode = '101', phan: PhanDe = 'full'): Document {
  const doc = new DOMParser().parseFromString(templateXml, 'application/xml');
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  const all = Array.from(body.children);
  const at = (start: string, from = 0) => {
    const i = all.findIndex((el, k) => k >= from && el.localName === 'p' && textOf(el).trimStart().startsWith(start));
    if (i < 0) throw new Error(`File mẫu đề thiếu dòng "${start}".`);
    return i;
  };

  // Vị trí các thành phần trong file mẫu
  const iPart1 = at('PHẦN 1');
  const iMcq = at('I. PHẦN');
  const iDs = at('II. PHẦN');
  const iTl = at('III. PHẦN');
  const iEnd = at('-------------------', iTl);
  const iPart2 = at('PHẦN 2');
  const iKeyMcq = at('I. ĐÁP ÁN');
  const iKeyDs = at('II. ĐÁP ÁN');
  const iKeyTl = at('III. ĐÁP ÁN');
  const [header, dashes, student] = all;
  const sectPr = all[all.length - 1];

  const byPart = (part: string) => questions.filter((q) => q.part === part);
  const mcq = byPart('part1'), ds = byPart('part2'), tln = byPart('part3'), tl = byPart('part4');
  const points = (list: QuestionItem[]) => fmt(sum(list.map((q) => q.score || 0)));
  const roman = ['I', 'II', 'III', 'IV'];
  const order = [mcq, ds, tln, tl].filter((list) => list.length);
  const no = (list: QuestionItem[]) => roman[order.indexOf(list)];

  const out: Element[] = [];
  const keep = (p: Element) => {        // tiêu đề, câu hỏi không bị tách khỏi phần theo sau khi sang trang
    const pPr = child(p, 'pPr')!;
    pPr.insertBefore(doc.createElementNS(W, 'w:keepNext'), pPr.firstChild);
    return p;
  };
  const heading = (sample: Element, title: string, note?: string) => {
    const [a, b] = [runsOf(sample)[0], runsOf(sample)[1]];
    out.push(keep(note && b ? para(sample, [a, title], [b, `\n${note}`]) : para(sample, [a, title])));
  };
  const centre = (p: Element) => {      // canh giữa thật, thay cho cách canh bằng dấu cách ở đầu đề của mẫu
    const pPr = child(p, 'pPr')!;
    const jc = doc.createElementNS(W, 'w:jc');
    jc.setAttributeNS(W, 'w:val', 'center');
    const ind = child(pPr, 'ind');
    if (ind) pPr.removeChild(ind);
    pPr.insertBefore(jc, child(pPr, 'rPr') ?? null);
    return p;
  };
  /** Hình của câu: một đoạn riêng, canh giữa, ngay dưới câu dẫn. */
  const picture = (q: QuestionItem, sample: Element, followed: boolean) => {
    if (!q.figure) return;
    const p = centre(para(sample));
    addImage(p, q.figure);
    out.push(followed ? keep(p) : p);
  };
  const stem = (q: QuestionItem) => (q.passage?.trim() ? `${q.passage.trim()}\n${q.question.trim()}` : q.question.trim());

  /* ===== PHẦN 1: ĐỀ KIỂM TRA ===== */
  const examPart = () => {
    out.push(header, dashes, student, all[iPart1]);
    if (mcq.length) {
      heading(all[iMcq], `${no(mcq)}. PHẦN TRẮC NGHIỆM NHIỀU LỰA CHỌN (${points(mcq)} điểm)`,
        `Thí sinh chọn một phương án trả lời đúng duy nhất trong mỗi câu hỏi từ Câu 1 đến Câu ${mcq.length}.`);
      const [pQ, pAB, pCD] = [all[iMcq + 1], all[iMcq + 2], all[iMcq + 3]];
      const [rNo, rText] = runsOf(pQ);
      mcq.forEach((q, i) => {
        out.push(keep(para(pQ, [rNo, `Câu ${i + 1}. `], [rText, stem(q)])));
        picture(q, pAB, true);
        const o = (q.options ?? []).map((x, k) => `${'ABCD'[k]}. ${x.replace(/^\s*(?:[A-D][.:)]\s*)+/u, '').trim()}`);
        const twoColumns = o.length === 4 && o.every((x, k) => textWidth(x) < (k % 2 ? 9936 - TAB : TAB - 288) - 100 && !x.includes('\n'));
        const run = runsOf(pAB)[0];
        const lines = twoColumns ? [`${o[0]}\t${o[1]}`, `${o[2]}\t${o[3]}`] : o;
        lines.forEach((line, k) => {
          const last = k === lines.length - 1;
          const p = para(last ? pCD : pAB, [run, line]);
          if (twoColumns) {
            const tabs = doc.createElementNS(W, 'w:tabs');
            const tab = doc.createElementNS(W, 'w:tab');
            tab.setAttributeNS(W, 'w:val', 'left');
            tab.setAttributeNS(W, 'w:pos', String(TAB));
            tabs.appendChild(tab);
            const pPr = child(p, 'pPr')!;
            pPr.insertBefore(tabs, pPr.firstChild);
          }
          out.push(last ? p : keep(p));
        });
      });
    }
    if (ds.length) {
      heading(all[iDs], `${no(ds)}. PHẦN TRẮC NGHIỆM ĐÚNG / SAI (${points(ds)} điểm)`,
        `Thí sinh trả lời từ Câu 1 đến Câu ${ds.length}. Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn đúng hoặc sai.`);
      const [pQ, pSub] = [all[iDs + 1], all[iDs + 2]];
      ds.forEach((q, i) => {
        out.push(keep(para(pQ, [runsOf(pQ)[0], `Câu ${i + 1}. `], [runsOf(pQ)[1], stem(q)])));
        picture(q, pSub, true);
        (q.subItems ?? []).forEach((s) => out.push(para(pSub, [runsOf(pSub)[0], `${s.label}) `], [runsOf(pSub)[1], s.statement.trim()])));
      });
    }
    if (tln.length) {      // file mẫu không có dạng này: dùng lại kiểu chữ của phần Đúng/Sai
      heading(all[iDs], `${no(tln)}. PHẦN TRẮC NGHIỆM TRẢ LỜI NGẮN (${points(tln)} điểm)`,
        `Thí sinh trả lời từ Câu 1 đến Câu ${tln.length}.`);
      const pQ = all[iDs + 1];
      tln.forEach((q, i) => {
        const p = para(pQ, [runsOf(pQ)[0], `Câu ${i + 1}. `], [runsOf(pQ)[1], stem(q)]);
        out.push(q.figure ? keep(p) : p);
        picture(q, pQ, false);
      });
    }
    if (tl.length) {
      heading(all[iTl], `${no(tl)}. PHẦN TỰ LUẬN (${points(tl)} điểm)`);
      const pQ = all[iTl + 1];
      const [rNo, rText] = runsOf(pQ);
      tl.forEach((q, i) => {
        const point = new Map((q.essayParts ?? []).map((_, k) => [q.rubric?.[k]?.step, q.rubric?.[k]?.point]));
        const text = stem(q).split('\n').map((line) => {     // "a) …" → "a) (0,5 điểm) …" như mẫu
          const m = /^\s*([a-d])\)\s*(?!\(\s*\d)(.*)$/.exec(line);
          const p = m && point.get(m[1]);
          return p ? `${m![1]}) (${fmt(p)} điểm) ${m![2]}` : line;
        }).join('\n');
        const p = para(pQ, [rNo, `Câu ${i + 1} (${fmt(q.score)} điểm). `], [rText, text]);
        out.push(q.figure ? keep(p) : p);
        picture(q, pQ, false);
      });
    }
    // Chữ HẾT đi cùng câu cuối, không nằm trơ một mình ở trang sau
    const tail = out[out.length - 1];
    if (tail && !child(child(tail, 'pPr'), 'keepNext') && child(tail, 'pPr')) keep(tail);
    out.push(keep(all[iEnd - 1]), keep(all[iEnd]), all[iEnd + 1]);
  };

  /* ===== PHẦN 2: ĐÁP ÁN – HƯỚNG DẪN CHẤM ===== */
  const setCell = (cell: Element, text: string, color?: Element) => {
    const p = firstP(cell);
    const run = color ?? runsOf(p)[0] ?? doc.createElementNS(W, 'w:r');
    cell.replaceChild(para(p, [run, text]), p);
  };
  const answerPart = () => {
    // Mẫu ngắt trang bằng một đoạn trống riêng; khi đề vừa kín trang đoạn đó sinh ra trang trắng, nên gắn ngắt trang vào tiêu đề
    if (phan === 'full') child(all[iPart2], 'pPr')!.insertAdjacentElement('afterbegin', doc.createElementNS(W, 'w:pageBreakBefore'));
    out.push(all[iPart2]);
    if (mcq.length) {
      const each = fmt(mcq[0].score);
      heading(all[iKeyMcq], `${no(mcq)}. ĐÁP ÁN PHẦN TRẮC NGHIỆM NHIỀU LỰA CHỌN (${points(mcq)} điểm)`,
        `Mỗi câu trả lời đúng được ${each} điểm. Tổng cộng ${mcq.length} câu = ${points(mcq)} điểm.`);
      const table = all[iKeyMcq + 1].cloneNode(true) as Element;
      const rows = kids(table, 'tr');
      const [rNo, rKey] = rows;
      rows.forEach((r) => table.removeChild(r));
      for (let start = 0; start < mcq.length; start += 8) {
        [rNo, rKey].forEach((sample, kind) => {
          const tr = sample.cloneNode(true) as Element;
          kids(tr, 'tc').slice(1).forEach((tc, k) => {
            const q = mcq[start + k];
            setCell(tc, !q ? '' : kind ? String(q.correctAnswer).trim().toUpperCase() : String(start + k + 1));
          });
          table.appendChild(tr);
        });
      }
      out.push(table);
    }
    const keyTable = () => all.slice(iKeyDs, iKeyTl).find((el) => el.localName === 'tbl')!.cloneNode(true) as Element;
    if (ds.length) {
      heading(all[iKeyDs], `${no(ds)}. ĐÁP ÁN PHẦN TRẮC NGHIỆM ĐÚNG / SAI (${points(ds)} điểm)`);
      const rule = all[iKeyDs + 1];
      if (ds.every((q) => q.score === 1 && q.subItems?.length === 4)) out.push(rule);
      else out.push(para(rule, [runsOf(rule)[0], `Mỗi câu lớn ${fmt(ds[0].score)} điểm, chia đều cho các ý trả lời đúng.`]));
      const table = keyTable();
      const [head, rFirst, rNext, ...rest] = kids(table, 'tr');
      const colors = { true: runsOf(firstP(kids(rFirst, 'tc')[2]))[0], false: runsOf(firstP(kids(rNext, 'tc')[2]))[0] };
      [rFirst, rNext, ...rest].forEach((r) => table.removeChild(r));
      ds.forEach((q, i) => (q.subItems ?? []).forEach((s, k) => {
        const tr = (k ? rNext : rFirst).cloneNode(true) as Element;
        const c = kids(tr, 'tc');
        if (!k) setCell(c[0], `Câu ${i + 1}\n(${fmt(q.score)} điểm)`);
        setCell(c[1], `${s.label})`);
        setCell(c[2], s.isCorrect ? 'ĐÚNG' : 'SAI', colors[`${s.isCorrect}`]);
        setCell(c[3], (s.explanation ?? '').trim());
        table.appendChild(tr);
      }));
      table.insertBefore(head, kids(table, 'tr')[0]);
      out.push(table);
    }
    if (tln.length) {
      heading(all[iKeyDs], `${no(tln)}. ĐÁP ÁN PHẦN TRẮC NGHIỆM TRẢ LỜI NGẮN (${points(tln)} điểm)`);
      const table = keyTable();
      const grid = kids(table, 'tblGrid')[0];
      grid.removeChild(kids(grid, 'gridCol')[1]);
      const [head, rFirst, ...rest] = kids(table, 'tr');
      [rFirst, ...rest].forEach((r) => table.removeChild(r));
      [head, rFirst].forEach((r) => r.removeChild(kids(r, 'tc')[1]));
      tln.forEach((q, i) => {
        const tr = rFirst.cloneNode(true) as Element;
        const c = kids(tr, 'tc');
        setCell(c[0], `Câu ${i + 1}\n(${fmt(q.score)} điểm)`);
        setCell(c[1], String(q.correctAnswer).trim(), runsOf(firstP(c[0]))[0]);
        setCell(c[2], (q.explanation ?? '').trim());
        table.appendChild(tr);
      });
      out.push(table);
    }
    if (tl.length) {
      heading(all[iKeyTl], `${no(tl)}. ĐÁP ÁN VÀ THANG ĐIỂM PHẦN TỰ LUẬN (${points(tl)} điểm)`);
      const pTitle = all[iKeyTl + 1];
      tl.forEach((q, i) => {
        out.push(keep(para(pTitle, [runsOf(pTitle)[0], `Câu ${i + 1} (${fmt(q.score)} điểm):`])));
        const table = all[iKeyTl + 2].cloneNode(true) as Element;
        const rows = kids(table, 'tr');
        rows.forEach((r) => table.removeChild(r));
        const steps = q.rubric?.length ? q.rubric : [{ step: '', point: q.score, detail: q.explanation || String(q.correctAnswer ?? '') }];
        steps.forEach((r) => {
          const tr = rows[0].cloneNode(true) as Element;
          const c = kids(tr, 'tc');
          setCell(c[0], `• ${r.detail.trim().replace(/^[•\-–]\s*/, '')}`);
          setCell(c[1], `${fmt(r.point)} điểm`);
          table.appendChild(tr);
        });
        out.push(table);
      });
    }
    out.push(all[all.length - 2]);
  };

  /* ===== Khối đầu đề ===== */
  const [left, right] = kids(kids(header, 'tr')[0], 'tc');
  const [pUnit, pPages] = kids(left, 'p');
  const unitRuns = runsOf(pUnit);
  const official = config.showOfficialBadge !== false;
  const unitLines: Array<[Element, string]> = [
    [unitRuns[0], (config.departmentName || 'SỞ GIÁO DỤC & ĐÀO TẠO TPHCM').toUpperCase()],
    [unitRuns[1], `\n${(config.schoolName || 'TRƯỜNG THPT VÕ TRƯỜNG TOẢN').toUpperCase()}`],
  ];
  if (official) unitLines.push([unitRuns[2], '\n'], [unitRuns[3], 'ĐỀ CHÍNH THỨC']);
  left.replaceChild(para(pUnit, ...unitLines), pUnit);

  const [pTitle, pTime] = kids(right, 'p');
  const bold = runsOf(pTitle)[0];
  const subject = (config.customSubject || config.subject).trim();
  right.replaceChild(centre(para(pTitle, [bold, `${config.examTitle.toUpperCase()}\nNĂM HỌC ${config.academicYear}\nMôn ${subject} ${config.grade}`])), pTitle);
  right.replaceChild(centre(para(pTime, [runsOf(pTime)[0], `Thời gian làm bài: ${config.durationMinutes} phút (Không kể phát đề)`])), pTime);

  const studentText = textOf(student).replace(/Mã đề:.*$/u, `Mã đề: ${bareCode(examCode)}`);
  const newStudent = para(student, [runsOf(student)[0], studentText]);

  if (phan !== 'answersOnly') examPart();
  if (phan !== 'examOnly') answerPart();

  // Khổ A4 giữ nguyên bề ngang vùng chữ của file mẫu (mẫu là khổ Letter) nên mọi dòng, cột không đổi
  const pgSz = kids(sectPr, 'pgSz')[0], pgMar = kids(sectPr, 'pgMar')[0];
  if (config.pageSize !== 'Letter') {
    const side = Math.round((11906 - (Number(attr(pgSz, 'w')) - Number(attr(pgMar, 'left')) - Number(attr(pgMar, 'right')))) / 2);
    pgSz.setAttributeNS(W, 'w:w', '11906');
    pgSz.setAttributeNS(W, 'w:h', '16838');
    pgMar.setAttributeNS(W, 'w:left', String(side));
    pgMar.setAttributeNS(W, 'w:right', String(side));
  }

  out.filter((el) => el.localName === 'tbl' && el !== header).flatMap((el) => kids(el, 'tr')).forEach((tr) => {
    child(tr, 'trPr')?.appendChild(doc.createElementNS(W, 'w:cantSplit'));     // không xé đôi một dòng đáp án qua hai trang
  });

  all.forEach((el) => body.removeChild(el));
  out.forEach((el) => body.appendChild(el === student ? newStudent : el));
  body.appendChild(sectPr);

  if (phan !== 'answersOnly') {
    const usable = Number(attr(pgSz, 'h')) - Number(attr(pgMar, 'top')) - Number(attr(pgMar, 'bottom'));
    const end = out.indexOf(all[iEnd + 1]);
    const pages = Number(config.manualPageCount) || countPages(out.slice(0, end + 1), usable);
    left.replaceChild(para(pPages, [runsOf(pPages)[0], `(Đề có ${pages} trang)`]), pPages);
  }
  return doc;
}

/** Xếp trang như Word: cụm dính liền (câu dẫn – hình – phương án) không đủ chỗ thì sang trang mới. */
function countPages(items: Element[], usable: number): number {
  let pages = 1, used = 0, cluster = 0;
  items.forEach((el) => {
    cluster += height(el);
    if (child(child(el, 'pPr'), 'keepNext')) return;
    if (used + cluster > usable && used) { pages++; used = 0; }
    used += cluster;
    while (used > usable) { pages++; used -= usable; }
    cluster = 0;
  });
  return pages;
}

/** Chiều cao ước tính (twip) của một đoạn, để ghi "Đề có … trang". */
function height(el: Element): number {
  if (el.localName === 'tbl') return 1750;
  const pPr = child(el, 'pPr');
  const width = 9936 - (Number(attr(child(pPr, 'ind'), 'left')) || 0);
  const gap = child(pPr, 'spacing');
  let text = '';
  Array.from(el.children).forEach((c) => {
    if (c.localName === 'oMath') { text += c.textContent; return; }
    Array.from(c.children).forEach((x) => { text += x.localName === 't' ? x.textContent : x.localName === 'br' ? '\n' : ''; });
  });
  const twoColumns = !!child(pPr, 'tabs');
  const lines = twoColumns ? 1 : sum(text.split('\n').map((t) => Math.max(1, Math.ceil(textWidth(t) / width))));
  const tall = Array.from(el.getElementsByTagName('*')).filter((x) => x.localName === 'f').length ? 260 : 0;
  return Math.max(lines * 262, imageHeight(el)) + tall + (Number(attr(gap, 'before')) || 0) + (Number(attr(gap, 'after')) || 0);
}

export const deHtml = (config: ExamConfig, questions: QuestionItem[], examCode: string, phan: PhanDe = 'full') =>
  bodyHtml(buildDeDocument(config, questions, examCode, phan));

export const deBlob = (config: ExamConfig, questions: QuestionItem[], examCode: string, phan: PhanDe = 'full') =>
  docxBlob(templateUrl, buildDeDocument(config, questions, examCode, phan));

/** Chữ không dấu, nối bằng gạch dưới, dùng cho tên file. */
export const slug = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .replace(/[^A-Za-z\d]+/g, '_').replace(/^_|_$/g, '');

export function deFileName(config: ExamConfig, examCode: string, phan: PhanDe = 'full'): string {
  return `De_kiem_tra_${slug(config.customSubject || config.subject)}_Lop_${config.grade}_Ma_${slug(bareCode(examCode))}${phan === 'examOnly' ? '_cho_hoc_sinh' : ''}.docx`;
}

export async function downloadDe(config: ExamConfig, questions: QuestionItem[], examCode: string, phan: PhanDe = 'full'): Promise<void> {
  saveBlob(await deBlob(config, questions, examCode, phan), deFileName(config, examCode, phan));
}
