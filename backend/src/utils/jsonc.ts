import { parseJsonSafe } from './security';

/**
 * Parse JSON with comments and trailing commas, the format of tsconfig.json. Comment
 * markers inside strings (`"@/*"`, `"https://…"`) are left alone. Null when invalid.
 */
export function parseJsonc<T = unknown>(text: string): T | null {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      const start = i++;
      while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
      out += text.slice(start, ++i);
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else if (ch === ',' && /^\s*(?:(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*[}\]]/.test(text.slice(i + 1, i + 400))) {
      i++;
    } else {
      out += ch;
      i++;
    }
  }
  return parseJsonSafe<T>(out);
}
