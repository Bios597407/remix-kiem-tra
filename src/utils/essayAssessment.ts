import { CauItem, QuestionItem, RubricStep } from '../types/exam';
import { cleanRubricDetail } from './answerKeyRules';

export function groupedEssayPositions(plan: CauItem[] = []): CauItem[][] {
  const essays = plan.filter((position) => position.dang === 'TL');
  if (!essays.some((position) => position.y)) return [];
  const groups = new Map<number, CauItem[]>();
  for (const position of essays) {
    const number = position.cauSo ?? 0;
    const group = groups.get(number) ?? [];
    group.push(position);
    groups.set(number, group);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, group]) => group.sort((a, b) => (a.y ?? '').localeCompare(b.y ?? '')));
}

const cents = (point: number) => Math.round(point * 100);

/**
 * Chuẩn hóa barem theo mẫu (mỗi dòng 0,25 điểm) mà KHÔNG tự chia lại điểm khác 0,25/dòng:
 * - tổng barem (làm tròn cent) đã bằng điểm câu → giữ nguyên điểm từng dòng (dòng 0,5 vẫn bị cổng xuất khóa,
 *   giáo viên bấm "Tách dòng" hoặc sửa);
 * - lệch tổng nhưng số dòng × 0,25 = điểm câu → mỗi dòng 0,25 điểm;
 * - còn lại → giữ nguyên để cổng xuất khóa và giáo viên sửa (không bịa dòng, không chia lẻ).
 * Nội dung dòng bỏ "•" đầu và đuôi "| 0,25 điểm" nếu AI chép theo mẫu.
 */
export function balanceRubric(question: QuestionItem): void {
  if (!question.rubric?.length) return;
  const total = cents(question.score);
  const originalTotal = question.rubric.reduce((sum, step) =>
    sum + (Number.isFinite(step.point) && step.point > 0 ? cents(step.point) : 0), 0);
  const keep = originalTotal === total || question.rubric.length * 25 !== total;
  question.rubric = question.rubric.map((step) => ({
    ...step,
    detail: cleanRubricDetail(step.detail),
    point: keep ? (Number.isFinite(step.point) ? cents(step.point) / 100 : step.point) : 0.25,
  }));
}

/** Nhóm các dòng barem liền nhau cùng nhãn ý (a, b…); mỗi ý có thể nhiều dòng 0,25 điểm. */
export function rubricGroups(rubric: RubricStep[] = []): Array<{ step: string; lines: RubricStep[]; point: number }> {
  const groups: Array<{ step: string; lines: RubricStep[]; point: number }> = [];
  for (const line of rubric) {
    const step = (line?.step ?? '').trim();
    const last = groups[groups.length - 1];
    if (last && last.step === step) last.lines.push(line);
    else groups.push({ step, lines: [line], point: 0 });
  }
  groups.forEach((g) => { g.point = g.lines.reduce((sum, l) => sum + cents(l.point), 0) / 100; });
  return groups;
}

/** Hướng dẫn chấm của một ý từ AI: các dòng "• nội dung | 0,25 điểm" (đủ điểm ý) → nhiều dòng; không thì một dòng. */
function essayAnswerLines(y: string, answer: string, diem: number): RubricStep[] {
  const lines = answer.split(/\n|(?=•)/u).map((l) => l.trim()).filter(Boolean);
  const parsed = lines.map((l) => {
    const m = /\|\s*(\d+(?:[.,]\d+)?)\s*(?:điểm|đ)\s*\.?\s*$/iu.exec(l);
    return m ? { detail: cleanRubricDetail(l), point: Number(m[1].replace(',', '.')) } : undefined;
  });
  if (parsed.length > 1 && parsed.every(Boolean)
    && parsed.reduce((sum, p) => sum + cents(p!.point), 0) === cents(diem)) {
    return parsed.map((p) => ({ step: y, point: p!.point, detail: `${y}) ${p!.detail}` }));
  }
  return [{ step: y, point: diem, detail: `${y}) ${cleanRubricDetail(answer)}` }];
}

