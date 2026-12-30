import { QuestionItem, ExamConfig, CauItem, ChuDeItem, LuatConfig, SgkFigure } from '../types/exam';
import { fetchGeminiWithFallback, extractTextFromGeminiResponse, DRAFT_MODELS, safeJsonParse } from '../utils/geminiModels';
import { normalizeExamQuestions, safeString } from '../utils/dataNormalizer';
import { getCachedFileAsBase64 } from '../utils/memoryManager';
import { allotMarks, applyEssayPlan, balanceRubric, essayReleaseError, groupedEssayPositions } from '../utils/essayAssessment';
import { LEVEL_NAMES, LEVELS, TYPE_NAMES, TYPES, bindToSlot, examPlanError, examSlots, planPrompt, slotLabel, type ExamSlot } from '../utils/examPlan';
import { isTechnology, spreadAnswers, styleFaults } from '../utils/examQuality';
import { codeIssues, hasText, sourceDocs } from './examReview';
import { batchSlots, missingData, strayFault, truthFault, outlineBlock, outlinePrompt, readOutline, type Outline } from './examOutline';

export interface GenerationProgressCallback {
  (step: number, message: string): void;
}

/** Mã Gemini đang dùng: mã vừa nhập, mã đã lưu, rồi tới mã cấu hình sẵn. */
export function resolveApiKey(apiKey?: string): string {
  const cleanKey = (k?: string) => {
    if (!k) return '';
    const trimmed = k.trim();
    if (trimmed === 'undefined' || trimmed === 'null' || trimmed === '""') return '';
    return trimmed;
  };

  const userKey =
    cleanKey(apiKey) ||
    cleanKey(localStorage.getItem('exam_ai_gemini_key_v2') || '') ||
    cleanKey(localStorage.getItem('exam_ai_gemini_key') || '') ||
    cleanKey(localStorage.getItem('gemini_api_key') || '');

  const envKey =
    cleanKey(import.meta.env.VITE_GEMINI_API_KEY as string) ||
    (typeof process !== 'undefined'
      ? cleanKey(process.env?.GEMINI_API_KEY) || cleanKey(process.env?.VITE_GEMINI_API_KEY)
      : '');

  return userKey || envKey;
}

export async function generateExamQuestions(
  config: ExamConfig,
  apiKey?: string,
  onProgress?: GenerationProgressCallback,
  isEquivalentMode = false,
  cauList?: CauItem[],
  chuDeList?: ChuDeItem[],
  luat?: LuatConfig,
  approved?: Outline          // dàn ý lập từ bảng ý giáo viên đã duyệt
): Promise<QuestionItem[]> {
  onProgress?.(1, 'Đang phân tích cấu hình, môn học, lớp và bộ sách giáo khoa...');
  await delay(150);

  const fixedQuestions: QuestionItem[] =
    config.keepFixedQuestions && (config.teacherFixedQuestions?.length ?? 0) > 0
      ? (config.teacherFixedQuestions ?? [])
      : [];

  onProgress?.(2, 'Đang trích xuất dữ liệu tài liệu & ngữ liệu bài học...');
  await delay(150);

  onProgress?.(3, 'Đang lập bản đặc tả cấu hình đề thi GDPT 2018...');
  await delay(150);

  onProgress?.(4, 'Đang gọi Gemini để biên soạn đề...');

  const activeApiKey = resolveApiKey(apiKey);

  if (!activeApiKey) {
    throw new Error(
      'Chưa có mã Gemini API Key. Bấm “Cấu hình AI” ở đầu trang để dán mã.'
    );
  }

  try {
    if (cauList?.length) {
      const planned = await generateByPlan(config, activeApiKey, isEquivalentMode, cauList, chuDeList ?? [], luat, onProgress, approved);
      onProgress?.(6, 'Đề đã khớp ma trận. Đang hoàn tất hướng dẫn chấm...');
      return planned;
    }
    const { questions: generated } = await callGeminiAPI(config, activeApiKey, isEquivalentMode, cauList, chuDeList, luat);
    const partOf = (q: QuestionItem) =>
      q.part && ['part1', 'part2', 'part3', 'part4'].includes(q.part) ? q.part
        : q.type === 'true_false_group' || q.subItems?.length ? 'part2'
          : q.type === 'short_answer' ? 'part3'
            : q.type === 'essay' ? 'part4' : 'part1';
    const selected = fixedQuestions.length
      ? (['part1', 'part2', 'part3', 'part4'] as const).flatMap((part) => {
          const locked = fixedQuestions.filter((q) => partOf(q) === part);
          const fresh = generated.filter((q) => partOf(q) === part);
          return [...locked, ...fresh.slice(locked.length)];
        })
      : generated;
    const generatedQuestions = ensureExactQuestionCount(selected, config, cauList, chuDeList, luat);

    onProgress?.(5, 'Đang tính toán biểu điểm và phân bổ thang điểm...');
    await delay(150);
    const groups = groupedEssayPositions(cauList);
    if (groups.length) applyEssayPlan(generatedQuestions, groups);
    const essayError = essayReleaseError(generatedQuestions, cauList);
    if (essayError) throw new Error(essayError);
    const total = generatedQuestions.reduce((sum, q) => sum + Math.round(q.score * 100), 0);
    if (groups.length && total !== Math.round((config.totalScore || 10) * 100)) {
      throw new Error('Đề chưa đúng cấu trúc điểm đã chốt trong đặc tả.');
    }

    onProgress?.(6, 'Đang kiểm tra và chuẩn hóa hướng dẫn chấm...');
    await delay(150);

    return generatedQuestions;
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    throw new Error(translateErrorToVietnamese(rawMsg));
  }
}

/** Việc của môn: Công nghệ theo đủ 6 nguyên tắc của giáo viên, môn khác chỉ nhắc trong lời dặn. */
export const subjectOf = (config: ExamConfig) => config.customSubject || config.subject || 'Môn học';
export const technologyOf = (config: ExamConfig) => isTechnology(subjectOf(config)) && config.gradeLevel !== 'primary' && Number(config.grade) > 5;

/** Nội dung câu kèm đáp án, để cụm sau không hỏi lại và không nói lộ. */
const digest = (q: QuestionItem) => {
  const key = q.type === 'mcq_single' ? q.options?.['ABCD'.indexOf(String(q.correctAnswer).trim().toUpperCase())]
    : q.type === 'true_false_group' ? (q.subItems ?? []).map((s) => `${s.label}) ${s.statement}`).join(' ') : undefined;
  return `${q.question}${key ? ` [${q.type === 'mcq_single' ? 'đáp án: ' : ''}${key}]` : ''}`.replace(/\s+/g, ' ');
};

export const figureLine = (f: SgkFigure) => `figureId "${f.id}"${f.label ? `: ${f.label}` : ''}${f.caption ? ` – ${f.caption}` : ''}`;
export const figureParts = (f: SgkFigure) => [{ text: `HÌNH figureId "${f.id}"` }, { inlineData: { mimeType: 'image/jpeg', data: f.dataUrl.split(',')[1] } }];

/** Lập dàn ý cho cả đề. Không lập được thì vẫn soạn tiếp, chỉ kém phần chống trùng ý. */
async function makeOutline(config: ExamConfig, apiKey: string, slots: ExamSlot[], cauList: CauItem[], chuDeList: ChuDeItem[]): Promise<Outline> {
  try {
    const { text, parts } = await referenceOf(config);
    const technology = technologyOf(config), figures = config.figures ?? [];
    const prompt = outlinePrompt({
      subject: subjectOf(config), grade: String(config.grade), textbook: config.textbook, minutes: config.durationMinutes, reference: text,
      positions: planPrompt(slots, cauList, chuDeList), slots, setting: settingOf(subjectOf(config), String(config.grade)), technology, figures: figures.map(figureLine),
    });
    const { data } = await fetchGeminiWithFallback({ contents: [{ parts: [{ text: prompt }, ...parts, ...figures.flatMap(figureParts)] }] }, apiKey,
      { responseMimeType: 'application/json', maxOutputTokens: 65536, models: DRAFT_MODELS, thinking: 'medium' });
    return readOutline(safeJsonParse(extractTextFromGeminiResponse(data)), slots, figures.map((f) => f.id));
  } catch (error) {
    if (/API key not valid/i.test(error instanceof Error ? error.message : '')) throw error;
    console.warn('Chưa lập được dàn ý, soạn thẳng từ ma trận:', error);
    return new Map();
  }
}

