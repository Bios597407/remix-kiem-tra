/**
 * Centralized Gemini AI Model Management & Fallback Logic
 * Version: 2025.10.15 - Strict HTTP 404 Prevention
 */

export const DEFAULT_MODEL = 'gemini-3-flash-preview';

/** Các mô hình dự phòng, thử lần lượt khi mô hình trước không dùng được. */
export const FALLBACK_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.8-flash',
  'gemini-3-flash-preview',
];
/** Mô hình nhẹ: chỉ dùng khi mọi mô hình khác đều không được, vì câu hỏi viết ra kém hơn hẳn. */
export const LIGHT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

/** Tách ý và soạn đề: bản mới trước. Bản nào im lặng thì bản sau chạy song song nên không mất công chờ. */
export const DRAFT_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3-flash-preview'];
/** Thẩm định đề: ưu tiên mô hình suy luận mạnh; tài khoản không dùng được thì lùi dần. */
export const REVIEW_MODELS = ['gemini-3.1-pro-preview', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3-flash-preview'];

/**
 * Checks localStorage for deprecated models and overrides them with the new default.
 * This prevents the app from reloading old, broken model configurations.
 */
export function initializeAndClearModelCache(): void {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      
      const stored = localStorage.getItem(key);
      if (stored && (
        stored.includes('gemini-2.5-flash') || 
        stored.includes('gemini-1.5-flash') || 
        stored.includes('gemini-2.0-flash')
      )) {
        console.warn(`[AI System] Detected deprecated model reference in localStorage key "${key}". Overriding with "${DEFAULT_MODEL}".`);
        
        try {
          const parsed = JSON.parse(stored);
          if (parsed && typeof parsed === 'object') {
            let changed = false;
            const deepReplace = (obj: any) => {
              for (const k in obj) {
                if (typeof obj[k] === 'string' && (obj[k].includes('gemini-2.5-flash') || obj[k].includes('gemini-1.5-flash') || obj[k].includes('gemini-2.0-flash'))) {
                  obj[k] = DEFAULT_MODEL;
                  changed = true;
                } else if (typeof obj[k] === 'object' && obj[k] !== null) {
                  deepReplace(obj[k]);
                }
              }
            };
            deepReplace(parsed);
            if (changed) localStorage.setItem(key, JSON.stringify(parsed));
          } else {
            localStorage.setItem(key, DEFAULT_MODEL);
          }
        } catch {
          localStorage.setItem(key, DEFAULT_MODEL);
        }
      }
    }
  } catch (err) {
    console.error('Error clearing model cache:', err);
  }
}

export interface SkippedModel { model: string; why: string }
/** Mô hình tài khoản này không dùng được (chưa mở quyền, hết lượt trong ngày): nhớ lại để lượt sau khỏi thử lại. */
const unusable = new Map<string, string>();
/** Mô hình vừa im lặng quá lâu và lúc xảy ra: trong 10 phút sau để xuống cuối, rồi lại cho thử vì máy chủ Google lúc nghẽn lúc không. */
const slow = new Map<string, number>();
const sluggish = (model: string) => Date.now() - (slow.get(model) ?? -Infinity) < 600_000;
/** Mô hình đang gặp trở ngại và lý do gần nhất; dùng lại được thì xoá. Để báo cho giáo viên vì sao app phải dùng mô hình khác. */
const trouble = new Map<string, string>();
export const modelTrouble = (): SkippedModel[] => [...trouble].map(([model, why]) => ({ model, why }));
export const resetModelMemory = () => { unusable.clear(); slow.clear(); trouble.clear(); };
const HEDGE = 45_000;          // im lặng quá mức này thì cho mô hình kế tiếp chạy song song
const FIRST_SIGN = 210_000;    // chờ tối đa tới khi mô hình có chữ đầu tiên
const SILENCE = 100_000;       // đang trả lời mà ngưng quá lâu
const WHOLE = 480_000;         // thời gian tối đa của cả một lượt
const GRACE = 20_000;          // mô hình sau đã xong: đợi thêm mô hình tốt hơn còn im lặng
const GRACE_ALIVE = 120_000;   // ... hoặc đang trả lời dở

