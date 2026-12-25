import fs from 'node:fs';
import path from 'node:path';
import { fileExists, readFileSafe } from '../utils/security';
import type { Language, PackageManager } from '../types';

// Which language, package manager, and framework a repository is built on.

type NativeEcosystem = 'python' | 'php' | 'ruby' | 'go' | 'rust' | 'java';

/**
 * Manifests that make a language the application's own. A Laravel or Rails repository also has
 * a package.json for its assets, and is still not a Node project.
 */
const NATIVE_MANIFESTS: Record<NativeEcosystem, string[]> = {
  python: ['pyproject.toml', 'requirements.txt', 'setup.py', 'setup.cfg', 'Pipfile', 'manage.py'],
  php: ['composer.json'],
  ruby: ['Gemfile'],
  go: ['go.mod'],
  rust: ['Cargo.toml'],
  java: ['pom.xml', 'build.gradle', 'build.gradle.kts'],
};

/** Frameworks recognised in the dependency lists of each ecosystem, most specific first. */
const NATIVE_FRAMEWORKS: Record<NativeEcosystem, Array<[RegExp, string]>> = {
  python: [[/(?:^|["'\s])django\s*(?:[<>=~!;[,"']|$)/im, 'Django'], [/(?:^|["'\s])fastapi\s*(?:[<>=~!;[,"']|$)/im, 'FastAPI'], [/(?:^|["'\s])flask\s*(?:[<>=~!;[,"']|$)/im, 'Flask']],
  php: [[/"laravel\/framework"\s*:/, 'Laravel'], [/"symfony\/(?:framework-bundle|symfony)"\s*:/, 'Symfony'], [/"slim\/slim"\s*:/, 'Slim']],
  ruby: [[/^[ \t]*gem\s+['"]rails['"]/m, 'Rails'], [/^[ \t]*gem\s+['"]sinatra['"]/m, 'Sinatra']],
  go: [[/github\.com\/gin-gonic\/gin\s/, 'Gin'], [/github\.com\/labstack\/echo\//, 'Echo'], [/github\.com\/gofiber\/fiber\//, 'Fiber'], [/github\.com\/go-chi\/chi\//, 'Chi']],
  rust: [[/^[ \t]*axum\s*=/m, 'Axum'], [/^[ \t]*actix-web\s*=/m, 'Actix Web'], [/^[ \t]*rocket\s*=/m, 'Rocket']],
  java: [[/spring-boot/, 'Spring Boot'], [/io\.quarkus/, 'Quarkus'], [/io\.micronaut/, 'Micronaut']],
};

const isNative = (ecosystem: string | undefined): ecosystem is NativeEcosystem => ecosystem !== undefined && ecosystem in NATIVE_MANIFESTS;

/** Text of the root manifests of an ecosystem, without the lines that name the project itself. */
export function nativeManifestText(repoPath: string, ecosystem: string | undefined): string {
  if (!isNative(ecosystem)) return '';
  const files = NATIVE_MANIFESTS[ecosystem].filter((f) => f !== 'manage.py');
  if (ecosystem === 'python') {
    try {
      files.push(...fs.readdirSync(path.join(repoPath, 'requirements')).filter((f) => f.endsWith('.txt') || f.endsWith('.in')).map((f) => `requirements/${f}`));
    } catch {
      // No requirements/ folder
    }
  }
  return files.map((f) => readFileSafe(path.join(repoPath, f), 500_000) ?? '').join('\n')
    .split('\n').filter((l) => !/^\s*(?:"?name"?\s*[:=]|module\s|description\s*=)/.test(l)).join('\n');
}

/** Detect primary ecosystem from root files and language presence */
export function detectPrimaryEcosystem(repoPath: string, language: Language): string {
  // Most of the code is in a language with its own manifest here
  if (isNative(language) && NATIVE_MANIFESTS[language].some((f) => fileExists(path.join(repoPath, f)))) return language;

  // Otherwise a package.json makes it a Node project
  if (fileExists(path.join(repoPath, 'package.json'))) return 'node';

  // Node runtime or JS/TS repository markers
  if (
    fileExists(path.join(repoPath, '.npmrc')) ||
    fileExists(path.join(repoPath, 'node.gyp')) ||
    fileExists(path.join(repoPath, 'common.gypi')) ||
    language === 'typescript' ||
    language === 'javascript' ||
    language === 'mixed'
  ) {
    return 'node';
  }

  if (fileExists(path.join(repoPath, 'Cargo.toml')) && (language === 'rust' || language === 'unknown')) return 'rust';
  if (fileExists(path.join(repoPath, 'go.mod')) && (language === 'go' || language === 'unknown')) return 'go';
  if ((fileExists(path.join(repoPath, 'pom.xml')) || ['build.gradle', 'build.gradle.kts'].some((f) => fileExists(path.join(repoPath, f)))) && (language === 'java' || language === 'unknown')) return 'java';
  if (fileExists(path.join(repoPath, 'composer.json')) && (language === 'php' || language === 'unknown')) return 'php';
  if (fileExists(path.join(repoPath, 'Gemfile')) && (language === 'ruby' || language === 'unknown')) return 'ruby';

  // Python: Only classify as Python if language is python or python manifest exists and not C++/Node
  if (
    language === 'python' ||
    ((fileExists(path.join(repoPath, 'pyproject.toml')) || fileExists(path.join(repoPath, 'requirements.txt')) || fileExists(path.join(repoPath, 'Pipfile'))) &&
      language !== 'c++' &&
      language !== 'rust' &&
      language !== 'go')
  ) {
    return 'python';
  }

  if (language === 'rust') return 'rust';
  if (language === 'go') return 'go';
  if (language === 'java') return 'java';
  return 'unknown';
}

/** Detect language from the presence of source files. Exclude build/tools/benchmarks from core ratio. */
export function detectLanguage(sourceFiles: string[]): Language {
  let js = 0, ts = 0, py = 0, java = 0, go = 0, rs = 0, rb = 0, php = 0, cpp = 0;
  for (const f of sourceFiles) {
    const norm = f.replace(/\\/g, '/').toLowerCase();
    // De-prioritize auxiliary scripts in tooling/build/benchmarks when counting primary language
    const isAuxiliary = /(^|\/)(tools?|scripts?|benchmarks?|bench|fixtures?)\//.test(norm);
    const weight = isAuxiliary ? 0.2 : 1.0;

    if (/\.(?:[mc]?ts|tsx)$/.test(f)) ts += weight;
    else if (/\.(?:[mc]?js|jsx)$/.test(f)) js += weight;
    else if (f.endsWith('.py')) py += weight;
    else if (f.endsWith('.java') || f.endsWith('.kt')) java += weight;
    else if (f.endsWith('.go')) go += weight;
    else if (f.endsWith('.rs')) rs += weight;
    else if (f.endsWith('.rb')) rb += weight;
    else if (f.endsWith('.php')) php += weight;
    else if (f.endsWith('.cpp') || f.endsWith('.c')) cpp += weight;
  }

  const counts: Record<string, number> = { typescript: ts, javascript: js, python: py, java, go, rust: rs, ruby: rb, php, 'c++': cpp };
  let maxLang: Language = 'unknown';
  let maxCount = 0;
  for (const [lang, count] of Object.entries(counts)) {
    if (count > maxCount) {
      maxCount = count;
      maxLang = lang as Language;
    }
  }

  if (maxLang === 'typescript' && js > 0) return 'mixed';
  return maxLang;
}

/** Detect package manager from ecosystem, lockfiles, and package manifests. Never pick pip/poetry for Node! */
export function detectPackageManager(
  repoPath: string,
  primaryEcosystem: string,
  pkg?: { packageManager?: string },
  language?: Language,
): PackageManager {
  // If primary ecosystem is Node or JS/TS files exist or Node markers exist, prioritize JS package managers strictly
  const isNode =
    primaryEcosystem === 'node' ||
    (!isNative(primaryEcosystem) && ['package.json', '.npmrc', 'node.gyp'].some((f) => fileExists(path.join(repoPath, f)))) ||
    language === 'javascript' ||
    language === 'typescript' ||
    language === 'mixed';

  if (isNode) {
    if (fileExists(path.join(repoPath, 'bun.lockb')) || fileExists(path.join(repoPath, 'bun.lock'))) return 'bun';
    if (fileExists(path.join(repoPath, 'pnpm-lock.yaml'))) return 'pnpm';
    if (fileExists(path.join(repoPath, 'yarn.lock'))) return 'yarn';
    if (fileExists(path.join(repoPath, 'package-lock.json'))) return 'npm';
    if (pkg?.packageManager) {
      if (pkg.packageManager.startsWith('bun')) return 'bun';
      if (pkg.packageManager.startsWith('pnpm')) return 'pnpm';
      if (pkg.packageManager.startsWith('yarn')) return 'yarn';
      if (pkg.packageManager.startsWith('npm')) return 'npm';
    }
    return 'npm'; // Standard fallback for Node projects
  }

  // Rust
  if (primaryEcosystem === 'rust' || fileExists(path.join(repoPath, 'Cargo.toml'))) return 'cargo';

  // Go
  if (primaryEcosystem === 'go' || fileExists(path.join(repoPath, 'go.mod'))) return 'go-modules';

  // Java
  if (fileExists(path.join(repoPath, 'pom.xml'))) return 'maven';
  if (['build.gradle', 'build.gradle.kts'].some((f) => fileExists(path.join(repoPath, f)))) return 'gradle';

  // Python: strictly only if primary ecosystem is Python
  if (primaryEcosystem === 'python') {
    if (fileExists(path.join(repoPath, 'poetry.lock'))) return 'poetry';
    const pyproject = readFileSafe(path.join(repoPath, 'pyproject.toml'));
    if (pyproject && pyproject.includes('[tool.poetry]')) return 'poetry';
    if (fileExists(path.join(repoPath, 'Pipfile'))) return 'pip';
    return 'pip';
  }

  if (fileExists(path.join(repoPath, 'Gemfile'))) return 'bundler';
  if (fileExists(path.join(repoPath, 'composer.json'))) return 'composer';
  return 'unknown';
}

/** Detect the primary framework from dependencies. */
export function detectFramework(
  deps: Record<string, string>,
  devDeps: Record<string, string>,
  native: { ecosystem?: string; manifests: string } = { manifests: '' },
): string | undefined {
  if (isNative(native.ecosystem)) {
    const hit = NATIVE_FRAMEWORKS[native.ecosystem].find(([re]) => re.test(native.manifests));
    if (hit) return hit[1];
  }
  const prodKeys = Object.keys(deps).map((k) => k.toLowerCase());
  const allKeys = Object.keys({ ...deps, ...devDeps }).map((k) => k.toLowerCase());

  // Backend frameworks must be in production dependencies
  if (prodKeys.includes('next')) return 'Next.js';
  if (prodKeys.includes('nuxt') || prodKeys.includes('nuxt3')) return 'Nuxt.js';
  if (prodKeys.includes('remix')) return 'Remix';
  if (prodKeys.includes('@nestjs/core')) return 'NestJS';
  if (prodKeys.includes('express')) return 'Express';
  if (prodKeys.includes('fastify')) return 'Fastify';
  if (prodKeys.includes('koa')) return 'Koa';
  if (prodKeys.includes('hapi') || prodKeys.includes('@hapi/hapi')) return 'Hapi';

  // Frontend frameworks can often be devDependencies (static sites, vite, etc.)
  if (allKeys.includes('next')) return 'Next.js';
  if (allKeys.includes('nuxt') || allKeys.includes('nuxt3')) return 'Nuxt.js';
  if (allKeys.includes('remix')) return 'Remix';
  if (allKeys.includes('react') && allKeys.includes('vite')) return 'React + Vite';
  if (allKeys.includes('react')) return 'React';
  if (allKeys.includes('vue')) return 'Vue';
  if (allKeys.includes('svelte')) return 'Svelte';
  if (allKeys.includes('@angular/core')) return 'Angular';

  return undefined;
}