/**
 * Soạn đề theo từng vị trí của ma trận: lập dàn ý cả đề, rồi viết từng cụm nhỏ. Câu nào AI bỏ sót hoặc viết chưa dùng được
 * thì chỉ yêu cầu viết lại đúng câu đó (tối đa 2 lượt bổ sung). Vẫn thiếu thì báo lỗi, không tự điền câu giả.
 * Câu dùng được nhưng cách viết còn kém thì được viết lại một lượt; vẫn kém thì giữ, phần Kiểm đề sẽ nêu ra.
 */
async function generateByPlan(
  config: ExamConfig, apiKey: string, isEquivalent: boolean, cauList: CauItem[], chuDeList: ChuDeItem[],
  luat?: LuatConfig, onProgress?: GenerationProgressCallback, approved?: Outline,
): Promise<QuestionItem[]> {
  const slots = examSlots(cauList);
  const done = new Map<string, QuestionItem>(), weak = new Map<string, QuestionItem>();
  let problems: string[] = [], failure: unknown;
  const figures = config.figures ?? [];
  const technology = technologyOf(config);
  const lesson = sourceDocs(config).filter(hasText).map((d) => d.content).join('\n');
  if (!approved) onProgress?.(3, `Đang lập dàn ý cho ${slots.length} câu để không hỏi trùng...`);
  const outline = approved ?? await makeOutline(config, apiKey, slots, cauList, chuDeList);

  for (let round = 0; round < 3; round++) {
    const missing = slots.filter((slot) => !done.has(slot.key) && !(round > 1 && weak.has(slot.key)));
    if (!missing.length || /API key not valid/i.test(failure instanceof Error ? failure.message : '')) break;
    if (round) onProgress?.(5, `Đang viết lại ${missing.length} câu chưa đạt (lượt ${round})...`);
    else onProgress?.(4, `Đang soạn ${slots.length} câu theo từng cụm nhỏ...`);
    const faults = problems;
    problems = [];
    const queue = batchSlots(missing);
    let finished = 0;
    const work = async () => {
      for (let batch = queue.shift(); batch; batch = queue.shift()) {
        const free = figures.filter((f) => ![...done.values(), ...weak.values()].some((q) => q.figure?.id === f.id));
        // Lượt đầu: hình nào đã giao trong dàn ý thì chỉ cụm chứa câu đó được dùng
        const given = batch.map((s) => outline.get(s.key)?.figure).filter(Boolean);
        let answer: Awaited<ReturnType<typeof callGeminiAPI>>;
        try {
          answer = await callGeminiAPI(config, apiKey, isEquivalent, batch.flatMap((slot) => slot.items), chuDeList, luat, {
            fullPlan: cauList, figures: !round && outline.size ? free.filter((f) => given.includes(f.id)) : free,
            written: [...done.values(), ...weak.values()].filter((q) => !batch!.some((s) => s.key === q.planId)).map(digest),
            problems: faults.filter((x) => batch!.some((s) => x.startsWith(`${slotLabel(s)}:`))), outline,
          });
        } catch (error) {
          failure = error;          // cụm này để lượt sau viết lại; các cụm khác vẫn giữ
          if (/API key not valid/i.test(error instanceof Error ? error.message : '')) queue.length = 0;
          continue;
        }
        const { questions: raw, model } = answer;
        for (const [slot, question] of matchToSlots(raw, batch)) {
          if (!question) { problems.push(`${slotLabel(slot)}: chưa có trong đề`); continue; }
          try {
            const others = [...done, ...weak].filter(([key]) => key !== slot.key).map(([, q]) => q);
            const accepted = { ...acceptDraft(question, slot, chuDeList, figures, others), draftedBy: model };
            const style = [...styleFaults(accepted, { technology }), missingData(outline.get(slot.key), accepted), truthFault(outline.get(slot.key), accepted), strayFault(outline, slot.key, accepted)].filter(Boolean);
            if (style.length) { weak.set(slot.key, accepted); problems.push(`${slotLabel(slot)}: ${style.join('; ')}`); } else { done.set(slot.key, accepted); weak.delete(slot.key); }
          } catch (error) {
            const why = error instanceof Error ? error.message : String(error);
            problems.push(why.startsWith(slotLabel(slot)) ? why : `${slotLabel(slot)}: ${why}`);
          }
        }
        finished += batch.length;
        if (!round) onProgress?.(4, `Đã soạn ${finished} / ${slots.length} câu...`);
      }
    };
    // Lượt đầu chạy mọi cụm cùng lúc cho nhanh; các cụm đã có dàn ý riêng nên không hỏi trùng
    await Promise.all(round || !outline.size ? [work()] : Array.from({ length: queue.length }, () => work()));
    // Các cụm viết cùng lúc nên không biết nhau: soát chéo cả đề bằng mã, câu nào lộ đáp án câu khác, gọi sai tên hay ngược trình tự thì viết lại ngay lượt sau
    if (!round) {
      const written = new Map([...done, ...weak]);
      for (const [key, issues] of Object.entries(codeIssues([...written.values()], [...written.keys()], lesson, technology))) {
        const slot = slots.find((s) => s.key === key)!;
        weak.set(key, written.get(key)!);
        done.delete(key);
        problems.push(`${slotLabel(slot)}: ${issues.map((i) => i.text).join(' ')}`);
      }
    }
  }
  const drafts = slots.map((slot) => done.get(slot.key) ?? weak.get(slot.key));
  const questions = spreadAnswers(drafts.filter((q): q is QuestionItem => !!q))
    .map((q, i) => ({ ...q, id: `${q.planId}_${Date.now()}_${i}` }));
  if (questions.length < slots.length && failure) throw failure;
  const missing = problems.filter((x) => slots.some((s, i) => !drafts[i] && x.startsWith(slotLabel(s))));
  const error = questions.length < slots.length ? `Đề chưa đúng cấu trúc ma trận: ${missing.slice(0, 4).join('; ')}. Hãy bấm tạo lại.`
    : examPlanError(questions, cauList, chuDeList) ?? essayReleaseError(questions, cauList);
  if (error) throw new Error(error);
  return questions;
}

/** Nhận một câu AI vừa viết: gắn vào vị trí ma trận, gắn hình, soi lỗi. Ném lỗi nếu chưa dùng được. */
function acceptDraft(question: QuestionItem, slot: ExamSlot, chuDeList: ChuDeItem[], figures: SgkFigure[], others: QuestionItem[]): QuestionItem {
  if (slot.type === 'TL') allotMarks(question, slot);
  const bound = bindToSlot(question, slot, chuDeList);
  const figureId = String((question as QuestionItem & { figureId?: string }).figureId ?? '').trim();
  bound.figure = figures.find((f) => f.id === figureId);
  if (figureId && !bound.figure) throw new Error(`${slotLabel(slot)}: dùng hình "${figureId}" không có trong danh sách hình đã duyệt`);
  const flaw = draftFlaw(bound, others);
  if (flaw) throw new Error(`${slotLabel(slot)}: ${flaw}`);
  return bound;
}

/**
 * Viết lại một hoặc nhiều câu: giữ nguyên vị trí, bài, mức và điểm trong ma trận; biết lỗi của câu cũ; không lặp câu nào đang có.
 * Trả về các câu viết được; câu nào không viết được thì ghi lý do vào `failed`.
 */
