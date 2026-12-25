import fs from 'node:fs';
import path from 'node:path';
import { fileExists, readFileSafe } from '../utils/security';
import type { TestFramework, TestFrameworkEvidence } from '../types';

// Which test runner a repository uses, with the evidence for it.

export interface TestModel { frameworks: TestFramework[]; evidence: TestFrameworkEvidence }

/** PHP, Ruby, and Python runners, read from the ecosystem's own manifests. */
function nativeRunner(repoPath: string, ecosystem: string | undefined, manifests: string): { framework: TestFramework; why: string } | null {
  const has = (...files: string[]): string | undefined => files.find((f) => fileExists(path.join(repoPath, f)));
  if (ecosystem === 'php') {
    if (/"pestphp\/pest"/.test(manifests)) return { framework: 'pest', why: 'composer.json requires pestphp/pest' };
    const config = has('phpunit.xml', 'phpunit.xml.dist', 'phpunit.dist.xml');
    if (config || /"phpunit\/phpunit"/.test(manifests)) return { framework: 'phpunit', why: config ? `Found ${config}` : 'composer.json requires phpunit/phpunit' };
  }
  if (ecosystem === 'ruby') {
    const config = has('.rspec', 'spec/spec_helper.rb');
    if (config || /\brspec/.test(manifests)) return { framework: 'rspec', why: config ? `Found ${config}` : 'The Gemfile lists rspec' };
    if (has('test/test_helper.rb', 'test') || /\bminitest\b/.test(manifests)) return { framework: 'minitest', why: 'Tests live in test/, the Minitest convention' };
  }
  if (ecosystem === 'python') {
    const config = has('pytest.ini', 'conftest.py', 'tests/conftest.py');
    if (config || /\[tool\.pytest|\[tool:pytest\]|\bpytest\b/.test(manifests)) return { framework: 'pytest', why: config ? `Found ${config}` : 'The project configuration names pytest' };
    if (has('manage.py')) return { framework: 'unittest', why: 'Django project without pytest: `manage.py test` runs unittest suites' };
  }
  return null;
}

/** Runner of each language's test files, for a repository that configures its tests in a subfolder. */
const RUNNER_BY_FILE: Array<[RegExp, TestFramework]> = [[/\.py$/, 'pytest'], [/_spec\.rb$/, 'rspec'], [/\.rb$/, 'minitest'], [/\.php$/, 'phpunit'], [/_test\.go$/, 'go-test'], [/\.(?:java|kt)$/, 'junit'], [/\.rs$/, 'cargo-test']];

/** The model as detected, or the usual runner for the test files that exist. */
export function withTestFiles(model: TestModel, testFiles: string[]): TestModel {
  if (model.frameworks.length > 0) return model;
  const counts = new Map<TestFramework, number>();
  for (const f of testFiles) {
    const runner = RUNNER_BY_FILE.find(([re]) => re.test(f))?.[1];
    if (runner) counts.set(runner, (counts.get(runner) ?? 0) + 1);
  }
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  if (!top) return model;
  return { frameworks: [top[0]], evidence: { framework: top[0], confidence: 0.6, evidence: [`${top[1]} test file(s) are named the way ${top[0]} expects`], executionModel: 'unknown' } };
}

/** Detect the runners of a repository; an application's own language comes before its asset tests. */
export function detectTestModel(repoPath: string, js: { scripts: Record<string, string>; devDependencies: Record<string, string>; configFiles: string[] },
  native: { ecosystem?: string; manifests: string }): TestModel {
  const base = detectTestExecutionModel(repoPath, js.scripts, js.devDependencies, js.configFiles);
  const own = nativeRunner(repoPath, native.ecosystem, native.manifests);
  if (!own) return base;
  return {
    frameworks: [...new Set([own.framework, ...base.frameworks])],
    evidence: { framework: own.framework, confidence: 0.9, evidence: [own.why, ...(base.frameworks.some((f) => f !== own.framework) ? base.evidence.evidence : [])], executionModel: 'cli_runner' },
  };
}

/**
 * Detect repository-level test execution model with confidence and evidence.
 * Inspects package.json scripts, configs, test runner CLIs, dependencies, and directory conventions.
 */
function detectTestExecutionModel(
  repoPath: string,
  scripts: Record<string, string>,
  devDeps: Record<string, string>,
  configFiles: string[],
): { frameworks: TestFramework[]; evidence: TestFrameworkEvidence } {
  const allScripts = Object.entries(scripts).map(([k, v]) => `${k}: ${v}`.toLowerCase());
  const devDepKeys = Object.keys(devDeps).map((k) => k.toLowerCase());
  const configNames = configFiles.map((f) => path.basename(f).toLowerCase());

  const evidenceList: string[] = [];
  let detectedFramework: TestFramework = 'unknown';
  let confidence = 0.5;
  let executionModel: TestFrameworkEvidence['executionModel'] = 'unknown';

  // 1. Check package.json scripts (strongest direct evidence of execution model)
  const testScript = scripts['test'] ?? scripts['test:unit'] ?? scripts['test:all'] ?? '';
  const testScriptLower = testScript.toLowerCase();

  if (testScriptLower.includes('mocha') || allScripts.some((s) => s.includes('mocha '))) {
    detectedFramework = 'mocha';
    confidence = 0.95;
    executionModel = 'cli_runner';
    evidenceList.push(`Test script invokes Mocha CLI: "${testScript || 'mocha'}"`);
  } else if (testScriptLower.includes('vitest') || allScripts.some((s) => s.includes('vitest'))) {
    detectedFramework = 'vitest';
    confidence = 0.95;
    executionModel = 'cli_runner';
    evidenceList.push(`Test script invokes Vitest CLI: "${testScript}"`);
  } else if (testScriptLower.includes('jest') || allScripts.some((s) => s.includes('jest'))) {
    detectedFramework = 'jest';
    confidence = 0.95;
    executionModel = 'cli_runner';
    evidenceList.push(`Test script invokes Jest CLI: "${testScript}"`);
  } else if (testScriptLower.includes('node --test') || testScriptLower.includes('node test/')) {
    detectedFramework = 'node-test';
    confidence = 0.95;
    executionModel = 'builtin_runner';
    evidenceList.push(`Test script invokes Node built-in test runner: "${testScript}"`);
  } else if (testScriptLower.includes('pytest')) {
    detectedFramework = 'pytest';
    confidence = 0.95;
    executionModel = 'cli_runner';
    evidenceList.push(`Test script invokes pytest: "${testScript}"`);
  } else if (testScriptLower.includes('tools/test.py') || allScripts.some((s) => s.includes('tools/test.py'))) {
    detectedFramework = 'node-test';
    confidence = 0.95;
    executionModel = 'custom_script';
    evidenceList.push(`Test script invokes Node test harness runner: "${testScript}"`);
  }

  // 2. Check repository directory & harness conventions
  if (confidence < 0.9) {
    const hasParallel = fs.existsSync(path.join(repoPath, 'test', 'parallel'));
    const hasSequential = fs.existsSync(path.join(repoPath, 'test', 'sequential'));
    const hasTestPy = fs.existsSync(path.join(repoPath, 'tools', 'test.py'));
    const hasNodeGyp = fs.existsSync(path.join(repoPath, 'node.gyp'));

    if ((hasParallel || hasSequential) && (hasTestPy || hasNodeGyp)) {
      detectedFramework = 'node-test';
      confidence = 0.95;
      executionModel = 'builtin_runner';
      evidenceList.push('Repository organizes test suites in test/parallel and test/sequential run via Node core test harness');
    } else if (hasParallel || hasSequential) {
      detectedFramework = 'node-test';
      confidence = 0.9;
      executionModel = 'builtin_runner';
      evidenceList.push('Found Node test runner directory conventions (test/parallel, test/sequential)');
    } else if (fs.existsSync(path.join(repoPath, 'conftest.py')) || fs.existsSync(path.join(repoPath, 'tests', 'conftest.py'))) {
      detectedFramework = 'pytest';
      confidence = 0.9;
      executionModel = 'cli_runner';
      evidenceList.push('Found pytest configuration fixture (conftest.py)');
    }
  }

  // 3. Check config files if not already high confidence
  if (confidence < 0.9) {
    if (configNames.some((n) => n.startsWith('.mocharc') || n === 'mocha.opts')) {
      detectedFramework = 'mocha';
      confidence = 0.9;
      executionModel = 'cli_runner';
      evidenceList.push('Found Mocha configuration file (.mocharc)');
    } else if (configNames.some((n) => n.startsWith('vitest.config'))) {
      detectedFramework = 'vitest';
      confidence = 0.9;
      executionModel = 'cli_runner';
      evidenceList.push('Found Vitest configuration file (vitest.config)');
    } else if (configNames.some((n) => n.startsWith('jest.config'))) {
      detectedFramework = 'jest';
      confidence = 0.9;
      executionModel = 'cli_runner';
      evidenceList.push('Found Jest configuration file (jest.config)');
    } else if (configNames.some((n) => n === 'pytest.ini' || n === 'setup.cfg')) {
      detectedFramework = 'pytest';
      confidence = 0.85;
      executionModel = 'cli_runner';
      evidenceList.push('Found Pytest configuration file');
    } else if (configNames.some((n) => n === 'cargo.toml')) {
      detectedFramework = 'cargo-test';
      confidence = 0.85;
      executionModel = 'builtin_runner';
      evidenceList.push('Rust repository using standard cargo test');
    } else if (configNames.some((n) => n === 'pom.xml' || n.startsWith('build.gradle'))) {
      detectedFramework = 'junit';
      confidence = 0.8;
      executionModel = 'builtin_runner';
      evidenceList.push('Java/Kotlin repository built with Maven or Gradle, whose standard test runner is JUnit');
    } else if (configNames.some((n) => n === 'go.mod')) {
      detectedFramework = 'go-test';
      confidence = 0.85;
      executionModel = 'builtin_runner';
      evidenceList.push('Go repository using standard go test');
    }
  }

  // 4. Fallback to installed devDependencies
  if (confidence < 0.8) {
    if (devDepKeys.includes('mocha') || devDepKeys.includes('@types/mocha')) {
      detectedFramework = 'mocha';
      confidence = 0.75;
      executionModel = 'cli_runner';
      evidenceList.push('Mocha installed in devDependencies');
    } else if (devDepKeys.includes('vitest')) {
      detectedFramework = 'vitest';
      confidence = 0.75;
      executionModel = 'cli_runner';
      evidenceList.push('Vitest installed in devDependencies');
    } else if (devDepKeys.includes('jest') || devDepKeys.some((k) => k.startsWith('@jest/'))) {
      detectedFramework = 'jest';
      confidence = 0.75;
      executionModel = 'cli_runner';
      evidenceList.push('Jest installed in devDependencies');
    }
  }

  // 5. Fallback to Makefile targets if present
  if (confidence < 0.7) {
    const makefile = readFileSafe(path.join(repoPath, 'Makefile')) || readFileSafe(path.join(repoPath, 'BSDmakefile'));
    if (makefile) {
      if (makefile.includes('tools/test.py') || makefile.includes('node --test')) {
        detectedFramework = 'node-test';
        confidence = 0.85;
        executionModel = 'custom_script';
        evidenceList.push('Makefile defines test targets invoking Node test harness');
      } else if (makefile.includes('mocha')) {
        detectedFramework = 'mocha';
        confidence = 0.8;
        executionModel = 'cli_runner';
        evidenceList.push('Makefile defines test targets invoking Mocha');
      } else if (makefile.includes('pytest')) {
        detectedFramework = 'pytest';
        confidence = 0.8;
        executionModel = 'cli_runner';
        evidenceList.push('Makefile defines test targets invoking pytest');
      }
    }
  }

  if (evidenceList.length === 0) {
    evidenceList.push('No explicit test runner script or configuration detected');
  }

  const frameworks: TestFramework[] = detectedFramework !== 'unknown' ? [detectedFramework] : [];

  return {
    frameworks,
    evidence: {
      framework: detectedFramework,
      confidence,
      evidence: evidenceList,
      executionModel,
    },
  };
}
