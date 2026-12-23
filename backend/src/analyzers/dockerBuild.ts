import path from 'node:path';
import { parse } from 'yaml';
import { repoGlob } from '../utils/repoFiles';
import { fileExists, isSecretName, parseJsonSafe, readFileSafe } from '../utils/security';
import { issue } from './issue';
import type { ConfigIssue } from '../types';

// Docker problems that only show up when the Dockerfile is read next to package.json,
// .dockerignore, and the application's port.

const IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**', '**/vendor/**', '**/{fixtures,__fixtures__,examples,test,tests,__tests__}/**'];
/** Commands whose package has a different name. */
const BINARY_PACKAGE: Record<string, string> = { tsc: 'typescript', ng: '@angular/cli', nest: '@nestjs/cli', 'vue-tsc': 'vue-tsc', remix: '@remix-run/dev', prisma: 'prisma', 'react-scripts': 'react-scripts', swc: '@swc/cli', babel: '@babel/cli' };
const PRODUCTION_INSTALL_RE = /\b(?:npm\s+(?:ci|install|i)|yarn(?:\s+install)?|pnpm\s+(?:install|i))\b[^\n&|;]*(?:--omit[= ]dev|--only[= ]prod(?:uction)?|--production(?!=false)|--prod\b)/;
const FULL_INSTALL_RE = /\b(?:npm\s+(?:ci|install|i)|yarn(?:\s+install)?|pnpm\s+(?:install|i))\b(?![^\n&|;]*(?:--omit[= ]dev|--only[= ]prod|--production(?!=false)|--prod\b))/;

interface Instruction { keyword: string; text: string; line: number }
interface Manifest { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }

/** Dockerfile instructions with line continuations joined and comments removed. */
export function parseDockerfile(text: string): Instruction[] {
  const out: Instruction[] = [];
  let current: Instruction | null = null;
  text.split('\n').forEach((raw, i) => {
    if (/^\s*#/.test(raw) || (!raw.trim() && !current)) return;
    const continued = /\\\s*$/.test(raw);
    const body = raw.replace(/\\\s*$/, '').trim();
    if (current) current.text += ` ${body}`;
    else {
      const [keyword, ...rest] = body.split(/\s+/);
      current = { keyword: keyword.toUpperCase(), text: rest.join(' '), line: i + 1 };
    }
    if (!continued) { out.push(current); current = null; }
  });
  if (current) out.push(current);
  return out;
}

function auditDockerfile(repoPath: string, file: string): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const steps = parseDockerfile(readFileSafe(path.join(repoPath, file), 200_000) ?? '');
  const dir = path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file);
  const contexts = [...new Set([dir, ''])]; // the build context is usually the Dockerfile's folder or the root

  // ── COPY . without a .dockerignore ────────────────────────────────────────
  const copyAll = steps.find((s) => (s.keyword === 'COPY' || s.keyword === 'ADD') && !/--from=/.test(s.text) && /^(?:--\S+\s+)*\.\/?\s+\S+$/.test(s.text));
  if (copyAll && !contexts.some((c) => fileExists(path.join(repoPath, c, '.dockerignore'))) && !fileExists(path.join(repoPath, `${file}.dockerignore`))) {
    issues.push(issue(
      'medium', 0.85, 'docker',
      `${file} copies the whole folder, and there is no .dockerignore`,
      `\`${copyAll.keyword} ${copyAll.text}\` copies everything on disk into the image, including the \`.git\` history, local \`node_modules\`, and any \`.env\` file with real credentials. Anyone who can pull the image can read them.`,
      'Add a `.dockerignore` next to the build context.',
      { filePath: file, line: copyAll.line, evidence: [`${file}:${copyAll.line} ${copyAll.keyword} ${copyAll.text}`, 'No .dockerignore found'],
        fix: { label: 'Add this file', language: 'text', path: path.posix.join(dir, '.dockerignore'), content: '.git\nnode_modules\ndist\ncoverage\n.env\n.env.*\n!.env.example\n*.log' } },
    ));
  }

  // ── Production-only install followed by a build that needs devDependencies ─
  const manifest = contexts.map((c) => parseJsonSafe<Manifest>(readFileSafe(path.join(repoPath, c, 'package.json')) ?? '')).find(Boolean);
  let productionOnly: Instruction | null = null;
  for (const s of steps) {
    if (s.keyword === 'FROM') { productionOnly = null; continue; }
    if (s.keyword !== 'RUN') continue;
    if (PRODUCTION_INSTALL_RE.test(s.text)) productionOnly = s;
    else if (FULL_INSTALL_RE.test(s.text)) productionOnly = null;
    const script = s.text.match(/\b(?:npm|yarn|pnpm)\s+(?:run\s+)?(build[\w:-]*)/)?.[1];
    const command = script && manifest?.scripts?.[script];
    if (!productionOnly || !command) continue;
    const needed = command.split(/&&|\|\||;|\s+/).map((word) => BINARY_PACKAGE[word] ?? word)
      .find((name) => manifest?.devDependencies?.[name] && !manifest.dependencies?.[name]);
    if (!needed) continue;
    issues.push(issue(
      'high', 0.9, 'docker',
      `${file} builds with \`${needed}\` after skipping devDependencies`,
      `Line ${productionOnly.line} installs production dependencies only, then line ${s.line} runs \`npm run ${script}\` (\`${command}\`). \`${needed}\` is a devDependency, so it is not in the image and the build stops with "not found".`,
      'Install everything in a build stage, build there, and copy the output into a final stage with production dependencies.',
      { filePath: file, line: s.line, evidence: [`${file}:${productionOnly.line} RUN ${productionOnly.text}`, `${file}:${s.line} RUN ${s.text}`, `package.json devDependencies: ${needed}`],
        fix: { label: 'Use two stages', language: 'dockerfile', path: file, content: `FROM node:22-alpine AS build\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci\nCOPY . .\nRUN npm run ${script}\n\nFROM node:22-alpine\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci --omit=dev\nCOPY --from=build /app/dist ./dist\nUSER node\nCMD ["node", "dist/server.js"]` } },
    ));
    break;
  }

  // ── Secrets baked into a layer ────────────────────────────────────────────
  for (const s of steps.filter((i) => i.keyword === 'ENV' || i.keyword === 'ARG')) {
    for (const m of s.text.matchAll(/(\w+)(?:=|\s+)(?:"([^"]*)"|'([^']*)'|(\S+))/g)) {
      const value = m[2] ?? m[3] ?? m[4] ?? '';
      if (!isSecretName(m[1]) || value.length < 6 || /^\$|change.?me|example|placeholder|your[_-]|xxx|dummy|<|build/i.test(value)) continue;
      issues.push(issue(
        'high', 0.75, 'security',
        `${file} sets \`${m[1]}\` to a literal value`,
        `\`${s.keyword} ${m[1]}\` on line ${s.line} is stored in the image's layers and metadata, where \`docker history\` shows it. The value is not repeated here.`,
        `Pass \`${m[1]}\` when the container starts, or use \`RUN --mount=type=secret\` if the build needs it. Rotate it if it was real.`,
        { filePath: file, line: s.line, evidence: [`${file}:${s.line} ${s.keyword} ${m[1]}=…`] },
      ));
    }
  }

  // ── Base image without a version ──────────────────────────────────────────
  const stages = new Set(steps.filter((s) => s.keyword === 'FROM').map((s) => s.text.match(/\s+as\s+(\S+)/i)?.[1]).filter(Boolean));
  const floating = steps.filter((s) => s.keyword === 'FROM').map((s) => ({ s, image: s.text.replace(/^--platform=\S+\s+/, '').split(/\s+/)[0] }))
    .find(({ image }) => !stages.has(image) && image !== 'scratch' && !image.includes('$') && !image.includes('@sha256:') && (/:latest$/.test(image) || !/:[^/]+$/.test(image)));
  if (floating) {
    issues.push(issue(
      'low', 0.85, 'docker',
      `${file} uses \`${floating.image}\` without a version`,
      `\`FROM ${floating.image}\` means "whatever is newest today", so the same commit can build a different image tomorrow, on a new major version.`,
      'Name a version, such as `node:22-alpine`.',
      { filePath: file, line: floating.s.line, evidence: [`${file}:${floating.s.line} FROM ${floating.s.text}`] },
    ));
  }
  return issues;
}