export async function rewriteQuestions(
  config: ExamConfig, apiKey: string, planIds: string[], questions: QuestionItem[],
  cauList: CauItem[], chuDeList: ChuDeItem[], luat: LuatConfig, faults: Record<string, string[]> = {}, rounds = 3, outline?: Outline,
): Promise<{ rewritten: Map<string, QuestionItem>; failed: string[] }> {
  const slots = examSlots(cauList).filter((s) => planIds.includes(s.key));
  if (!slots.length) throw new Error('Không tìm thấy vị trí của câu này trong ma trận.');
  const key = resolveApiKey(apiKey);
  if (!key) throw new Error('Cần mã Gemini để đổi câu. Bấm "Cấu hình AI" ở góc trên để nhập mã.');
  // Câu cũ vẫn nằm trong danh sách để không viết lại y như cũ, nhưng nhường lại hình của nó
  const others = questions.map((q) => (planIds.includes(q.planId ?? '') ? { ...q, figure: undefined } : q));
  const technology = technologyOf(config);
  const rewritten = new Map<string, QuestionItem>(), weak = new Map<string, QuestionItem>();
  const problem = new Map<string, string>();
  try {
    for (let round = 0; round < rounds; round++) {
      const left = slots.filter((s) => !rewritten.has(s.key) && !(round > 1 && weak.has(s.key)));
      if (!left.length) break;
      for (const batch of batchSlots(left)) {
        const now = [...others, ...rewritten.values()];
        const { questions: raw, model } = await callGeminiAPI(config, key, false, batch.flatMap((s) => s.items), chuDeList, luat, {
          fullPlan: cauList, figures: (config.figures ?? []).filter((f) => !now.some((q) => q.figure?.id === f.id)), written: now.map(digest),
          problems: batch.flatMap((s) => [...(faults[s.key] ?? []).map((x) => `${slotLabel(s)}, câu cũ bị lỗi: ${x}`), ...(problem.has(s.key) ? [problem.get(s.key)!] : [])]),
          rewriting: true, outline,
        });
        for (const [slot, question] of matchToSlots(raw, batch)) {
          try {
            if (!question) throw new Error(`${slotLabel(slot)}: AI chưa trả về câu này`);
            const next = { ...acceptDraft(question, slot, chuDeList, config.figures ?? [], now), id: `${slot.key}_${Date.now()}`, draftedBy: model };
            // Viết lại mà rời khỏi ý đã duyệt thì không nhận, dù câu văn có tốt hơn
            const stray = strayFault(outline, slot.key, next);
            if (stray) throw new Error(`${slotLabel(slot)}: ${stray}`);
            const style = [...styleFaults(next, { technology }), missingData(outline?.get(slot.key), next), truthFault(outline?.get(slot.key), next)].filter(Boolean);
            if (style.length) { weak.set(slot.key, next); throw new Error(`${slotLabel(slot)}: ${style.join('; ')}`); }
            rewritten.set(slot.key, next);
          } catch (error) {
            problem.set(slot.key, error instanceof Error ? error.message : String(error));
          }
        }
      }
    }
  } catch (error) {
    if (!rewritten.size && !weak.size) throw new Error(translateErrorToVietnamese(error instanceof Error ? error.message : String(error)));
    console.warn('Dừng viết lại giữa chừng:', error);
  }
  weak.forEach((q, k) => { if (!rewritten.has(k)) rewritten.set(k, q); });
  return { rewritten, failed: slots.filter((s) => !rewritten.has(s.key)).map((s) => problem.get(s.key) ?? `${slotLabel(s)}: chưa viết lại được`) };
}

/** Viết lại đúng một câu. */
export async function rewriteQuestion(
  config: ExamConfig, apiKey: string, planId: string, questions: QuestionItem[],
  cauList: CauItem[], chuDeList: ChuDeItem[], luat: LuatConfig, faults: string[] = [], outline?: Outline,
): Promise<QuestionItem> {
  const { rewritten, failed } = await rewriteQuestions(config, apiKey, [planId], questions, cauList, chuDeList, luat, { [planId]: faults }, 3, outline);
  const next = rewritten.get(planId);
  if (!next) throw new Error(`${failed[0]}. Câu cũ vẫn giữ nguyên.`);
  return next;
}

/** Lỗi máy nhận ra được theo nguyên tắc 3 và 6: nhắc tới hình không có trong đề, hoặc trùng câu đã soạn. */
export function draftFlaw(q: QuestionItem, others: QuestionItem[]): string | undefined {
  const text = [q.passage, q.question, ...(q.subItems ?? []).map((s) => s.statement)].filter(Boolean).join('\n');
  if (q.figure) {
    if (others.some((o) => o.figure?.id === q.figure!.id)) return 'dùng lại hình của câu khác';
    if (!/hình|sơ đồ|đồ thị|biểu đồ|bản vẽ|bảng/iu.test(text)) return 'có kèm hình nhưng câu hỏi không dùng tới hình';
  } else if (/(?:quan sát|dựa vào|xem|nhìn|theo|trong|ở|như|cho)\s+(?:các\s+)?(?:hình(?:\s+(?:vẽ|ảnh))?|sơ đồ|đồ thị|biểu đồ|bản vẽ)\s+(?:bên|dưới|sau|trên(?=\s*[,.:;?]|\s+(?:đây|và))|kèm|\d)/iu.test(text)) {
    return 'nhắc tới hình nhưng đề không có hình, phải ghi dữ kiện thành lời';
  }
  const key = (x: QuestionItem) => [x.question, ...(x.options ?? []), ...(x.subItems ?? []).map((s) => s.statement)].join('|').toLowerCase().replace(/\s+/g, ' ');
  return others.some((o) => key(o) === key(q)) ? 'trùng với câu khác trong đề' : undefined;
}

/** Ghép câu AI trả về với vị trí ma trận theo positionId; AI quên ghi mã thì chỉ ghép theo thứ tự khi đủ đúng số câu của dạng đó. */
export function matchToSlots(raw: QuestionItem[], slots: ExamSlot[]): Array<[ExamSlot, QuestionItem | undefined]> {
  const idOf = (q: QuestionItem) => String((q as QuestionItem & { positionId?: string }).positionId ?? '').trim().toUpperCase();
  const typeOf = (q: QuestionItem) =>
    q.type === 'essay' || q.part === 'part4' ? 'TL'
      : q.type === 'true_false_group' || q.subItems?.length ? 'DS'
        : q.type === 'short_answer' || q.part === 'part3' ? 'TLN' : 'NLC';
  const result = new Map<string, QuestionItem>();
  raw.forEach((q) => {
    const slot = slots.find((s) => s.key === idOf(q));
    if (slot && !result.has(slot.key) && typeOf(q) === slot.type) result.set(slot.key, q);
  });
  TYPES.forEach((type) => {
    const list = slots.filter((s) => s.type === type);
    const same = raw.filter((q) => typeOf(q) === type);
    if (same.length === list.length && same.every((q) => !idOf(q))) list.forEach((s, i) => result.set(s.key, same[i]));
  });
  return slots.map((s) => [s, result.get(s.key)]);
}

export function translateErrorToVietnamese(errorText: string): string {
  const lower = String(errorText).toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('unauthorized') ||
    lower.includes('permission_denied') ||
    lower.includes('invalid api key')
  ) {
    return 'Mã Gemini API Key không hợp lệ hoặc đã bị khóa. Bấm “Cấu hình AI” ở đầu trang để dán mã khác.';
  }
  if (/per_?day/.test(lower) || lower.includes('hết lượt trong ngày')) {
    return 'Mã Gemini này đã hết lượt miễn phí trong ngày. Hãy chờ sang ngày mai hoặc dùng mã khác trong “Cấu hình AI”.';
  }
  if (
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return 'Hệ thống AI đang tạm thời quá tải lượt yêu cầu (Vượt hạn mức Quota). Vui lòng đợi khoảng 30 giây rồi bấm Tạo đề lại.';
  }
  if (lower.includes('requested entity was not found') || lower.includes('not found') || lower.includes('404')) {
    return 'Mô hình AI hiện tại tạm thời không khả dụng (404). Hệ thống đã tự động thử các phiên bản mô hình dự phòng khác.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('fetch failed')
  ) {
    return 'Lỗi kết nối mạng internet! Vui lòng kiểm tra lại đường truyền wifi hoặc kết nối mạng của bạn.';
  }
  if (lower.includes('chưa đúng cấu trúc') || lower.includes('chưa khớp ma trận') || lower.startsWith('tự luận')) {
    return errorText;
  }

  if (/^(AI |Tệp |Chưa tải được)/.test(errorText)) return errorText;

  return `Lỗi kết nối AI: ${errorText}`;
}