/** Đọc câu trả lời về từng đoạn (SSE), gộp lại thành một. Máy chủ trả nguyên khối JSON thì đọc như thường. */
export async function readStream(response: Response, onSign: () => void): Promise<any> {
  if (!response.body || !/event-stream/.test(response.headers?.get('content-type') ?? '')) return response.json();
  const reader = response.body.getReader(), decoder = new TextDecoder();
  const parts: any[] = [];
  let rest = '', last: any;
  const take = (line: string) => {
    const json = /^data:\s*(.+)$/.exec(line.trim())?.[1];
    if (!json || json === '[DONE]') return;
    const chunk = JSON.parse(json);
    if (chunk.error) throw new Error(chunk.error.message || 'Máy chủ Google báo lỗi giữa chừng');
    last = chunk;
    parts.push(...(chunk.candidates?.[0]?.content?.parts ?? []));
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    onSign();
    rest += decoder.decode(value, { stream: true });
    const lines = rest.split(/\r?\n/);
    rest = lines.pop()!;
    lines.forEach(take);
  }
  take(rest + decoder.decode());
  // Gộp các mẩu chữ liền nhau, để riêng phần suy nghĩ
  const said = parts.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('');
  if (!said.trim()) throw new Error('Mô hình trả lời rỗng');
  return { ...last, candidates: [{ ...last?.candidates?.[0], content: { role: 'model', parts: [{ text: said }] } }] };
}

interface Refusal { why: string; lasting?: boolean; wait?: number }
function refusal(status: number, body: string): Refusal {
  const t = body.toLowerCase();
  if (status === 404 || t.includes('not found') || t.includes('not_found') || t.includes('no longer available')) return { why: 'không có hoặc đã ngừng', lasting: true };
  if (status === 429) {
    if (/limit:\s*0(?!\d)/.test(t)) return { why: 'tài khoản miễn phí không dùng được', lasting: true };
    if (/per_?day/.test(t)) {
      const most = /"quotavalue"\s*:\s*"(\d+)"/.exec(t)?.[1];
      return { why: `đã hết ${most ? `${most} ` : ''}lượt trong ngày`, lasting: true };
    }
    const seconds = Number(/"retrydelay"\s*:\s*"([\d.]+)s"/.exec(t)?.[1] ?? 20);
    return { why: 'quá nhiều lượt trong một phút', wait: Math.min(seconds, 45) * 1000 };
  }
  if (status === 403) return { why: 'tài khoản không có quyền' };
  if (status >= 500) return { why: 'máy chủ Google đang bận', wait: 3000 };
  return { why: `lỗi HTTP ${status}` };
}

