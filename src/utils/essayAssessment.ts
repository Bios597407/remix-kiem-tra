import type { CauItem, QuestionItem } from '../types/exam';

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
    .filter(([, group]) => group.some((position) => position.y))     // câu nguyên (không chia ý) chấm theo rubric thường
    .map(([, group]) => group.sort((a, b) => (a.y ?? '').localeCompare(b.y ?? '')));
}

const cents = (point: number) => Math.round(point * 100);

export function balanceRubric(question: QuestionItem): void {
  if (!question.rubric?.length) return;
  const total = cents(question.score);
  const count = question.rubric.length;
  const each = Math.floor(total / count);
  const remainder = total % count;
  question.rubric = question.rubric.map((step, index) => ({
    ...step,
    point: (each + (index >= count - remainder ? 1 : 0)) / 100,
  }));
}

/** Bỏ nhãn "a)" mà AI tự ghi ở đầu ý, vì app đã in nhãn. Chỉ bỏ đúng nhãn của ý đó. */
const unlabel = (text: string, y: string) => text.trim().replace(new RegExp(`^(?:(?:ý|câu)?\\s*\\(?${y}\\s*[).:]\\s*)+`, 'iu'), '').trim() || text.trim();

const MARK = /\s*(?:[([]\s*\d+(?:[.,]\d+)?\s*(?:điểm|đ)\s*[)\]]|[:–-]\s*\d+[.,]\d+\s*(?:điểm|đ)(?=\s*[.;]?\s*$))/gimu;
const tidy = (s: string) => s.replace(/^[\s\-•*;.,]+/u, '').replace(/[\s;.,]+$/u, '').trim();
/** Tách một đoạn hướng dẫn chấm thành từng ý chấm: theo các mốc điểm AI ghi, không có thì theo dòng. */
const stepsIn = (s: string) => (s.match(MARK)?.length ? s.split('\n').flatMap((line) => line.split(MARK)) : s.split('\n')).map(tidy).filter(Boolean);
/** Gộp các ý chấm cạnh nhau cho vừa số mốc 0,25 điểm. Ít ý hơn số mốc thì chia điểm cho các ý đang có, không bịa thêm ý. */
function fitSteps(steps: string[], marks: number): Array<{ text: string; marks: number }> {
  const n = Math.min(steps.length, marks);
  return Array.from({ length: n }, (_, i) => ({
    text: steps.slice(Math.floor(i * steps.length / n), Math.floor((i + 1) * steps.length / n)).join('; '),
    marks: Math.floor((i + 1) * marks / n) - Math.floor(i * marks / n),
  }));
}
const points = (n: number) => String(n).replace('.', ',');

/** App tự chia điểm hướng dẫn chấm theo mốc 0,25, bỏ mọi con số điểm AI tự ghi. Chỉ dùng cho câu AI vừa viết, không đụng câu giáo viên sửa tay. */
export function allotMarks(question: QuestionItem, slot: { items: CauItem[]; score: number }): void {
  const quarter = (point: number) => (cents(point) % 25 ? 0 : cents(point) / 25);
  if (question.essayParts?.length) {
    question.essayParts = question.essayParts.map((part) => {
      const { steps: listed, ...rest } = part as typeof part & { steps?: unknown };
      const marks = quarter(slot.items.find((c) => c.id === part.positionId)?.diem ?? 0);
      const own = Array.isArray(listed) ? listed.filter((s): s is string => typeof s === 'string').flatMap(stepsIn) : [];
      const steps = own.length ? own : stepsIn(String(part.answer ?? ''));
      if (!marks || !steps.length) return rest;
      return { ...rest, answer: fitSteps(steps, marks).map((s) => `- ${s.text} (${points(s.marks / 4)} điểm)`).join('\n') };
    });
    return;
  }
  const marks = quarter(slot.score), steps = (question.rubric ?? []).flatMap((r) => stepsIn(r.detail ?? ''));
  if (marks && steps.length) question.rubric = fitSteps(steps, marks).map((s, i) => ({ step: String(i + 1), point: s.marks / 4, detail: s.text }));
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
    question.essayParts = group.map((position) => {
      const part = byId.get(position.id)!;
      return { ...part, question: unlabel(part.question, position.y!), answer: unlabel(part.answer, position.y!) };
    });
    question.essayParts.forEach((part) => byId.set(part.positionId, part));
    question.question = [
      question.question.trim(),
      ...group.map((position) => `${position.y}) ${byId.get(position.id)!.question.trim()}`),
    ].filter(Boolean).join('\n');
    question.score = group.reduce((sum, position) => sum + cents(position.diem), 0) / 100;
    question.rubric = group.map((position) => ({
      step: position.y!,
      point: position.diem,
      detail: `${position.y}) ${byId.get(position.id)!.answer.trim()}`,
    }));
  }
}

/** Phần dữ kiện chung của câu tự luận chia ý (bỏ các dòng a), b) đã ghép sẵn), để sửa rồi ghép lại không bị lặp. */
export function essayStem(question: QuestionItem): string {
  const block = (question.essayParts ?? []).map((part, i) => `${'abcd'[i]}) ${part.question.trim()}`).join('\n');
  const full = question.question.trimEnd();
  return block && full.endsWith(block) ? full.slice(0, -block.length).trimEnd() : question.question;
}

export function essayReleaseError(questions: QuestionItem[], plan?: CauItem[]): string | undefined {
  const groups = groupedEssayPositions(plan);
  const essays = questions.filter((q) => q.part === 'part4' || q.type === 'essay');
  const planned = new Set((plan ?? []).filter((p) => p.dang === 'TL').map((p) => p.cauSo ?? 0)).size;
  if (groups.length && essays.length !== planned) {
    return `Tự luận chưa đủ ${planned} câu theo đặc tả.`;
  }
  let whole = planned - groups.length;      // số câu nguyên, không chia ý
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
    if (groups.length && !group && !parts.length && whole > 0) whole--;
    else if (groups.length && (!group || parts.length !== group.length || rubric.length !== group.length || group.some((p, i) =>
      parts[i]?.positionId !== p.id || !parts[i]?.question?.trim() ||
      rubric[i].step !== p.y || cents(rubric[i].point) !== cents(p.diem)
      || !rubric[i].detail.startsWith(`${p.y}) `)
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