export const settingOf = (subject: string, grade: string) => {
  const technology = isTechnology(subject);
  return technology && grade === '11' ? 'sản xuất cơ khí thực tế (xưởng, máy, phôi, chi tiết, bản vẽ, an toàn lao động)'
    : technology ? 'sản xuất, kĩ thuật thực tế đúng với nội dung bài' : 'thực tế đúng với nội dung bài';
};

/** 6 nguyên tắc ra đề của giáo viên. Bắt buộc với mọi lượt soạn, kể cả lượt viết bổ sung. */
export function examPrinciples(subject: string, grade: string, hasFigures = false): string {
  const context = settingOf(subject, grade);
  return `
=== 6 NGUYÊN TẮC RA ĐỀ CỦA GIÁO VIÊN (LUẬT CỨNG, KHÔNG ĐƯỢC BỎ SÓT) ===
1. BÁM SÁCH VÀ CÓ MỞ RỘNG: bám sát kiến thức, hình ảnh, hoạt động trong SGK và tài liệu giáo viên cung cấp. Đồng thời BẮT BUỘC có nội dung mở rộng ngoài SGK: dùng tình huống, sản phẩm, số liệu mới nhưng vẫn đo đúng YCCĐ của vị trí câu và giải được bằng kiến thức đã học.
2. ƯU TIÊN TÌNH HUỐNG hơn học thuộc: đặt câu hỏi trong tình huống ${context}. Hạn chế câu chỉ hỏi lại định nghĩa. Tình huống phải hợp lí về kĩ thuật, không hư cấu.
3. KHAI THÁC DỮ LIỆU CÓ CĂN CỨ: dùng thông tin từ hình, sơ đồ, bảng dữ liệu, đồ thị của tài liệu; học sinh phải đọc và xử lí dữ liệu mới trả lời được. ${hasFigures
    ? 'CHỈ được dùng hình trong DANH SÁCH HÌNH ĐÃ DUYỆT (gửi kèm bên dưới). Câu không gắn "figureId" thì phải ghi đủ dữ kiện thành lời và CẤM nhắc tới hình.'
    : 'Đề xuất ra KHÔNG kèm hình, nên phải ghi đủ dữ kiện thành lời hoặc từng dòng số liệu ngay trong câu; CẤM viết "quan sát hình bên", "theo đồ thị sau" khi không có hình.'} Không bịa số trang, số hiệu hình hay nguồn.
4. PHÂN TẦNG HỌC SINH: câu mức Biết để học sinh trung bình làm được; câu mức Hiểu để học sinh khá thể hiện hiểu bản chất; câu mức Vận dụng để học sinh giỏi thể hiện tư duy.
5. PHÂN HOÁ BẰNG TƯ DUY, KHÔNG ĐÁNH ĐỐ CÂU CHỮ: câu Vận dụng khó vì phải phân tích, so sánh, lập luận nhiều bước hoặc xử lí tình huống mới. Không gài bẫy từ ngữ, không phủ định kép, không phương án nhiễu vô lí; mỗi phương án nhiễu ứng với một sai lầm thật của học sinh.
6. KIỂM TRÙNG LẶP VÀ MỨC NHẬN THỨC trước khi trả kết quả: không có hai câu hỏi cùng một ý; không câu nào lộ đáp án câu khác. Tự giải lại từng câu, chỉ một đáp án đúng. Đối chiếu mức nhận thức THỰC TẾ của câu với mức ghi trong ma trận: câu chỉ cần nhớ lại thì không phải Vận dụng. Câu nào chưa đạt thì viết lại rồi mới trả JSON.
Các nguyên tắc này quyết định CÁCH VIẾT câu; số câu, dạng, nội dung, mức và điểm vẫn theo đúng ma trận.
`;
}

/** Cách viết từng dạng câu, kèm ví dụ về ĐỘ SÂU (lấy bối cảnh ngoài bài để AI không chép lại). */
function writingRules(technology: boolean, skip: boolean): string {
  if (skip) return '';
  return `
=== CÁCH VIẾT TỪNG DẠNG CÂU ===
- Nhiều lựa chọn: lời dẫn dưới 60 từ. Bốn phương án cùng kiểu, dài gần bằng nhau, phương án đúng KHÔNG được dài hay chi tiết hơn hẳn. Câu dẫn không chứa sẵn cụm từ của phương án đúng. Không thêm chú thích trong ngoặc vào phương án ("… (sản xuất đơn chiếc)") vì làm lộ đáp án. Mỗi phương án sai là một nhầm lẫn thật của học sinh, không đưa phương án vô lí cho đủ số.
- Đúng – Sai: ${technology ? 'lời dẫn 30 đến 90 từ, kể một tình huống có dữ kiện (sản phẩm, số lượng, thông số, kết quả đo...). ' : 'lời dẫn đưa đủ dữ kiện chung. '}Các nhận định phải dựa vào dữ kiện đó, không phải bốn câu lí thuyết rời. Lời dẫn CHỈ nêu sự việc và số liệu, không giải thích, không kết luận thay học sinh: điều gì lời dẫn đã nói thì không được hỏi lại trong nhận định. Mỗi con số trong lời dẫn phải được dùng ở ít nhất một nhận định; số liệu chỉ để trang trí thì bỏ. Có cả ý đúng và ý sai. Ý sai phải sai vì hiểu nhầm bản chất; CẤM các từ lộ đáp án như "duy nhất", "không bao giờ", "luôn luôn", "chỉ có thể", "hoàn toàn không".
- Không viết nhận định hay phương án mà đúng sai còn tuỳ điều kiện, tuỳ doanh nghiệp, hoặc tài liệu và kiến thức đã học không đủ để kết luận.
- Tự luận: đề nêu điều kiện nào thì phải cần tới điều kiện đó khi trả lời, và hướng dẫn chấm phải xử lí ĐỦ mọi điều kiện đã nêu. Hướng dẫn chấm chia thành từng ý chấm, hệ thống tự cho mỗi ý 0,25 điểm: câu 1 điểm viết đúng 4 phần tử "rubric", ý 0,5 điểm viết đúng 2 phần tử "steps". Mỗi ý chấm là một điều cụ thể học sinh phải viết ra; KHÔNG ghi con số điểm.
- Số liệu nhiều thì mỗi dòng một thông số, xuống dòng bằng \\n, không vẽ bảng bằng kí tự.
- Đúng kĩ thuật: vật liệu, máy, phương pháp gia công và trình tự nguyên công phải đúng với sản phẩm (răng của bánh răng tạo bằng phay lăn, xọc hoặc chuốt chứ không tiện; mài sau nhiệt luyện...). Không chắc thì chọn sản phẩm khác đơn giản hơn. Khẳng định "đầy đủ các bước", "đúng trình tự" thì phải đối chiếu từng bước với tài liệu.
- Lời văn trong sáng, câu ngắn, đúng thuật ngữ của tài liệu. Các chữ xếp hạng "cốt lõi", "chính", "cơ bản", "nền tảng" chỉ dùng cho đúng khái niệm mà tài liệu dùng chữ đó. Không dùng "tối ưu nhất", "cực cao", "mạnh mẽ" hay lời mở đầu chung chung.${technology ? `

VÍ DỤ VỀ ĐỘ SÂU (chỉ học cách viết, KHÔNG dùng lại nội dung, sản phẩm hay số liệu):
· Nhiều lựa chọn, mức Hiểu: "Một mẻ 200 bánh răng sau khi tôi có độ cứng đạt yêu cầu nhưng 18 chiếc bị nứt ở chân răng khi va đập nhẹ. Khâu nào nhiều khả năng đã bị bỏ qua?" Phương án: "Ram sau khi tôi" / "Mài mặt đầu" / "Sơn chống gỉ" / "Đo độ nhám".
· Đúng – Sai: lời dẫn "Xưởng so sánh hai cách khoan 6 lỗ trên mặt bích. Cách 1: khoan tay theo vạch dấu, 9 phút một chiếc, sai lệch vị trí lỗ đến 0,4 mm. Cách 2: khoan có đồ gá, 4 phút một chiếc, sai lệch đến 0,1 mm, làm đồ gá mất 10 giờ. Bản vẽ cho phép sai lệch 0,2 mm. Đơn hàng 300 chiếc." Nhận định vận dụng: "Tính cả thời gian làm đồ gá, cách 2 vẫn xong đơn hàng sớm hơn cách 1." Học sinh phải tính rồi mới kết luận được.` : ''}
`;
}

