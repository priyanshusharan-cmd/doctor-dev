import { callReader } from '../utils/code';

// Finds where code reads environment variables, and whether it copes when one is missing.
// `os.environ["KEY"]` stops the program; `os.environ.get("KEY", "x")` never notices.

/** required: missing breaks something. optional: the code allows for absence. default: a fallback is written down. */
export type EnvNeed = 'required' | 'optional' | 'default';
export interface EnvRead { name: string; need: EnvNeed }

const NAME = '([A-Z_][A-Z0-9_]*)';
const JS_READ_RE = new RegExp(`(?:process\\.env|import\\.meta\\.env)(?:\\.${NAME}\\b|\\[\\s*['"\`]${NAME}['"\`]\\s*\\])`, 'g');
/** Variables Vite always defines on import.meta.env. */
const VITE_BUILTIN_ENV = new Set(['MODE', 'DEV', 'PROD', 'SSR', 'BASE_URL']);

function jsReads(text: string): EnvRead[] {
  const reads: EnvRead[] = [];
  for (const m of text.matchAll(JS_READ_RE)) {
    const name = m[1] ?? m[2];
    if (m[0].startsWith('import') && VITE_BUILTIN_ENV.has(name)) continue;
    const at = m.index ?? 0;
    const after = text.slice(at + m[0].length, at + m[0].length + 60);
    const before = text.slice(Math.max(0, at - 30), at);
    if (/^\s*=(?!=)/.test(after)) continue; // a write, not a read
    // `parseInt(process.env.LIMIT, 10) || 200` has its fallback after the closing bracket
    if (/^\s*(?:,\s*\d+\s*)?\)*\s*(?:\?\?|\|\|)/.test(after)) reads.push({ name, need: 'default' });
    else if (/^\s*(?:\?(?!\.)|&&|[!=]==?)/.test(after) || (/\bif\s*\(\s*(?:!!)?$/.test(before) && /^\s*\)/.test(after)) || /!!\s*$/.test(before)) reads.push({ name, need: 'optional' });
    else reads.push({ name, need: 'required' });
  }
  return reads;
}

const PY_INDEX_RE = new RegExp(`\\benviron\\[\\s*['"]${NAME}['"]\\s*\\]`, 'g');
const PY_GET_RE = /\b(?:environ\.(?:get|setdefault)|getenv)\s*(?=\()/g;
const PY_GUARD_RE = new RegExp(`['"]${NAME}['"]\\s+(?:not\\s+)?in\\s+(?:os\\.)?environ\\b`, 'g');
/** django-environ and environs: `env("KEY")`, `env.bool("KEY", default=False)`; decouple: `config("KEY")`. */
const PY_HELPER_RE = /\b(?:env(?:\.\w+)?|config)\s*(?=\()/g;

/** Name in the first argument of a call, when it is a plain upper-case literal. */
function firstName(args: string[]): string | undefined {
  return args[0]?.match(new RegExp(`^['"]${NAME}['"]$`))?.[1];
}

function pythonReads(text: string): EnvRead[] {
  const reads: EnvRead[] = [];
  const guarded = new Set([...text.matchAll(PY_GUARD_RE)].map((m) => m[1]));
  for (const m of text.matchAll(PY_INDEX_RE)) {
    if (/^\s*=(?!=)/.test(text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 5))) continue;
    reads.push({ name: m[1], need: guarded.has(m[1]) ? 'optional' : 'required' });
  }
  const readCall = callReader(text);
  const calls = (re: RegExp, missing: EnvNeed): void => {
    for (const m of text.matchAll(re)) {
      const call = readCall((m.index ?? 0) + m[0].length);
      const name = call && firstName(call.args);
      if (!call || !name) continue;
      const fallback = call.args.slice(1).find((a) => /^default\s*=/.test(a) || !/^\w+\s*=/.test(a));
      const isDefault = fallback !== undefined && !/^(?:default\s*=\s*)?None$/.test(fallback);
      reads.push({ name, need: isDefault ? 'default' : fallback !== undefined || guarded.has(name) ? 'optional' : missing });
    }
  };
  calls(PY_GET_RE, 'optional');
  if (/\benviron\.Env\b|\bfrom\s+environs?\s+import|\bfrom\s+decouple\s+import/.test(text)) calls(PY_HELPER_RE, 'required');
  return reads;
}

function rubyReads(text: string): EnvRead[] {
  const reads: EnvRead[] = [];
  const guarded = new Set([...text.matchAll(new RegExp(`\\bENV\\.(?:key|has_key|include)\\?\\(?\\s*['"]${NAME}['"]`, 'g'))].map((m) => m[1]));
  for (const m of text.matchAll(new RegExp(`\\bENV\\[\\s*['"]${NAME}['"]\\s*\\]([^\\n]{0,12})`, 'g'))) {
    if (/^\s*=(?!=|~)/.test(m[2])) continue;
    reads.push({ name: m[1], need: /^\s*\|\|/.test(m[2]) ? 'default' : 'optional' });
  }
  // ENV.fetch raises KeyError unless it is given a second argument or a block
  for (const m of text.matchAll(new RegExp(`\\bENV\\.fetch\\(?\\s*['"]${NAME}['"]\\s*([^\\n]{0,40})`, 'g'))) {
    const hasDefault = /^,/.test(m[2]) || /^\)?\s*(?:\{|do\b)/.test(m[2]);
    reads.push({ name: m[1], need: !hasDefault ? (guarded.has(m[1]) ? 'optional' : 'required') : /^,\s*nil\b|\{\s*(?:nil\s*)?\}/.test(m[2]) ? 'optional' : 'default' });
  }
  return reads;
}

/** PHP's env() and getenv(), Go's os.Getenv, and Java's System.getenv return an empty value when it is missing. */
function lenientReads(text: string, call: string): EnvRead[] {
  return [...text.matchAll(new RegExp(`${call}\\(\\s*['"]${NAME}['"]\\s*(,\\s*(?!null\\b))?`, 'g'))]
    .map((m) => ({ name: m[1], need: m[2] ? 'default' : 'optional' }));
}

function rustReads(text: string): EnvRead[] {
  return [...text.matchAll(new RegExp(`\\benv::var(?:_os)?\\(\\s*"${NAME}"\\s*\\)([^;]{0,60})`, 'g'))].map((m) => ({
    name: m[1], need: /^\s*\.unwrap_or/.test(m[2]) ? 'default' : /^\s*(?:\?|\.(?:expect|unwrap)\()/.test(m[2]) ? 'required' : 'optional',
  }));
}

/** Environment variables a source file reads. Files of other types return nothing. */
export function envReads(filePath: string, text: string): EnvRead[] {
  if (/\.(?:[mc]?[jt]sx?|vue|svelte|astro)$/.test(filePath)) return jsReads(text);
  if (filePath.endsWith('.py')) return pythonReads(text);
  if (/\.(?:rb|rake|ru)$/.test(filePath)) return rubyReads(text);
  if (filePath.endsWith('.php')) return lenientReads(text, '(?<![\\w>$:])(?:env|getenv)');
  if (filePath.endsWith('.go')) return lenientReads(text, '\\bos\\.(?:Getenv|LookupEnv)');
  if (/\.(?:java|kt)$/.test(filePath)) return lenientReads(text, '\\bSystem\\.getenv');
  if (filePath.endsWith('.rs')) return rustReads(text);
  return [];
}
