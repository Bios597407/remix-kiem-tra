/**
 * Chuyển công thức LaTeX sang chữ Unicode đọc được trong Word/HTML (không dùng cho KaTeX trên màn hình).
 * Đọc theo lệnh nguyên vẹn (\leq không bị \le ăn mất), xử lý ngoặc nhọn lồng nhau.
 */

const SYMBOLS: Record<string, string> = {
  // quan hệ, phép toán
  le: '≤', leq: '≤', leqslant: '≤', ge: '≥', geq: '≥', geqslant: '≥', ne: '≠', neq: '≠',
  approx: '≈', sim: '~', simeq: '≃', cong: '≅', equiv: '≡', propto: '∝',
  times: '×', div: '÷', pm: '±', mp: '∓', cdot: '·', cdots: '⋯', ldots: '…', dots: '…', vdots: '⋮', ddots: '⋱',
  ast: '*', star: '⋆', circ: '°', degree: '°', bullet: '•', prime: '′',
  in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇',
  cup: '∪', cap: '∩', setminus: '\\', emptyset: '∅', varnothing: '∅', forall: '∀', exists: '∃',
  infty: '∞', partial: '∂', nabla: '∇', int: '∫', iint: '∬', oint: '∮', sum: '∑', prod: '∏',
  to: '→', rightarrow: '→', longrightarrow: '⟶', rightleftharpoons: '⇌', leftrightharpoons: '⇋', leftarrow: '←', gets: '←', leftrightarrow: '↔',
  Rightarrow: '⇒', Longrightarrow: '⟹', implies: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', iff: '⇔',
  mapsto: '↦', uparrow: '↑', downarrow: '↓', angle: '∠', widehat: '', perp: '⊥', parallel: '∥',
  triangle: '△', square: '□', therefore: '∴', because: '∵', neg: '¬', land: '∧', lor: '∨', wedge: '∧', vee: '∨',
  langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', vert: '|', mid: '|', lvert: '|', rvert: '|',
  Vert: '‖', backslash: '\\', percent: '%',
  // chữ Hy Lạp
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο',
  pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ',
  phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ',
  Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  // tên hàm giữ nguyên chữ
  lim: 'lim', log: 'log', ln: 'ln', lg: 'lg', exp: 'exp', sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot',
  tg: 'tan', cotg: 'cot', sec: 'sec', csc: 'csc', arcsin: 'arcsin', arccos: 'arccos', arctan: 'arctan',
  sinh: 'sinh', cosh: 'cosh', tanh: 'tanh', max: 'max', min: 'min', sup: 'sup', inf: 'inf',
  det: 'det', gcd: 'gcd', deg: 'deg', dim: 'dim', ker: 'ker', arg: 'arg', mod: 'mod', bmod: 'mod',
  // khoảng trắng
  quad: ' ', qquad: '  ', space: ' ', enspace: ' ', thinspace: ' ', medspace: ' ',
};

/** Lệnh chỉ định dạng, bỏ đi (ký hiệu đi kèm như "(" sau \left vẫn giữ). */
const DROPPED = new Set([
  'left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr',
  'displaystyle', 'textstyle', 'scriptstyle', 'limits', 'nolimits', 'middle', 'nonumber', 'notag',
]);

/** Lệnh lấy nguyên nội dung đối số. */
const TEXT_COMMANDS = new Set([
  'text', 'textrm', 'textbf', 'textit', 'textsf', 'texttt', 'textup', 'textnormal', 'mbox', 'hbox',
  'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathtt', 'mathcal', 'mathscr', 'mathfrak', 'boldsymbol',
  'bm', 'operatorname', 'emph', 'underline', 'boxed', 'displaystyle',
]);

const BLACKBOARD: Record<string, string> = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ', H: 'ℍ' };

const SUPERSCRIPT: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', '°': '°', '′': '′', '*': '*',
  a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ',
  n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
};

const SUBSCRIPT: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎',
  a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ',
  r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ',
};

const ROOT_SIGN: Record<string, string> = { '2': '√', '3': '∛', '4': '∜' };

function mapScript(text: string, table: Record<string, string>): string | undefined {
  let out = '';
  for (const ch of text) {
    if (ch === ' ') continue;
    const mapped = table[ch];
    if (mapped === undefined) return undefined;
    out += mapped;
  }
  return out;
}

/**
 * Bọc ngoặc tử/mẫu khi cần: "2" → 2, "x" → x, "12,5" → 12,5, "(x+1)" giữ nguyên, √(x) giữ nguyên;
 * mọi thứ dài hơn một ký hiệu (2x, a+1, x²...) → (2x), (a+1), (x²).
 */
function wrap(text: string): string {
  const t = text.trim();
  if (!t) return t;
  if ([...t].length === 1) return t;
  if (/^\d+(?:[.,]\d+)?$/.test(t)) return t;
  if (/^\(.*\)$/.test(t) && balancedInside(t)) return t;
  if (/^[√∛∜]\(.*\)$/.test(t) && balancedInside(t.slice(1))) return t;
  return `(${t})`;
}