/** Tài liệu và phạm vi giáo viên đưa, dùng chung cho dàn ý và cho lượt viết câu. */
export async function referenceOf(config: ExamConfig) {
  let referenceContext = '';
  const requestParts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];

  // 1. Read verbatim and include all files in ONE request
  if (config.uploadedDocs && config.uploadedDocs.length > 0) {
    referenceContext += `\n\n=== DANH SÁCH TÀI LIỆU THAM CHIẾU NGUYÊN VĂN (${config.uploadedDocs.length} file) ===\n`;
    
    let fileCounter = 1;
    for (const doc of config.uploadedDocs) {
      const label = `=== TÀI LIỆU SỐ ${fileCounter}: ${doc.name} ===`;
      referenceContext += `\n${label}\n`;
      
      // For text-based docs (DOCX, TXT), use the pre-extracted content
      if (doc.content && !/\.(pdf|png|jpe?g|webp)$/i.test(doc.name) && !doc.mimeType?.startsWith('image/')) {
        referenceContext += `${doc.content}\n`;
      } else {
        referenceContext += `(Xem dữ liệu binary/image đính kèm cho file này)\n`;
        if (doc.id) {
          try {
            const b64Res = await getCachedFileAsBase64(doc.id);
            if (b64Res) {
              requestParts.push({
                inlineData: {
                  mimeType: b64Res.mimeType,
                  data: b64Res.base64,
                },
              });
            }
          } catch (e) {
            console.warn(`Could not get base64 for ${doc.name}`, e);
          }
        }
      }
      fileCounter++;
    }
  }

  if (config.readingPassage && config.readingPassage.trim()) {
    referenceContext += `\n\n=== NGỮ LIỆU / TỔNG HỢP KIẾN THỨC CỐT LÕI ===\n${config.readingPassage}`;
  }
  if (config.teacherNotes && config.teacherNotes.trim()) {
    referenceContext += `\n\n=== CHỈ DẪN / YÊU CẦU NỘI DUNG TỰ DO CỦA GIÁO VIÊN ===\n${config.teacherNotes}`;
  }

  const teacherScope = [
    ['Tên bài / Chủ đề', config.topicTitle],
    ['Chương / Phạm vi', config.knowledgeScope || config.chapter],
    ['Yêu cầu cần đạt', config.learningOutcomes],
  ].filter(([, value]) => value?.trim());
  if (teacherScope.length) {
    referenceContext += '\n\n=== PHẠM VI VÀ YÊU CẦU CẦN ĐẠT DO GIÁO VIÊN NHẬP ===\n';
    referenceContext += teacherScope.map(([label, value]) => `${label}: ${value?.trim()}`).join('\n');
  }

  return { text: referenceContext, parts: requestParts };
}

