import path from 'node:path';
import fs from 'node:fs';
import { repoGlob } from '../utils/repoFiles';
import { readFileSafe, fileExists } from '../utils/security';
import { getSourceType } from './codeAnalyzer';
import { analyzeCi } from './ciAnalyzer';
import { analyzeDockerBuild } from './dockerBuild';
import { analyzeDocumentedCommands } from './documentedCommands';
import { analyzeEnvTemplates } from './envTemplates';
import { analyzeInstructionDocs } from './instructionDocs';
import { analyzeEnvVars, ENV_TEMPLATE_RE } from './envVars';
import { analyzeComposeSecrets, analyzePortsAndDocker } from './portsAndDocker';
import { analyzeRuntimeVersions } from './runtimeVersions';
import { analyzeSecurity } from './securityScanner';
import { issue } from './issue';
import type {
  RepositoryProfile,
  ConfigHealth,
  ConfigIssue,
  EnvVarInfo,
  PortMention,
  RouteInfo,
} from '../types';

export { analyzeCi } from './ciAnalyzer';
export { analyzeEnvVars } from './envVars';
export { analyzePortsAndDocker } from './portsAndDocker';

// ─── Context ──────────────────────────────────────────────────────────────────

/** Frameworks whose presence in production dependencies means the repo deploys a server. */
const SERVER_DEPENDENCIES = ['express', 'fastify', 'koa', '@nestjs/core', 'next', 'nuxt', '@hapi/hapi', 'hapi', '@remix-run/node', '@sveltejs/kit', 'hono', 'restify'];
const PYTHON_SERVER_RE = /^[ \t]*(?:flask|django|fastapi|starlette|aiohttp|tornado|sanic|uvicorn|gunicorn)\b/im;

/**
 * Whether the repository is a deployable service (rather than a library). Several checks —
 * `.env.example`, documented ports, undocumented variables — only make sense for services.
 */
export function detectService(repoPath: string, profile: RepositoryProfile, routes: RouteInfo[], portMentions: PortMention[]): boolean {
  if (profile.configFiles.some((f) => /(^|\/)dockerfile$/i.test(f))) return true;
  if (routes.some((r) => r.sourceType === 'production')) return true;
  if (SERVER_DEPENDENCIES.some((d) => profile.dependencies[d])) return true;
  const requirements = readFileSafe(path.join(repoPath, 'requirements.txt')) ?? '';
  if (PYTHON_SERVER_RE.test(requirements)) return true;
  return portMentions.some((m) => m.role !== 'docker_expose' && getSourceType(m.filePath) === 'production');
}

/** Lower-cased text of the repository's documentation (README, docs/, CONTRIBUTING, …). */
async function readDocs(repoPath: string): Promise<string> {
  const files = await repoGlob(['*.{md,mdx,rst,txt}', 'docs/**/*.{md,mdx,rst}', 'doc/**/*.{md,mdx,rst}', '**/README*'], {
    cwd: repoPath, caseSensitiveMatch: false, ignore: ['**/node_modules/**', '**/.git/**', '**/CHANGELOG*', '**/HISTORY*'],
    deep: 4, suppressErrors: true,
  });
  let text = '';
  for (const rel of files.slice(0, 80)) {
    text += `\n${readFileSafe(path.join(repoPath, rel), 300_000) ?? ''}`;
    if (text.length > 3_000_000) break;
  }
  return text.toLowerCase();
}

/** README at the repository root, following symlinks (some repos link it into a package). */
function findReadme(repoPath: string): string | undefined {
  return ['README.md', 'readme.md', 'Readme.md', 'README.MD', 'README.rst', 'README.txt', 'README']
    .find((name) => fs.existsSync(path.join(repoPath, name)));
}

// ─── Documentation ────────────────────────────────────────────────────────────