function balancedInside(t: string): boolean {
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '(') depth++;
    else if (t[i] === ')') depth--;
    if (depth === 0 && i < t.length - 1) return false;
  }
  return depth === 0;
}

class LatexReader {
  private i = 0;
  constructor(private readonly src: string, private readonly mathMode: boolean) {}

  readAll(): string {
    let out = '';
    while (this.i < this.src.length) out += this.readToken(out);
    return out;
  }

  /** Đối số: {nhóm} hoặc một token đơn. */
  private readArg(): string {
    while (this.src[this.i] === ' ') this.i++;
    if (this.src[this.i] === '{') return this.readGroup();
    if (this.i >= this.src.length) return '';
    return this.readToken('');
  }

  private readRawGroup(): string {
    while (this.src[this.i] === ' ') this.i++;
    if (this.src[this.i] !== '{') {
      const ch = this.src[this.i] ?? '';
      this.i++;
      return ch;
    }
    let depth = 0;
    const start = this.i + 1;
    for (; this.i < this.src.length; this.i++) {
      if (this.src[this.i] === '\\') { this.i++; continue; }
      if (this.src[this.i] === '{') depth++;
      else if (this.src[this.i] === '}' && --depth === 0) break;
    }
    const raw = this.src.slice(start, this.i);
    this.i++;
    return raw;
  }

  private readGroup(): string {
    return new LatexReader(this.readRawGroup(), this.mathMode).readAll();
  }

  private readOptional(): string | undefined {
    while (this.src[this.i] === ' ') this.i++;
    if (this.src[this.i] !== '[') return undefined;
    let depth = 0;
    const start = this.i + 1;
    for (; this.i < this.src.length; this.i++) {
      if (this.src[this.i] === '[') depth++;
      else if (this.src[this.i] === ']' && --depth === 0) break;
    }
    const raw = this.src.slice(start, this.i);
    this.i++;
    return new LatexReader(raw, this.mathMode).readAll();
  }

  private readToken(before: string): string {
    const ch = this.src[this.i];
    if (ch === '\\') return this.readCommand(before);
    if (this.mathMode && (ch === '^' || ch === '_')) {
      this.i++;
      const arg = this.readArg();
      if (ch === '_' && /lim\s*$/.test(before)) return `(${arg.trim()}) `;
      const mapped = mapScript(arg, ch === '^' ? SUPERSCRIPT : SUBSCRIPT);
      if (mapped !== undefined && arg.trim()) return mapped;
      return [...arg.trim()].length <= 1 ? `${ch}${arg.trim()}` : `${ch}(${arg.trim()})`;
    }
    if (this.mathMode && ch === '{') return this.readGroup();
    if (this.mathMode && ch === '}') { this.i++; return ''; }
    if (this.mathMode && ch === '~') { this.i++; return ' '; }
    if (this.mathMode && ch === '&') { this.i++; return ' '; }
    this.i++;
    return ch;
  }