/** Gọi Gemini, lần lượt qua các mô hình. Chỉ lùi về mô hình nhẹ sau khi đã đợi và thử lại các mô hình mạnh đang bận. */
export async function fetchGeminiWithFallback(
  requestBody: any,
  apiKey: string,
  options?: {
    temperature?: number;
    responseMimeType?: string;
    maxOutputTokens?: number;
    onModelTry?: (modelName: string) => void;
    models?: string[];        // mô hình muốn thử trước
    thinking?: 'low' | 'medium' | 'high';   // mức suy nghĩ: thấp thì nhanh, cao thì chậm mà kĩ
    timeoutMs?: number;       // chờ tối đa khi mô hình im lặng (mặc định theo FIRST_SIGN, SILENCE)
    hedgeMs?: number;         // im lặng bao lâu thì cho mô hình kế tiếp chạy song song
    avoid?: string;           // mô hình chỉ dùng khi không còn cái nào khác (người kiểm nên khác người soạn)
  }
): Promise<{ data: any; usedModel: string; skipped: SkippedModel[] }> {
  let lastError = '';
  const skipped: SkippedModel[] = [];
  const busy: Array<{ model: string; wait: number }> = [];

  type Entry = { model: string; at: number; end: number; alive: boolean; done: boolean; dropped?: boolean; data?: any; error?: unknown; stop: AbortController; over: Promise<void> };
  const attempt = async (entry: Entry, plain = false): Promise<any> => {
    const modelName = entry.model, stop = entry.stop;
    const level = !plain && /^gemini-[3-9]/.test(modelName) ? options?.thinking : undefined;
    options?.onModelTry?.(modelName);
    let timer: ReturnType<typeof setTimeout> | undefined, limit = 0;
    const wait = (ms: number) => { clearTimeout(timer); limit = ms; timer = setTimeout(() => stop.abort(), ms); };
    const cap = setTimeout(() => stop.abort(), WHOLE);
    wait(options?.timeoutMs ?? FIRST_SIGN);
    const skip = (why: string) => { trouble.set(modelName, why); if (!skipped.some((s) => s.model === modelName)) skipped.push({ model: modelName, why }); };
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:streamGenerateContent?alt=sse&key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: stop.signal,
        body: JSON.stringify({
          ...requestBody,
          generationConfig: {
            // Google khuyên giữ nhiệt độ mặc định cho dòng Gemini 3 trở lên; ép thấp làm suy luận kém đi
            ...(/^gemini-[3-9]/.test(modelName) ? {} : { temperature: options?.temperature ?? 0.7 }),
            responseMimeType: options?.responseMimeType ?? 'application/json',
            maxOutputTokens: options?.maxOutputTokens ?? 8192,
            // Nhận cả phần tóm tắt suy nghĩ: có chữ về là biết mô hình đang làm, không phải treo
            ...(level ? { thinkingConfig: { thinkingLevel: level, includeThoughts: true } } : {}),
          },
        }),
      });
      if (!response.ok) {
        const body = await response.text();
        if (level && response.status === 400 && /thinking/i.test(body)) { clearTimeout(timer); clearTimeout(cap); return await attempt(entry, true); }
        if (/api[ _]key[ _](?:not[ _]valid|invalid)/i.test(body)) throw new Error('API key not valid');      // mã sai thì đổi mô hình cũng vô ích
        const no = refusal(response.status, body);
        lastError = `[${modelName}] HTTP ${response.status}: ${body}`;
        if (no.lasting) unusable.set(`${apiKey}|${modelName}`, no.why);
        if (no.wait) busy.push({ model: modelName, wait: no.wait });
        skip(no.why);
        console.warn(`[AI] ${modelName}: ${no.why}`);
        return undefined;
      }
      const data = await readStream(response, () => { entry.alive = true; wait(options?.timeoutMs ?? SILENCE); });
      localStorage.setItem('exam_ai_gemini_model', modelName);
      trouble.delete(modelName);
      slow.delete(modelName);
      return data;
    } catch (err: any) {
      if (err?.message === 'API key not valid') throw err;
      if (entry.dropped) return undefined;
      console.error(`[AI] ${modelName}:`, err);
      if (stop.signal.aborted) {
        slow.set(modelName, Date.now());
        lastError = `[${modelName}] không trả lời sau ${Math.round(limit / 1000)} giây`;
        skip('không trả lời, chờ quá lâu');
      } else {
        lastError = err?.message || String(err);
        skip('lỗi kết nối');
      }
      return undefined;
    } finally { clearTimeout(timer); clearTimeout(cap); }
  };
  /**
   * Thử theo thứ tự ưu tiên nhưng không ngồi chờ suông: mô hình đứng trước im lặng quá HEDGE thì cho mô hình sau chạy song song.
   * Mô hình sau xong trước mà mô hình tốt hơn đang trả lời dở thì đợi thêm một lát để lấy bài tốt hơn.
   */
  const run = async (names: string[]) => {
    const queue = names.filter((name) => {
      const known = unusable.get(`${apiKey}|${name}`);
      if (known) { lastError ||= `[${name}] 429 ${known}`; skipped.push({ model: name, why: known }); }
      return !known;
    });
    const live: Entry[] = [], hedge = Math.min(options?.hedgeMs ?? HEDGE, options?.timeoutMs ?? HEDGE);
    const start = () => {
      const entry: Entry = { model: queue.shift()!, at: Date.now(), end: 0, alive: false, done: false, stop: new AbortController(), over: Promise.resolve() };
      entry.over = attempt(entry).then((data) => { entry.data = data; }, (error) => { entry.error = error; }).then(() => { entry.done = true; entry.end = Date.now(); });
      live.push(entry);
    };
    const pause = (ms: number) => { let t: ReturnType<typeof setTimeout>; return { over: new Promise<void>((done) => { t = setTimeout(done, ms); }), clear: () => clearTimeout(t) }; };
    try {
      while (queue.length || live.some((e) => !e.done || e.data)) {
        const failed = live.find((e) => e.error);
        if (failed) throw failed.error;
        const won = live.findIndex((e) => e.data), pending = live.filter((e) => !e.done);
        const better = won < 0 ? [] : pending.filter((e) => live.indexOf(e) < won);
        let ms = Infinity;
        if (won >= 0) {
          ms = Math.max(0, ...better.map((e) => (e.alive ? GRACE_ALIVE : GRACE) - (Date.now() - live[won].end)));
          if (!better.length || ms <= 0) {
            better.filter((e) => !e.alive).forEach((e) => { slow.set(e.model, Date.now()); trouble.set(e.model, 'trả lời quá chậm'); if (!skipped.some((s) => s.model === e.model)) skipped.push({ model: e.model, why: 'trả lời quá chậm' }); });
            return { data: live[won].data, usedModel: live[won].model, skipped: skipped.filter((s) => s.model !== live[won].model) };
          }
        } else if (!pending.length) { if (!queue.length) return undefined; start(); continue; }
        else if (queue.length && !pending.some((e) => e.alive)) {
          ms = hedge - (Date.now() - live[live.length - 1].at);
          if (ms <= 0) { start(); continue; }
        }
        const nap = Number.isFinite(ms) ? pause(ms) : undefined;
        await Promise.race([...(won >= 0 ? better : pending).map((e) => e.over), ...(nap ? [nap.over] : [])]);
        nap?.clear();
      }
      return undefined;
    } finally { live.filter((e) => !e.done).forEach((e) => { e.dropped = true; e.stop.abort(); }); }
  };

  const strong = [...new Set([...(options?.models ?? []), DEFAULT_MODEL, ...FALLBACK_MODELS])];
  const preferred = strong.filter((m) => m !== options?.avoid).concat(options?.avoid ? [options.avoid] : []);
  const ordered = [...preferred.filter((m) => !sluggish(m)), ...preferred.filter(sluggish)];
  const first = await run(ordered);
  if (first) return first;
  if (busy.length) {
    const waiting = [...busy].sort((a, b) => a.wait - b.wait);
    await new Promise((done) => setTimeout(done, waiting[0].wait));
    const second = await run(ordered.filter((m) => waiting.some((w) => w.model === m)));
    if (second) return second;
  }
  const last = await run(LIGHT_MODELS);
  if (last) return last;
  throw new Error(`Tất cả mô hình AI đều không khả dụng. Lỗi cuối cùng: ${lastError}`);
}