interface ComposeService { build?: unknown; ports?: unknown; environment?: unknown }

/** Compose services built from this repository whose published port the application does not listen on. */
function auditCompose(repoPath: string, file: string, appPorts: Set<number>): ConfigIssue[] {
  let doc: { services?: Record<string, ComposeService | null> } | null;
  try {
    doc = parse(readFileSafe(path.join(repoPath, file), 200_000) ?? '') as typeof doc;
  } catch {
    return [];
  }
  const issues: ConfigIssue[] = [];
  for (const [name, service] of Object.entries(doc?.services ?? {})) {
    if (!service?.build || !Array.isArray(service.ports)) continue;
    const env = Array.isArray(service.environment)
      ? Object.fromEntries(service.environment.map((e) => String(e).split('=')))
      : (service.environment ?? {}) as Record<string, unknown>;
    const port = parseInt(String(env.PORT ?? ''), 10);
    const listening = Number.isInteger(port) ? new Set([port]) : appPorts;
    // A multi-service repository listens on several ports; only a single one is conclusive
    if (listening.size !== 1) continue;
    const targets = service.ports.map((p) => (typeof p === 'object' && p ? Number((p as { target?: unknown }).target) : parseInt(String(p).split('/')[0].split(':').pop() ?? '', 10))).filter(Number.isInteger);
    if (targets.length === 0 || targets.some((t) => listening.has(t))) continue;
    const [actual] = listening;
    issues.push(issue(
      'high', 0.8, 'ports',
      `${file} publishes container port ${targets[0]}, but the application listens on ${actual}`,
      `Service \`${name}\` maps to port ${targets[0]} inside the container, where nothing is listening, so every request is refused.`,
      `Change the mapping to end in \`:${actual}\`, or set \`PORT: ${targets[0]}\` for the service.`,
      { filePath: file, evidence: [`${file} services.${name}.ports: ${service.ports.map((p) => (typeof p === 'object' ? JSON.stringify(p) : String(p))).join(', ')}`, `Application port: ${actual}`] },
    ));
  }
  return issues;
}

/** Audit every Dockerfile and Compose file. */
export async function analyzeDockerBuild(repoPath: string, appPorts: Set<number>): Promise<ConfigIssue[]> {
  const [dockerfiles, composeFiles] = await Promise.all([
    repoGlob(['**/Dockerfile', '**/Dockerfile.*', '**/*.dockerfile'], { cwd: repoPath, deep: 5, ignore: [...IGNORE, '**/*.dockerignore'] }),
    repoGlob(['**/{docker-,}compose*.{yml,yaml}'], { cwd: repoPath, deep: 4, ignore: IGNORE }),
  ]);
  return [
    ...dockerfiles.sort().slice(0, 20).flatMap((f) => auditDockerfile(repoPath, f)),
    ...composeFiles.sort().slice(0, 10).flatMap((f) => auditCompose(repoPath, f, appPorts)),
  ];
}