export function applyEssayPlan(questions: QuestionItem[], groups: CauItem[][]): void {
  const essays = questions.filter((question) => question.part === 'part4');
  if (essays.length !== groups.length) {
    throw new Error(`Tự luận chưa đúng cấu trúc: cần ${groups.length} câu theo đặc tả, nhận được ${essays.length}.`);
  }
  for (const [index, question] of essays.entries()) {
    const group = groups[index];
    const parts = Array.isArray(question.essayParts) ? question.essayParts : [];
    const number = group[0].cauSo;
    if (parts.length !== group.length || group.some((position) => parts.filter((part) =>
      part?.positionId === position.id && typeof part.question === 'string' && part.question.trim()
      && typeof part.answer === 'string' && part.answer.trim()
    ).length !== 1)) {
      throw new Error(`Tự luận Câu ${number} chưa đúng cấu trúc: cần đủ đề và hướng dẫn chấm cho ý ${group.map((p) => p.y).join('/')}. Vui lòng tạo lại.`);
    }
    const byId = new Map(parts.map((part) => [part.positionId, part]));
    question.essayParts = group.map((position) => byId.get(position.id)!);
    question.question = [
      question.question.trim(),
      ...group.map((position) => `${position.y}) ${byId.get(position.id)!.question.trim()}`),
    ].filter(Boolean).join('\n');
    question.score = group.reduce((sum, position) => sum + cents(position.diem), 0) / 100;
    question.rubric = group.flatMap((position) =>
      essayAnswerLines(position.y!, byId.get(position.id)!.answer.trim(), position.diem));
  }
}

export function essayReleaseError(questions: QuestionItem[], plan?: CauItem[]): string | undefined {
  const groups = groupedEssayPositions(plan);
  const essays = questions.filter((q) => q.part === 'part4' || q.type === 'essay');
  if (groups.length && essays.length !== groups.length) {
    return `Tự luận chưa đủ ${groups.length} câu theo đặc tả.`;
  }
  const remainingGroups = new Map(groups.map((group) => [group[0].id, group]));
  for (const [index, question] of essays.entries()) {
    const prefix = `Tự luận Câu ${index + 1}`;
    const rubric = question.rubric ?? [];
    const parts = question.essayParts ?? [];
    const positionId = parts[0]?.positionId ?? '';
    const group = remainingGroups.get(positionId);
    const expectedBlock = group ? group.map((p, i) => `${p.y}) ${parts[i]?.question?.trim() ?? ''}`).join('\n') : '';
    const trimmedQuestion = question.question.trimEnd();
    const textOk = trimmedQuestion === expectedBlock || trimmedQuestion.endsWith(`\n${expectedBlock}`);
    // Mỗi ý có thể gồm nhiều dòng barem liền nhau (mẫu: 0,25 điểm/dòng); tổng các dòng của ý = điểm ý đã chốt
    const lineGroups = rubricGroups(rubric);
    if (groups.length && (!group || parts.length !== group.length || lineGroups.length !== group.length || group.some((p, i) =>
      parts[i]?.positionId !== p.id || !parts[i]?.question?.trim() ||
      lineGroups[i].step !== p.y || cents(lineGroups[i].point) !== cents(p.diem)
      || lineGroups[i].lines.some((line) => !line.detail.startsWith(`${p.y}) `))
    ) || !textOk)) {
      return `${prefix} chưa đúng ý hoặc điểm đã chốt trong đặc tả.`;
    }
    if (group) remainingGroups.delete(positionId);
    if (rubric.length && (rubric.some((step) => !Number.isFinite(step.point) || step.point < 0)
      || rubric.reduce((sum, step) => sum + cents(step.point), 0) !== cents(question.score))) {
      return `${prefix} có tổng điểm hướng dẫn chấm khác điểm ghi trên đề.`;
    }
  }
  return undefined;
}