/** README presence, setup/test instructions, and (for services) documented ports. */
export function analyzeDocumentation(
  repoPath: string,
  profile: RepositoryProfile,
  context: { isService?: boolean; portMentions?: PortMention[] } = {},
): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const readmeFile = findReadme(repoPath);
  if (!readmeFile) {
    issues.push(issue(
      'low', 1.0, 'documentation',
      'No README found',
      'The repository has no README at its root, so new contributors have nowhere to start.',
      'Add a README.md with setup, run, and test instructions.',
    ));
    return issues;
  }

  const content = readFileSafe(path.join(repoPath, readmeFile)) ?? '';
  const lower = content.toLowerCase();

  const installCommands = ['npm install', 'npm ci', 'npm i ', 'yarn', 'pnpm', 'bun install', 'bun add', 'pip install', 'poetry',
    'uv sync', 'uv add', 'go get', 'go install', 'go mod', 'cargo add', 'cargo build', 'cargo install', 'bundle install', 'gem install',
    'composer', 'mvn ', 'gradle', 'brew install', 'docker', 'install:all'];
  if (!installCommands.some((cmd) => lower.includes(cmd))) {
    issues.push(issue(
      'info', 0.8, 'documentation',
      'README does not document how to install dependencies',
      `\`${readmeFile}\` has no installation instructions.`,
      'Add installation instructions (e.g., `npm install`) to the README.',
      { filePath: readmeFile },
    ));
  }

  const testCommands = ['npm test', 'npm run test', 'npm t', 'yarn test', 'pnpm test', 'bun test', 'npx vitest', 'npx jest', 'pytest', 'tox', 'go test', 'cargo test', 'make test'];
  if (profile.scripts.test && !testCommands.some((cmd) => lower.includes(cmd)) && !fileExists(path.join(repoPath, 'CONTRIBUTING.md'))) {
    issues.push(issue(
      'info', 0.75, 'documentation',
      'README does not document how to run tests',
      `\`${readmeFile}\` does not mention the test command, and there is no CONTRIBUTING.md.`,
      'Add test instructions (e.g., `npm test`) to the README or a CONTRIBUTING.md.',
      { filePath: readmeFile },
    ));
  }

  // Ports only matter for services, and only as local URLs (not example ports of other systems).
  const appPorts = new Set((context.portMentions ?? []).map((m) => m.port));
  if (context.isService && appPorts.size > 0) {
    const documented = new Set([...content.matchAll(/(?:(?:localhost|127\.0\.0\.1|0\.0\.0\.0):|\b(?:on|at|to)\s+port\s+[*_`]*)(\d{2,5})/gi)].map((m) => parseInt(m[1], 10)));
    const stale = [...documented].filter((p) => !appPorts.has(p));
    if (stale.length > 0 && ![...documented].some((p) => appPorts.has(p))) {
      issues.push(issue(
        'low', 0.7, 'documentation',
        'README points to a port the application does not use',
        `\`${readmeFile}\` sends readers to port ${stale.join(', ')}, but the application listens on ${[...appPorts].join(', ')}.`,
        `Update the README to use port ${[...appPorts][0]}.`,
        { filePath: readmeFile, evidence: stale.map((p) => `Port ${p} in ${readmeFile}`) },
      ));
    }
  }

  return issues;
}

// ─── Runtime / package scripts ────────────────────────────────────────────────

/** package.json test script and .env template checks. */
export function analyzeRuntime(
  repoPath: string,
  profile: RepositoryProfile,
  envVars: EnvVarInfo[] = [],
  context: { isService?: boolean; docsText?: string } = {},
): ConfigIssue[] {
  const issues: ConfigIssue[] = [];

  // In a Laravel, Rails, or Django project package.json only builds assets; its tests run elsewhere
  const isNodeProject = [undefined, 'node', 'unknown'].includes(profile.primaryEcosystem);
  if (isNodeProject && fileExists(path.join(repoPath, 'package.json')) && !profile.scripts.test) {
    const installedFramework = ['jest', 'vitest', 'mocha', 'ava'].find((fw) => profile.devDependencies[fw]);
    if (profile.isMonorepo) {
      // Workspaces usually run tests per package
    } else if (installedFramework) {
      issues.push(issue(
        'medium', 0.9, 'scripts',
        'Test framework installed but no test script configured',
        `\`${installedFramework}\` is listed in devDependencies but no \`test\` script is defined, so \`npm test\` will fail.`,
        `Add \`"test": "${installedFramework === 'vitest' ? 'vitest run' : installedFramework}"\` to the scripts in package.json.`,
        { filePath: 'package.json', evidence: [`${installedFramework} in devDependencies but no test script`] },
      ));
    } else {
      issues.push(issue(
        profile.testFiles.length > 0 ? 'low' : 'medium', 0.9, 'scripts',
        'No "test" script defined in package.json',
        profile.testFiles.length > 0
          ? 'The project has test files, but `npm test` will not run them.'
          : 'The project has no `test` script, so `npm test` fails.',
        'Add a `"test"` script to package.json (e.g., `"test": "vitest run"`).',
        { filePath: 'package.json' },
      ));
    }
  }

  // .env templates only matter for services whose configuration is documented nowhere else
  const isService = context.isService ?? true;
  const hasTemplate = envVars.some((v) => v.definedIn.length > 0) || ['.env.example', '.env.sample'].some((f) => fileExists(path.join(repoPath, f)));
  const undocumentedAppVars = envVars.filter((v) => v.usedIn.length > 0 && !v.hasDefault && !v.optional && v.definedIn.length === 0
    && (v.category === 'APPLICATION' || v.category === 'DATABASE' || v.category === 'SERVICE')
    && !(context.docsText ?? '').includes(v.name.toLowerCase()));
  if (isService && !hasTemplate && undocumentedAppVars.length > 0) {
    issues.push(issue(
      'low', 0.7, 'environment',
      'No .env.example file found',
      `The service reads ${undocumentedAppVars.length} configuration variable(s) (${undocumentedAppVars.slice(0, 3).map((v) => v.name).join(', ')}) with no template showing what to set.`,
      'Create a .env.example listing every required variable with placeholder values.',
    ));
  }

  return issues;
}

// ─── Full ConfigDoctor ────────────────────────────────────────────────────────

const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3, info: 4 } as const;

