import path from 'node:path';
import { repoGlob } from '../utils/repoFiles';
import { isSecretName, readFileSafe } from '../utils/security';
import { getSourceType } from './codeAnalyzer';
import { stripComments } from './configAnalyzer';
import { parseEnvNames } from './envVars';
import { issue } from './issue';
import type { ConfigIssue, EnvVarInfo, PortMention, RepositoryProfile } from '../types';

// Ports the application listens on, and Docker and Compose files that disagree with it.

const BACKLOG_SET = new Set([128, 256, 511, 512, 1024, 2048, 4096]);
const PORT_RANGE = { min: 80, max: 65535 };

/**
 * Ports of the code a Dockerfile packages. In a monorepo each service has its own
 * Dockerfile, and streaming/index.js on port 4000 says nothing about the image at the root.
 */
function portsServedBy(dockerfile: string, allDockerfiles: string[], listening: PortMention[]): Set<number> {
  const folders = [...new Set(allDockerfiles.map((f) => path.posix.dirname(f)))].sort((a, b) => b.length - a.length);
  const ownerOf = (file: string): string => folders.find((d) => d !== '.' && file.startsWith(`${d}/`)) ?? '.';
  const own = listening.filter((m) => ownerOf(m.filePath) === path.posix.dirname(dockerfile));
  const unowned = listening.filter((m) => ownerOf(m.filePath) === '.');
  return new Set((own.length > 0 ? own : unowned).map((m) => m.port));
}