  private readCommand(before: string): string {
    const rest = this.src.slice(this.i + 1);
    const name = /^[A-Za-z]+/.exec(rest)?.[0];
    if (!this.mathMode && !(name && isKnownCommand(name))) {
      // Ngoài công thức: lệnh không chắc là LaTeX ("\Users", "\section", "\ ") → giữ nguyên văn
      this.i += 1 + (name?.length ?? 0);
      return `\\${name ?? ''}`;
    }
    if (!name) {
      // \{ \} \% \, \; \! \\ ...
      const sym = rest[0] ?? '';
      this.i += 2;
      if (sym === '\\') return this.mathMode ? '; ' : '\n';
      if (sym === ',' || sym === ';' || sym === ':' || sym === ' ') return ' ';
      if (sym === '!') return '';
      if (sym === '(' || sym === ')' || sym === '[' || sym === ']') return '';
      return sym; // { } % $ # & _ |
    }
    this.i += 1 + name.length;

    if (DROPPED.has(name)) {
      if ((name === 'left' || name === 'right') && this.src[this.i] === '.') this.i++;
      return '';
    }
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac' || name === 'cfrac') {
      const num = this.readArg();
      const den = this.readArg();
      return `${wrap(num)}/${wrap(den)}`;
    }
    if (name === 'binom' || name === 'dbinom' || name === 'tbinom') {
      const n = this.readArg();
      const k = this.readArg();
      return `C(${n.trim()}, ${k.trim()})`;
    }
    if (name === 'sqrt') {
      const index = this.readOptional()?.trim();
      const body = this.readArg().trim();
      const sign = index ? ROOT_SIGN[index] ?? `${mapScript(index, SUPERSCRIPT) ?? `(${index})`}√` : '√';
      return `${sign}(${body})`;
    }
    if (name === 'mathbb') {
      const arg = this.readArg();
      return [...arg].map((c) => BLACKBOARD[c] ?? c).join('');
    }
    if (name === 'vec' || name === 'overrightarrow') {
      const arg = this.readArg().trim();
      return [...arg].length === 1 ? `${arg}\u20D7` : `→${arg}`;
    }
    if (name === 'overline' || name === 'bar') {
      const arg = this.readArg().trim();
      return [...arg].map((c) => `${c}\u0305`).join('');
    }
    if (name === 'hat' || name === 'widehat') {
      const arg = this.readArg().trim();
      return [...arg].length === 1 ? `${arg}\u0302` : `∠${arg}`;
    }
    if (name === 'xrightarrow' || name === 'xleftarrow' || name === 'xleftrightarrow') {
      // \xrightarrow[dưới]{trên} → "→(trên, dưới)"
      const below = this.readOptional()?.trim();
      const above = this.src[this.i] === '{' ? this.readGroup().trim() : '';
      const arrow = name === 'xrightarrow' ? '→' : name === 'xleftarrow' ? '←' : '↔';
      const label = [above, below].filter(Boolean).join(', ');
      return label ? `${arrow}(${label})` : arrow;
    }
    if (name === 'overset' || name === 'underset' || name === 'stackrel') {
      // \overset{t°}{→} → "→(t°)"
      const note = this.readArg().trim();
      const base = this.readArg().trim();
      return note ? `${base}(${note})` : base;
    }
    if (name === 'tilde' || name === 'widetilde') return `${this.readArg().trim()}\u0303`;
    if (name === 'dot') return `${this.readArg().trim()}\u0307`;
    if (TEXT_COMMANDS.has(name)) return this.readArg();
    if (name === 'begin' || name === 'end') {
      this.readRawGroup();
      if (name === 'begin' && this.src[this.i] === '{') this.readRawGroup(); // \begin{array}{cc}
      return name === 'end' ? ' ' : '';
    }
    if (name === 'color' || name === 'textcolor') {
      this.readRawGroup();
      return name === 'textcolor' ? this.readArg() : '';
    }
    if (name === 'not') {
      const next = this.readArg();
      if (next === '=') return '≠';
      if (next === '∈') return '∉';
      return `¬${next}`;
    }
    if (Object.hasOwn(SYMBOLS, name)) {
      const symbol = SYMBOLS[name];
      // tên hàm (sin, log...) cần cách chữ đứng sau: \sin x, \log_2 8
      return /^[a-z]+$/.test(symbol) && /^[A-Za-z0-9]/.test(this.src[this.i] ?? '') ? `${symbol} ` : symbol;
    }
    // Lệnh lạ: bỏ tên lệnh (không để chữ dính vào văn bản) nhưng giữ nội dung các đối số {..}
    let args = '';
    while (this.src[this.i] === '{') args += this.readGroup();
    return args;
  }
}

const STRUCTURAL = new Set([
  'frac', 'dfrac', 'tfrac', 'cfrac', 'binom', 'dbinom', 'tbinom', 'sqrt', 'mathbb', 'vec', 'overrightarrow',
  'overline', 'bar', 'hat', 'widehat', 'tilde', 'widetilde', 'dot', 'xrightarrow', 'xleftarrow',
  'xleftrightarrow', 'overset', 'underset', 'stackrel', 'begin', 'end', 'color', 'textcolor', 'not',
]);

function isKnownCommand(name: string): boolean {
  return Object.hasOwn(SYMBOLS, name) || DROPPED.has(name) || TEXT_COMMANDS.has(name) || STRUCTURAL.has(name);
}

/** Từ có dạng đường dẫn: "C:\...", hoặc "\" đứng sát sau chữ/số ("Files\Word", "HocTap\bai1.docx"). */
const PATH_LIKE = /^[A-Za-z]:\\|[\p{L}\p{N}_.\-]\\/u;

/** Văn bản ngoài công thức: chỉ đổi lệnh LaTeX đã biết, giữ nguyên đường dẫn và lệnh lạ. */
function plainTextToUnicode(text: string): string {
  if (!text.includes('\\')) return text;
  return text.split(/(\s+)/).map((token) =>
    !token.includes('\\') || PATH_LIKE.test(token) ? token : new LatexReader(token, false).readAll()).join('');
}

/** Chuyển nội dung một công thức (không có dấu $). */
export function latexMathToUnicode(math: string): string {
  return new LatexReader(math, true).readAll().replace(/[ \t]{2,}/g, ' ').trim();
}

/** Chuyển cả đoạn văn có $...$, $$...$$, \(...\), \[...\]; ngoài công thức chỉ đổi lệnh LaTeX đã biết. */
export function latexTextToUnicode(text: string): string {
  if (!text) return '';
  const math = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$]+?)\$/g;
  let out = '';
  let last = 0;
  for (const match of text.matchAll(math)) {
    out += plainTextToUnicode(text.slice(last, match.index));
    out += latexMathToUnicode(match[1] ?? match[2] ?? match[3] ?? match[4] ?? '');
    last = match.index! + match[0].length;
  }
  return out + plainTextToUnicode(text.slice(last));
}