async function callGeminiAPI(
  config: ExamConfig,
  apiKey: string,
  isEquivalent: boolean,
  cauList?: CauItem[],
  chuDeList?: ChuDeItem[],
  luat?: LuatConfig,
  progress?: { fullPlan: CauItem[]; figures: SgkFigure[]; written: string[]; problems: string[]; outline?: Outline; rewriting?: boolean },
): Promise<{ questions: QuestionItem[]; model: string }> {
  const p1 = cauList && cauList.length > 0 ? cauList.filter(c => c.dang === 'NLC').length : (luat?.nlcCount ?? config.sectionCounts.part1 ?? 12);
  const p2 = cauList && cauList.length > 0 ? new Set(cauList.filter(c => c.dang === 'DS').map(c => c.cauSo || 1)).size : (luat?.dsCount ?? config.sectionCounts.part2 ?? 4);
  const p3 = cauList && cauList.length > 0 ? cauList.filter(c => c.dang === 'TLN').length : (luat?.tlnCount ?? config.sectionCounts.part3 ?? 0);
  const p4 = cauList && cauList.length > 0 ? new Set(cauList.filter(c => c.dang === 'TL').map(c => c.cauSo || 1)).size : (luat?.tlCount ?? config.sectionCounts.part4 ?? 3);

  const subject = config.customSubject || config.subject || 'Môn học';
  const cognitiveList =
    config.gradeLevel === 'primary'
      ? 'Mức 1, Mức 2, Mức 3'
      : 'Biết, Hiểu, Vận dụng';

  const { text: referenceContext, parts: requestParts } = await referenceOf(config);

  // Question Blueprint from cauList if provided
  let questionBlueprint = '';
  const slots = examSlots(cauList);
  if (cauList && slots.length) {
    questionBlueprint = `
=== DANH SÁCH VỊ TRÍ CÂU THEO MA TRẬN VÀ ĐẶC TẢ ĐÃ DUYỆT (BẮT BUỘC KHỚP 100%) ===
${planPrompt(slots, progress?.fullPlan ?? cauList, chuDeList || [])}

- Mỗi positionId viết đúng MỘT câu, ghi lại positionId đó trong JSON. Không thêm, không bớt, không đổi dạng.
- Câu hỏi phải đo đúng nội dung, đúng mức độ và đúng yêu cầu cần đạt ghi ở vị trí đó. Với Đúng – Sai, từng ý theo đúng mức của ý.
- Không lặp lại kiến thức hoặc số liệu giữa các câu; không để câu này lộ đáp án câu khác.
- Nếu quy chuẩn chung ở trên khác danh sách này thì làm theo danh sách này.
${outlineBlock(progress?.outline ?? new Map(), slots)}${progress?.written.length ? `\nCÁC CÂU ĐÃ SOẠN (chỉ viết các vị trí ở trên, không hỏi lại ý nào dưới đây, không nói sẵn đáp án của câu nào):\n${progress.written.map((q) => `- ${q}`).join('\n')}\n` : ''}${progress?.problems.length ? `\nLỖI CỦA LƯỢT TRƯỚC PHẢI SỬA:\n${progress.problems.map((x) => `- ${x}`).join('\n')}\n${progress.rewriting && progress.outline?.size ? 'Câu bị báo trùng ý hoặc lệch ý thì viết lại cho đúng ý được giao trong dàn ý, không chỉ đổi lời văn hay bối cảnh.\n' : progress.rewriting ? 'Câu bị báo trùng ý hoặc lộ đáp án thì phải hỏi sang một ý KHÁC của cùng yêu cầu cần đạt, không chỉ đổi lời văn hay bối cảnh.\n' : ''}` : ''}`;
  }

  const noDocumentInstruction = !referenceContext.trim()
    ? `BẮT BUỘC: Giáo viên KHÔNG tải tài liệu đính kèm. Bạn BẮT BUỘC phải dựa đúng vào kiến thức chuẩn Sách Giáo Khoa môn ${subject}, Lớp ${config.grade}, Bộ sách "${config.textbook}" thuộc Chương trình GDPT 2018 Việt Nam để biên soạn câu hỏi chuyên môn thực tế, có chiều sâu.`
    : '';

  const isPrimary = config.gradeLevel === 'primary' || Number(config.grade) <= 5;
  const isVan = subject.toLowerCase().includes('văn') || subject.toLowerCase().includes('ngữ văn');

  const plan = progress?.fullPlan ?? cauList ?? [];
  const pointsOf = (list: CauItem[]) => String(Math.round(list.reduce((sum, c) => sum + c.diem, 0) * 100) / 100).replace('.', ',');
  const structure = [
    ...TYPES.map((type) => {
      const count = examSlots(plan).filter((slot) => slot.type === type).length;
      return `   - Dạng ${TYPE_NAMES[type]}: ${count ? `${count} câu, ${pointsOf(plan.filter((c) => c.dang === type))} điểm` : 'KHÔNG dùng'}.`;
    }),
    ...LEVELS.map((level) => `   - Mức ${LEVEL_NAMES[level]}: ${pointsOf(plan.filter((c) => c.muc === level))} điểm.`),
  ].join('\n');

  let tierPromptRules = `
QUY CHUẨN ĐỀ THI GDPT 2018 (CV 7991):
1. Không hiển thị bất kỳ số tổng điểm nào do AI tự tính toán (Code của hệ thống sẽ kiểm soát 100% điểm số).
2. Tên chương, nội dung và YCCĐ bám sát danh mục đã cung cấp.
3. Đúng - Sai: Mỗi câu lớn có 4 nhận định a, b, c, d liên quan đến một ngữ cảnh chung.
4. Tự luận: Có bảng tiêu chí và barem bước giải chi tiết.
`;
  if (isPrimary) {
    tierPromptRules = `
QUY CHUẨN KHẢO THÍ TIỂU HỌC (THEO THÔNG TƯ 27/2020/TT-BGDĐT):
1. 3 MỨC ĐỘ NHẬN THỨC ĐẶC THÙ:
   - "Mức 1" (Nhận biết, nhắc lại): Nhận biết, nhắc lại, mô tả được kiến thức/kỹ năng trong tình huống quen thuộc (chiếm ~40-50%).
   - "Mức 2" (Thông hiểu, kết nối): Kết nối, sắp xếp để giải quyết tình huống tương tự (chiếm ~30-40%).
   - "Mức 3" (Vận dụng): Vận dụng vào tình huống mới hoặc liên hệ giải quyết vấn đề thực tế (chiếm ~20-30%).
2. ĐỊNH DẠNG CÂU HỎI TIỂU HỌC:
   - Trắc nghiệm 4 lựa chọn đơn giản (Phần I).
   - Tự luận viết ngắn, điền khuyết, hoặc bài toán có lời văn (Phần IV).
3. ĐỘNG TỪ BẢN ĐẶC TẢ:
   - Mức 1: Đọc được, viết được, nhận biết được, tính nhẩm trực tiếp.
   - Mức 2: Thực hiện phép tính có nhớ, tóm tắt bài toán, so sánh số, điền dấu.
   - Mức 3: Giải bài toán có lời văn (2-3 bước tính), giải quyết tình huống thực tế đời sống.`;
  } else if (isVan) {
    tierPromptRules = `
QUY CHUẨN MÔN NGỮ VĂN THCS & THPT (THEO CÔNG VĂN 7991/BGDĐT-GDTrH):
1. 3 MỨC ĐỘ NHẬN THỨC: Nhận biết (40%), Thông hiểu (30%), Vận dụng (30%). TUYỆT ĐỐI KHÔNG chia "Vận dụng cao" thành cột riêng.
2. CẤU TRÚC ĐỀ MÔN NGỮ VĂN:
   - Phần I: ĐỌC HIỂU (4,0 điểm): Dùng ngữ liệu văn bản hoàn chỉnh ngoài SGK. Gồm các câu hỏi đọc hiểu mức độ Nhận biết, Thông hiểu và Vận dụng.
   - Phần II: VIẾT (6,0 điểm): Câu 1 viết đoạn văn (2,0đ) và Câu 2 viết bài văn hoàn chỉnh (4,0đ).
3. ĐỘNG TỪ CHUẨN GDPT 2018:
   - Nhận biết: Nhận biết được ngôi kể, nhân vật, thể thơ, từ ngữ, chi tiết, phương thức biểu đạt...
   - Thông hiểu: Phân tích được tác dụng biện pháp tu từ, giải thích ý nghĩa hình ảnh, thông điệp...
   - Vận dụng: Rút ra bài học, liên hệ thực tiễn, thể hiện thái độ/quan điểm bản thân.`;
  } else {
    tierPromptRules = `
QUY CHUẨN THCS & THPT (THEO CÔNG VĂN 7991/BGDĐT-GDTrH & THÔNG TƯ 22/2021/TT-BGDĐT):
1. CẤU TRÚC ĐỀ (theo ma trận đã duyệt):
${structure}
2. YÊU CẦU NỘI DUNG VÀ YCCĐ (NGUYÊN TẮC KHÔNG TỰ SÁNG TÁC):
   - Tên chương, đơn vị kiến thức và YCCĐ CHỈ ĐƯỢC LẤY từ thông tin/tài liệu giáo viên đã cung cấp.
   - Nếu nội dung thiếu YCCĐ, BẮT BUỘC ghi rõ nhãn "THIẾU YCCĐ – cần bổ sung", TUYỆT ĐỐI KHÔNG điền chữ chung chung suy đoán!`;
  }

  const essayGroups = groupedEssayPositions(cauList);
  const essayJsonInstruction = essayGroups.length ? `
TỰ LUẬN THEO TỪNG Ý (chỉ áp dụng part4):
- Mỗi câu lớn là một đối tượng JSON. Trường "question" chỉ ghi dữ kiện chung hoặc để trống.
- Câu tự luận KHÔNG có mã trong danh sách dưới đây là câu nguyên: dùng "rubric" như bình thường, không dùng "essayParts".
- Câu có mã trong danh sách bắt buộc dùng "essayParts": [{"positionId": "mã vị trí trong bảng", "question": "câu hỏi riêng của ý", "steps": ["ý chấm 1", "ý chấm 2"]}].
- Dùng chính xác các mã sau, theo đúng thứ tự câu; mỗi mã đúng một lần. Giáo viên đã chốt điểm cho từng mã, hệ thống tự gán điểm: mỗi phần tử của "steps" được đúng 0,25 điểm, nên viết ĐÚNG số ý chấm ghi cạnh mã. Không ghi con số điểm nào.
${essayGroups.map(group => group.map(position => `${position.y}) ${position.id}: ${Math.max(1, Math.round(position.diem * 4))} ý chấm`).join(', ')).join('\n')}
` : '';

  const figures = progress?.figures ?? [];
  const figureRules = figures.length ? `
=== DANH SÁCH HÌNH SGK ĐÃ DUYỆT (ảnh gửi kèm, trước mỗi ảnh có nhãn mã hình) ===
${figures.map((f) => `- ${figureLine(f)}`).join('\n')}
- Câu dùng hình phải ghi "figureId" đúng mã trên. Hệ thống in hình đó NGAY DƯỚI câu dẫn, KHÔNG in số hiệu và chú thích của sách; trong câu gọi là "hình dưới đây".
- Mỗi hình dùng cho nhiều nhất MỘT câu. Cố gắng dùng hết các hình, mỗi hình đặt vào vị trí có nội dung và YCCĐ phù hợp; hình không phù hợp với vị trí nào thì bỏ qua.
- Câu phải cần QUAN SÁT hình mới trả lời được. Chỉ hỏi điều nhìn rõ trong ảnh gửi kèm; kích thước, chữ mờ không đọc chắc thì không hỏi.
- Nếu chữ trong hình đã ghi sẵn đáp án thì hỏi điều khác.
` : '';

  const whole = !progress || !slots.length || slots.length === examSlots(plan).length;
  const prompt = `Bạn là Chuyên gia Khảo thí và Đo lường Giáo dục hàng đầu của Bộ Giáo dục & Đào tạo Việt Nam.
${referenceContext}

Nhiệm vụ: ${whole ? 'Biên soạn một bộ đề kiểm tra gốc' : `Viết ${slots.length} câu thuộc các vị trí nêu bên dưới của một đề kiểm tra`}, tuân thủ quy định của Bộ GD&ĐT, cho:
- Cấp học: ${isPrimary ? 'Tiểu học (Thông tư 27/2020)' : Number(config.grade) <= 9 ? 'THCS (Công văn 7991)' : 'THPT (Công văn 7991 & Cấu trúc 2025)'}
- Khối lớp: Lớp ${config.grade} | Môn học: ${subject}
- Bộ sách: ${config.textbook} | Thời gian: ${config.durationMinutes} phút
${isEquivalent ? 'CHÚ Ý: Chế độ TẠO ĐỀ TƯƠNG ĐƯƠNG (Đề B): Giữ nguyên ma trận nhưng thay mới 100% số liệu và ngữ cảnh.' : ''}

${noDocumentInstruction}

${tierPromptRules}

${examPrinciples(subject, String(config.grade), figures.length > 0)}
${writingRules(technologyOf(config), isPrimary || isVan)}
${figureRules}
${questionBlueprint}
${essayJsonInstruction}

CẤU TRÚC SỐ LƯỢNG CÂU BẮT BUỘC (PHẢI KHỚP 100%):
- Phần I (Trắc nghiệm nhiều lựa chọn): ${p1} câu.
- Phần II (Trắc nghiệm Đúng/Sai 4 ý): ${p2} câu.
- Phần III (Trả lời ngắn): ${p3} câu.
- Phần IV (Tự luận): ${p4} câu. Giữ các ý a/b/... trong cùng câu lớn theo bảng phân bổ; thể hiện từng ý trong đề và hướng dẫn chấm.

YÊU CẦU ĐỊNH DẠNG JSON (Mảng các đối tượng QuestionItem):
[
  {
    "positionId": "NLC1",${figures.length ? '\n    "figureId": "mã hình nếu câu dùng hình, không dùng thì bỏ trường này",' : ''}
    "question": "Nội dung câu hỏi rõ ràng, sư phạm, chuẩn mực...",
    "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
    "correctAnswer": "A",
    "explanation": "Lời giải ngắn, nêu căn cứ; nói bằng nội dung phương án, KHÔNG gọi tên A, B, C, D",
    "level": "${isPrimary ? 'Mức 1' : 'Biết'}" hoặc "${isPrimary ? 'Mức 2' : 'Hiểu'}" hoặc "${isPrimary ? 'Mức 3' : 'Vận dụng'}",
    "part": "part1" hoặc "part2" hoặc "part3" hoặc "part4",
    "type": "mcq_single" hoặc "true_false_group" hoặc "short_answer" hoặc "essay",
    "topic": "Tên chủ đề/bài học trọng tâm",
    "subItems": [
      {"id": "a", "label": "a", "statement": "...", "isCorrect": true, "explanation": "..."},
      {"id": "b", "label": "b", "statement": "...", "isCorrect": false, "explanation": "..."},
      {"id": "c", "label": "c", "statement": "...", "isCorrect": true, "explanation": "..."},
      {"id": "d", "label": "d", "statement": "...", "isCorrect": false, "explanation": "..."}
    ],
    "rubric": [
      {"step": "1", "detail": "một ý chấm"},
      {"step": "2", "detail": "một ý chấm"}
    ]
  }
]
`;

  requestParts.unshift({ text: prompt });
  requestParts.push(...figures.flatMap(figureParts));

  const { data, usedModel } = await fetchGeminiWithFallback(
    { contents: [{ parts: requestParts }] },
    apiKey,
    {
      temperature: 0.4,
      models: DRAFT_MODELS,
      // Đã có dàn ý thì chỉ còn viết ra câu; viết lại câu lỗi thì phải cân nhắc để không trùng lần nữa
      thinking: progress?.problems.length ? 'high' : 'medium',
      responseMimeType: 'application/json',
      maxOutputTokens: 65536, // Maximum output to prevent truncation
    }
  );

  const rawText = extractTextFromGeminiResponse(data);
  if (!rawText) throw new Error('AI không phản hồi nội dung đề thi.');

  const parsed = safeJsonParse(rawText);
  const questionsList = extractQuestionArray(parsed);

  if (questionsList && questionsList.length > 0) {
    return { questions: normalizeExamQuestions(questionsList), model: usedModel };
  }

  throw new Error('Không bóc tách được mảng câu hỏi từ phản hồi AI.');
}