/**
 * Utility to extract text candidates from Gemini response
 */
export function extractTextFromGeminiResponse(data: any): string {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const nonThoughtParts = parts.filter(
    (p: { text?: string; thought?: boolean }) => typeof p.text === 'string' && !p.thought
  );
  
  return nonThoughtParts.length > 0
    ? nonThoughtParts.map((p: { text: string }) => p.text).join('\n')
    : parts.map((p: { text?: string }) => p.text || '').join('\n');
}

/**
 * Safe JSON Parser with automatic cleaning, auto-closure, and error recovery.
 * Guaranteed to not crash the application.
 */
export function safeJsonParse(rawText: string): any {
  if (!rawText || typeof rawText !== 'string') return null;

  try {
    let cleaned = rawText.trim();

    // 1. Remove Markdown code blocks
    const codeBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (codeBlockMatch && codeBlockMatch[1]) {
      cleaned = codeBlockMatch[1].trim();
    } else {
      cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    }

    // Direct JSON parse attempt
    try {
      return JSON.parse(cleaned);
    } catch { /* proceed */ }

    // Strip JS-style comments
    cleaned = cleaned.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');

    // Extract JSON object or array bounds
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    const firstBracket = cleaned.indexOf('[');
    const lastBracket = cleaned.lastIndexOf(']');

    if (firstBrace !== -1 && lastBrace > firstBrace && (firstBracket === -1 || firstBrace < firstBracket)) {
      const candidate = cleaned.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(candidate);
      } catch { /* proceed */ }
    } else if (firstBracket !== -1 && lastBracket > firstBracket) {
      const candidate = cleaned.slice(firstBracket, lastBracket + 1);
      try {
        return JSON.parse(candidate);
      } catch { /* proceed */ }
    }

    // Sanitized string parse attempt
    try {
      const sanitized = sanitizeJsonStringLiterals(cleaned)
        .replace(/,\s*([\]\}])/g, '$1')
        .replace(/:\s*,/g, ': null,');
      return JSON.parse(sanitized);
    } catch { /* proceed */ }

    // Auto-closed parse attempt
    try {
      const closed = autoCloseJson(cleaned);
      const sanitized = sanitizeJsonStringLiterals(closed)
        .replace(/,\s*([\]\}])/g, '$1')
        .replace(/:\s*,/g, ': null,');
      return JSON.parse(sanitized);
    } catch { /* proceed */ }

    // Salvage balanced objects
    const salvaged = salvageBalancedObjects(cleaned);
    if (salvaged && salvaged.length > 0) {
      if (salvaged.length === 1) return salvaged[0];
      const bestObj = salvaged.find((o) => o && typeof o === 'object' && (o.chuDe || o.cap || o.mon));
      if (bestObj) return bestObj;
      return salvaged;
    }

    return null;
  } catch (err) {
    console.warn('[AI System] safeJsonParse caught exception:', err);
    return null;
  }
}

