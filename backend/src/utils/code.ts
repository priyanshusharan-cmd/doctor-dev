/** True when the text before a match on its line leaves no string literal or `//` comment open. */
export function isCodeAt(before: string): boolean {
  let quote: string | null = null;
  for (let i = 0; i < before.length; i++) {
    const ch = before[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
    } else if (ch === '/' && before[i + 1] === '/') {
      return false;
    }
  }
  return quote === null;
}

/** Text from the start of the line up to `index`. */
export function lineBefore(text: string, index: number): string {
  return text.slice(text.lastIndexOf('\n', index - 1) + 1, index);
}

/** 1-based line number of `index` in `text`. */
export function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/** Split the arguments of a call whose `(` is at `open`, ignoring commas inside strings and brackets. */
export function splitCallArgs(text: string, open: number, maxLength = 4_000): { args: string[]; end: number } | null {
  const args: string[] = [];
  const limit = Math.min(text.length, open + maxLength);
  let depth = 0;
  let start = open + 1;
  for (let i = open; i < limit; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      i++;
      while (i < limit && text[i] !== ch) i += text[i] === '\\' ? 2 : 1;
    } else if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) {
        const last = text.slice(start, i).trim();
        if (last) args.push(last);
        return { args, end: i };
      }
    } else if (ch === ',' && depth === 1) {
      args.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  return null;
}

/** Characters one file may cost in total: a file that opens calls it never closes must not take minutes. */
const CALL_BUDGET = 4_000_000;

/** `splitCallArgs` for the many calls of one file, with a limit on the work a hostile file can cause. */
export function callReader(text: string, maxLength = 4_000): (open: number) => { args: string[]; end: number } | null {
  let budget = CALL_BUDGET;
  return (open) => {
    if (budget <= 0) return null;
    const call = splitCallArgs(text, open, maxLength);
    budget -= call ? call.end - open + 1 : maxLength;
    return call;
  };
}

/** The value of a plain string literal, or null for anything else. */
export function stringLiteral(source: string): string | null {
  const m = source.trim().match(/^[fr]?(['"`])((?:(?!\1).)*)\1$/);
  return m && !m[2].includes('${') ? m[2] : null;
}