function extractQuestionArray(parsed: unknown): QuestionItem[] | null {
  if (!parsed) return null;
  if (Array.isArray(parsed) && parsed.length > 0) {
    return parsed as QuestionItem[];
  }
  if (typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const candidateKeys = [
      'questions',
      'items',
      'data',
      'exam',
      'results',
      'content',
      'questionList',
      'list',
      'cauHoi',
      'deThi',
      'cau_hoi',
    ];
    for (const key of candidateKeys) {
      if (Array.isArray(obj[key]) && (obj[key] as unknown[]).length > 0) {
        return obj[key] as QuestionItem[];
      }
    }
    for (const val of Object.values(obj)) {
      if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'object') {
        return val as QuestionItem[];
      }
    }
  }
  return null;
}

export function applyScoringRules(
  questions: QuestionItem[],
  config: ExamConfig,
  cauList?: CauItem[],
  luat?: LuatConfig
): void {
  const targetTotal = config.totalScore || 10;
  if (questions.length === 0) return;

  const isPrimary = config.gradeLevel === 'primary' || Number(config.grade) <= 5;

  if (isPrimary) {
    // Primary School (TT 27/2020): Balanced between TN (MCQ) and TL (Essay/Short answers)
    const mcqQuestions = questions.filter((q) => q.part === 'part1' || q.type === 'mcq_single');
    const essayQuestions = questions.filter((q) => q.part !== 'part1' && q.type !== 'mcq_single');

    const tnRatio = (config.cognitiveDist?.['Mức 1'] ?? 50) >= 50 ? 0.5 : 0.4;
    const tnTotalTarget = Math.round(targetTotal * tnRatio * 10) / 10;
    const tlTotalTarget = targetTotal - tnTotalTarget;

    if (mcqQuestions.length > 0) {
      const perMcq = Number((tnTotalTarget / mcqQuestions.length).toFixed(2));
      mcqQuestions.forEach((q) => (q.score = perMcq));
    }

    if (essayQuestions.length > 0) {
      const perEssay = Number((tlTotalTarget / essayQuestions.length).toFixed(2));
      essayQuestions.forEach((q) => {
        q.score = perEssay;
      });
    }
  } else {
    // Secondary & High School (CV 7991):
    const part1 = questions.filter((q) => q.part === 'part1');
    const part2 = questions.filter((q) => q.part === 'part2');
    const part3 = questions.filter((q) => q.part === 'part3');
    const part4 = questions.filter((q) => q.part === 'part4');

    const nlcP = luat?.nlcPrice ?? 0.25;
    const dsP = (luat?.dsPricePerSub ?? 0.25) * (luat?.dsSubItems ?? 4);
    const tlnP = luat?.tlnPrice ?? 0.5;

    part1.forEach((q) => (q.score = nlcP));
    part2.forEach((q) => (q.score = dsP));
    part3.forEach((q) => (q.score = tlnP));

    const allocated =
      part1.reduce((s, q) => s + q.score, 0) +
      part2.reduce((s, q) => s + q.score, 0) +
      part3.reduce((s, q) => s + q.score, 0);

    if (part4.length > 0) {
      const remaining = Math.max(0, targetTotal - allocated);
      const perEssay = Number((remaining / part4.length).toFixed(2));
      part4.forEach((q) => {
        q.score = perEssay;
      });
    } else {
      const currentSum = questions.reduce((s, q) => s + (q.score || 0), 0);
      if (currentSum > 0) {
        questions.forEach((q) => {
          q.score = Number(((q.score / currentSum) * targetTotal).toFixed(2));
        });
      }
    }
  }

  const sum = Number(questions.reduce((s, q) => s + (q.score || 0), 0).toFixed(2));
  const diff = Number((targetTotal - sum).toFixed(2));
  if (diff !== 0 && questions.length > 0) {
    questions[questions.length - 1].score = Number(
      (questions[questions.length - 1].score + diff).toFixed(2)
    );
  }
  questions.filter((q) => q.part === 'part4' || q.type === 'essay' || (isPrimary && q.part !== 'part1'))
    .forEach(balanceRubric);
}