/** Production code and settings folders (Rails and Laravel keep every `ENV` lookup in config/). */
function readsEnvironment(file: string): boolean {
  const type = getSourceType(file);
  return type === 'production' || (type === 'configuration' && /(^|\/)configs?\/|(^|\/)settings(?:\/[\w-]+)?\.py$/i.test(file) && !file.includes('.config.'));
}

/** Run every configuration and security check. */
export async function runConfigDoctor(
  repoPath: string,
  profile: RepositoryProfile,
  routes: RouteInfo[] = [],
): Promise<ConfigHealth> {
  const [portResult, ciResult, securityIssues, docsText] = await Promise.all([
    analyzePortsAndDocker(repoPath, profile),
    analyzeCi(repoPath, profile),
    analyzeSecurity(repoPath, profile),
    readDocs(repoPath),
  ]);
  const isService = detectService(repoPath, profile, routes, portResult.portMentions);
  const envResult = await analyzeEnvVars(repoPath, [...new Set([...profile.sourceFiles.filter(readsEnvironment), ...profile.configFiles])], { isService, docsText });

  const appPorts = new Set(portResult.portMentions.filter((m) => m.role === 'server_listen' || m.role === 'env_fallback').map((m) => m.port));
  const [dockerIssues, commandIssues, versionIssues, templateIssues, instructionIssues] = await Promise.all([
    analyzeDockerBuild(repoPath, appPorts),
    analyzeDocumentedCommands(repoPath, { isService }),
    analyzeRuntimeVersions(repoPath),
    analyzeEnvTemplates(repoPath, profile, envResult.envVars),
    analyzeInstructionDocs(repoPath),
  ]);

  const allIssues: ConfigIssue[] = [
    ...securityIssues,
    ...dockerIssues,
    ...commandIssues,
    ...versionIssues,
    ...templateIssues,
    ...instructionIssues,
    ...envResult.issues,
    ...portResult.issues,
    ...analyzeComposeSecrets(repoPath, portResult.dockerfiles, envResult.envVars),
    ...ciResult.issues,
    ...analyzeDocumentation(repoPath, profile, { isService, portMentions: portResult.portMentions }),
    ...analyzeRuntime(repoPath, profile, envResult.envVars, { isService, docsText }),
  ].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const criticalCount = allIssues.filter((i) => i.severity === 'critical').length;
  const highCount = allIssues.filter((i) => i.severity === 'high').length;

  return {
    issues: allIssues,
    envVars: envResult.envVars,
    portMentions: portResult.portMentions,
    dockerfiles: portResult.dockerfiles,
    ciFiles: ciResult.ciFiles,
    hasEnvExample: envResult.envVars.some((v) => v.definedIn.length > 0) || profile.configFiles.some((f) => ENV_TEMPLATE_RE.test(f)),
    hasDotenv: profile.devDependencies.dotenv !== undefined || profile.dependencies.dotenv !== undefined,
    summary: allIssues.length === 0
      ? `No configuration issues detected (${isService ? 'service' : 'library'}).`
      : `Found ${allIssues.length} issue(s): ${criticalCount} critical, ${highCount} high (${isService ? 'service' : 'library'} checks).`,
  };
}