/** Find listen/EXPOSE/PORT-fallback ports and check Docker and Compose files. */
export async function analyzePortsAndDocker(
  repoPath: string,
  profile: RepositoryProfile,
): Promise<{ portMentions: PortMention[]; issues: ConfigIssue[]; dockerfiles: string[] }> {
  const mentions: PortMention[] = [];
  const issues: ConfigIssue[] = [];
  const seen = new Set<string>();

  const filesToScan = [
    ...profile.sourceFiles.filter((f) => getSourceType(f) === 'production'),
    ...profile.configFiles,
  ].slice(0, 1_000);

  const record = (port: number, relPath: string, line: string, idx: number, role: PortMention['role']): void => {
    if (port < PORT_RANGE.min || port > PORT_RANGE.max) return;
    const key = `${relPath}:${port}`;
    if (seen.has(key)) return;
    seen.add(key);
    mentions.push({ port, filePath: relPath, context: line.trim().slice(0, 80), line: idx + 1, role, isServerListen: true });
  };

  for (const relPath of filesToScan) {
    const rawContent = readFileSafe(path.join(repoPath, relPath), 500_000);
    if (!rawContent) continue;
    const isDocker = /dockerfile|docker-compose/i.test(relPath);
    const content = isDocker ? rawContent : stripComments(rawContent);
    content.split('\n').forEach((line, idx) => {
      if (line.length > 1_000 || /\b(?:rfc|status|bytes|timeout|delay|backlog|sample|max)\b/i.test(line)) return;
      const exp = line.match(/^\s*EXPOSE\s+(\d{2,5})/i);
      if (exp) record(parseInt(exp[1], 10), relPath, line, idx, 'docker_expose');
      const lis = line.match(/\.listen\s*\(\s*(?:\{\s*port:\s*)?(\d{2,5})/i);
      if (lis && !BACKLOG_SET.has(parseInt(lis[1], 10))) record(parseInt(lis[1], 10), relPath, line, idx, 'server_listen');
      const envPort = line.match(/process\.env\.PORT\s*(?:\|\||\?\?)\s*['"`]?(\d{2,5})/i);
      if (envPort) record(parseInt(envPort[1], 10), relPath, line, idx, 'env_fallback');
    });
  }

  const listening = mentions.filter((m) => m.role === 'server_listen' || m.role === 'env_fallback');
  const dockerfiles = profile.configFiles.filter((f) => /dockerfile$/i.test(f) || /docker-compose\.(yml|yaml)$/.test(f));

  const allDockerfiles = await repoGlob('**/Dockerfile', { cwd: repoPath, deep: 5, ignore: ['**/node_modules/**', '**/.git/**', '**/vendor/**'] });
  for (const df of dockerfiles) {
    const content = readFileSafe(path.join(repoPath, df));
    if (!content) continue;
    const nonComment = content.split('\n').filter((l) => !l.trimStart().startsWith('#')).join('\n');

    if (/dockerfile$/i.test(df)) {
      const appPorts = portsServedBy(df, allDockerfiles, listening);
      if (!nonComment.includes('npm ci') && /npm\s+install/.test(nonComment)) {
        issues.push(issue(
          'low', 0.7, 'docker',
          'Dockerfile uses `npm install` instead of `npm ci`',
          `\`npm install\` in \`${df}\` can resolve different versions than the lockfile. \`npm ci\` installs exactly what is locked.`,
          'Replace `npm install` with `npm ci` in the Dockerfile.',
          { filePath: df, evidence: ['RUN npm install found in Dockerfile'] },
        ));
      }
      const exposed = nonComment.match(/^EXPOSE\s+(\d+)/m);
      if (exposed && appPorts.size > 0 && !appPorts.has(parseInt(exposed[1], 10))) {
        const appPort = [...appPorts][0];
        issues.push(issue(
          'medium', 0.85, 'docker',
          `Dockerfile EXPOSE port (${exposed[1]}) does not match application port (${appPort})`,
          `\`${df}\` exposes port ${exposed[1]} but the application listens on ${[...appPorts].join(', ')}, so the container port mapping will not reach it.`,
          `Change \`EXPOSE ${exposed[1]}\` to \`EXPOSE ${appPort}\`.`,
          { filePath: df, evidence: [`EXPOSE ${exposed[1]} in Dockerfile, app uses ${[...appPorts].join(', ')}`], whyUncertain: 'PORT may be overridden at runtime.' },
        ));
      }
      // Multi-stage builds only need USER in the final stage; a FROM distroless/nonroot image is already non-root.
      const finalStage = nonComment.split(/^FROM\s/m).pop() ?? nonComment;
      const nonRoot = /^USER\s+(?!root\b|0\b)\S/m.test(finalStage) || /^\S*(distroless|nonroot|chainguard)\S*/im.test(finalStage);
      if (!nonRoot) {
        issues.push(issue(
          'medium', 0.7, 'security',
          'Docker container runs as root',
          `The final stage of \`${df}\` has no non-root USER, so a compromised process has root inside the container.`,
          'Add `USER node` (or another unprivileged user) before CMD/ENTRYPOINT.',
          { filePath: df, evidence: ['No non-root USER directive in the final stage'],
            fix: { label: 'Run as an unprivileged user', language: 'dockerfile', path: df, content: /node/i.test(nonComment)
              ? '# Official Node images ship a "node" user\nUSER node\nCMD ["node", "dist/server.js"]'
              : 'RUN addgroup --system app && adduser --system --ingroup app app\nUSER app' } },
        ));
      }
    }
  }

  return { portMentions: mentions, issues, dockerfiles };
}

/** Secrets the .env template asks for that a Compose service never receives. */
export function analyzeComposeSecrets(repoPath: string, dockerfiles: string[], envVars: EnvVarInfo[]): ConfigIssue[] {
  const template = readFileSafe(path.join(repoPath, '.env.example')) ?? readFileSafe(path.join(repoPath, '.env.sample')) ?? '';
  const optional = new Set(envVars.filter((v) => v.optional).map((v) => v.name));
  // `REDIS_PASSWORD=null` says the service has none, and code that reads a key leniently runs without it
  const required = parseEnvNames(template.replace(/^.*=\s*(?:null|none)\s*$/gim, ''), { commented: false }).filter((n) => isSecretName(n) && !optional.has(n));
  if (required.length === 0) return [];
  return dockerfiles.filter((f) => /docker-compose\.(yml|yaml)$/i.test(f)).flatMap((file) => {
    const content = (readFileSafe(path.join(repoPath, file)) ?? '').split('\n').filter((l) => !l.trimStart().startsWith('#')).join('\n');
    // `env_file:` passes every variable from the file through, so nothing is missing.
    if (!content || /^[ \t]*env_file\s*:/m.test(content)) return [];
    // `- KEY`, `KEY: value`, and `MYSQL_PASSWORD: ${KEY}` all hand the variable on
    const missing = required.filter((v) => !new RegExp(`\\b${v}\\b`).test(content));
    if (missing.length === 0) return [];
    return [issue(
      'high', 0.85, 'docker',
      'docker-compose is missing required secret environment variable(s)',
      `\`${file}\` does not set ${missing.join(', ')}, which \`.env.example\` lists as required, so the service will start without them.`,
      `Pass the variable(s) through the \`environment:\` block or an \`env_file:\` in \`${file}\` — never commit real values.`,
      { filePath: file, evidence: missing.map((v) => `${v} missing from docker-compose environment`) },
    )];
  });
}