function delay(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

export function ensureExactQuestionCount(
  questions: QuestionItem[],
  config: ExamConfig,
  cauList?: CauItem[],
  chuDeList?: ChuDeItem[],
  luat?: LuatConfig
): QuestionItem[] {
  const p1 = cauList && cauList.length > 0 ? cauList.filter(c => c.dang === 'NLC').length : (luat?.nlcCount ?? config.sectionCounts.part1 ?? 12);
  const p2 = cauList && cauList.length > 0 ? new Set(cauList.filter(c => c.dang === 'DS').map(c => c.cauSo || 1)).size : (luat?.dsCount ?? config.sectionCounts.part2 ?? 4);
  const p3 = cauList && cauList.length > 0 ? cauList.filter(c => c.dang === 'TLN').length : (luat?.tlnCount ?? config.sectionCounts.part3 ?? 0);
  const p4 = cauList && cauList.length > 0 ? new Set(cauList.filter(c => c.dang === 'TL').map(c => c.cauSo || 1)).size : (luat?.tlCount ?? config.sectionCounts.part4 ?? 3);

  const topic = config.topicTitle || config.customSubject || config.subject || 'Kiến thức trọng tâm';

  // 1. Strictly normalize part and type for all input questions
  const normalized = (Array.isArray(questions) ? questions : [])
    .filter(q => q && (safeString(q.question).trim().length > 1 || (q.part === 'part4' && q.essayParts?.length)))
    .map((q, idx) => {
    let part = q.part;
    let type = q.type;

    if (!part || !['part1', 'part2', 'part3', 'part4'].includes(part)) {
      if (type === 'mcq_single' || (q.options && q.options.length >= 2)) {
        part = 'part1';
      } else if (type === 'true_false_group' || (q.subItems && q.subItems.length > 0)) {
        part = 'part2';
      } else if (type === 'short_answer') {
        part = 'part3';
      } else if (type === 'essay') {
        part = 'part4';
      } else {
        part = 'part1';
      }
    }

    if (part === 'part1') type = 'mcq_single';
    if (part === 'part2') type = 'true_false_group';
    if (part === 'part3') type = 'short_answer';
    if (part === 'part4') type = 'essay';

    return {
      ...q,
      part,
      type,
      id: q.id || `q_${Date.now()}_${idx}`,
    };
  });

  const part1 = normalized.filter((q) => q.part === 'part1');
  const part2 = normalized.filter((q) => q.part === 'part2');
  const part3 = normalized.filter((q) => q.part === 'part3');
  const part4 = normalized.filter((q) => q.part === 'part4');

  if (cauList?.length) {
    const parts = [
      { questions: part1, expected: p1, label: 'nhiều lựa chọn' },
      { questions: part2, expected: p2, label: 'Đúng–Sai' },
      { questions: part3, expected: p3, label: 'trả lời ngắn' },
      { questions: part4, expected: p4, label: 'tự luận' },
    ];
    const mismatch = parts.filter((part) => part.questions.length !== part.expected);
    if (mismatch.length) {
      throw new Error(`Đề chưa đúng cấu trúc: ${mismatch.map((part) =>
        `phần ${part.label} cần ${part.expected} câu, nhận được ${part.questions.length}`).join('; ')}.`);
    }
  }

  // Fix Part 1
  while (part1.length < p1) {
    const idx = part1.length + 1;
    part1.push({
      id: `q_p1_fill_${Date.now()}_${idx}`,
      part: 'part1',
      type: 'mcq_single',
      level: idx % 2 === 0 ? 'Thông hiểu' : 'Nhận biết',
      topic,
      question: `Cho chủ đề ${topic}, khẳng định nào sau đây là ĐÚNG khi xét tính chất cốt lõi của bài toán?`,
      options: [
        'Phương án A: Khẳng định đúng chuẩn bản chất kiến thức GDPT 2018.',
        'Phương án B: Nhầm lẫn giữa khái niệm giả thiết và kết luận.',
        'Phương án C: Bỏ quên điều kiện xác định cơ bản.',
        'Phương án D: Tính toán sai dấu và đơn vị đo.',
      ],
      correctAnswer: 'A',
      explanation: 'Phương án A đúng theo định lý và chuẩn kiến thức GDPT 2018.',
      distractorAnalysis: {
        B: 'Sai do nhầm lẫn điều kiện.',
        C: 'Sai do thiếu điều kiện xác định.',
        D: 'Sai do tính toán sai dấu.',
      },
      score: 0.25,
    });
  }

  // Fix Part 2
  while (part2.length < p2) {
    const idx = part2.length + 1;
    part2.push({
      id: `q_p2_fill_${Date.now()}_${idx}`,
      part: 'part2',
      type: 'true_false_group',
      level: 'Thông hiểu',
      topic,
      question: `Cho bối cảnh bài toán thuộc chủ đề ${topic}. Mức độ đúng/sai của các nhận định sau:`,
      subItems: [
        { id: 'a', label: 'a', statement: 'Mệnh đề a mô tả đúng định lý cốt lõi.', isCorrect: true, explanation: 'Mệnh đề a đúng.' },
        { id: 'b', label: 'b', statement: 'Mệnh đề b khẳng định đúng tính chất.', isCorrect: true, explanation: 'Mệnh đề b đúng.' },
        { id: 'c', label: 'c', statement: 'Mệnh đề c vi phạm điều kiện xác định.', isCorrect: false, explanation: 'Mệnh đề c sai.' },
        { id: 'd', label: 'd', statement: 'Mệnh đề d tính toán sai đơn vị.', isCorrect: false, explanation: 'Mệnh đề d sai.' },
      ],
      correctAnswer: 'a:Đ | b:Đ | c:S | d:S',
      explanation: 'Giải thích tổng quan các nhận định a, b, c, d.',
      score: 1.0,
    });
  }

  // Fix Part 3
  while (part3.length < p3) {
    const idx = part3.length + 1;
    part3.push({
      id: `q_p3_fill_${Date.now()}_${idx}`,
      part: 'part3',
      type: 'short_answer',
      level: 'Vận dụng',
      topic,
      question: `Xét bài toán thuộc chủ đề ${topic}. Tính giá trị biểu thức $S$ và điền kết quả số làm tròn đến hàng phần mười.`,
      correctAnswer: '12.5',
      explanation: 'Áp dụng công thức giải nhanh thu được kết quả $S = 12.5$.',
      score: 0.5,
    });
  }

  // Fix Part 4
  while (part4.length < p4) {
    const idx = part4.length + 1;
    part4.push({
      id: `q_p4_fill_${Date.now()}_${idx}`,
      part: 'part4',
      type: 'essay',
      level: 'Vận dụng cao',
      topic,
      question: `Trình bày chi tiết các bước giải bài toán thực tế thuộc chủ đề ${topic}.`,
      correctAnswer: 'Hướng dẫn chấm tự luận chi tiết.',
      explanation: 'Giải thích chi tiết quy trình giải.',
      rubric: [
        { step: 'Bước 1', point: 0.5, detail: 'Lập biểu thức và đặt điều kiện' },
        { step: 'Bước 2', point: 1.0, detail: 'Biến đổi, tính toán và kết luận' },
      ],
      score: 1.5,
    });
  }

  // Trim excesses if any to match exact section count
  const finalPart1 = part1.slice(0, p1);
  const finalPart2 = part2.slice(0, p2);
  const finalPart3 = part3.slice(0, p3);
  const finalPart4 = part4.slice(0, p4);

  const result = [...finalPart1, ...finalPart2, ...finalPart3, ...finalPart4];
  applyScoringRules(result, config, cauList, luat);
  return result;
}