/** Legacy alias for compatibility */
export const tryRepairJson = safeJsonParse;

function autoCloseJson(str: string): string {
  if (!str) return str;
  let inString = false;
  let escaped = false;
  const stack: string[] = [];

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}') {
      if (stack[stack.length - 1] === '{') stack.pop();
    } else if (ch === ']') {
      if (stack[stack.length - 1] === '[' ) stack.pop();
    }
  }

  let result = str;
  if (inString) {
    result += '"';
  }

  result = result.replace(/,\s*$/g, '');

  while (stack.length > 0) {
    const open = stack.pop();
    if (open === '{') result += '}';
    else if (open === '[') result += ']';
  }

  return result;
}

function sanitizeJsonStringLiterals(str: string): string {
  let result = '';
  let inString = false;
  let i = 0;

  while (i < str.length) {
    const char = str[i];
    if (!inString) {
      if (char === '"') inString = true;
      result += char;
      i++;
      continue;
    }
    if (char === '"') {
      inString = false;
      result += char;
      i++;
      continue;
    }
    if (char === '\n') {
      result += '\\n';
      i++;
      continue;
    }
    if (char === '\\') {
      const nextChar = str[i + 1] || '';
      if (['"', '\\', '/', 'b', 'f', 'n', 'r', 't'].includes(nextChar)) {
        result += char + nextChar;
        i += 2;
        continue;
      }
      result += '\\\\';
      i++;
      continue;
    }
    result += char;
    i++;
  }
  return result;
}

function salvageBalancedObjects(str: string): any[] {
  const results: any[] = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let objStart = -1;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && objStart !== -1) {
          const rawObj = str.slice(objStart, i + 1);
          try {
            results.push(JSON.parse(rawObj));
          } catch {
            try {
              results.push(JSON.parse(sanitizeJsonStringLiterals(rawObj).replace(/,\s*([\]\}])/g, '$1')));
            } catch { /* ignore broken snippet */ }
          }
          objStart = -1;
        }
      }
    }
  }
  return results;
}
