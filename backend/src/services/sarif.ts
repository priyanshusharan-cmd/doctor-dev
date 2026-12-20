import { createHash } from 'node:crypto';
import { SECURITY_CATEGORIES } from '../types';
import { HOMEPAGE, VERSION } from '../version';
import type { AnalysisResult, ConfigIssue, IssueCategory, IssueSeverity, TestGap } from '../types';

// SARIF 2.1.0 — the only version GitHub code scanning accepts. Uploading this file with
// github/codeql-action/upload-sarif shows every finding as an alert on the pull request.

type SarifLevel = 'error' | 'warning' | 'note';

interface RuleInfo { name: string; short: string; help: string }

const CONFIG_RULES: Record<IssueCategory, RuleInfo> = {
  environment:   { name: 'EnvironmentDrift', short: 'Environment variables used in code are missing from templates or docs', help: 'Document every variable the code reads in a committed .env.example.' },
  runtime:       { name: 'RuntimeMismatch', short: 'Runtime requirements are missing or inconsistent', help: 'Declare the runtime version (engines, .nvmrc) and keep CI on it.' },
  package:       { name: 'PackageMetadata', short: 'package.json metadata problem', help: 'Keep package scripts and metadata consistent with how the project runs.' },
  ports:         { name: 'PortMismatch', short: 'Ports disagree between code, Docker, and docs', help: 'Use one port, read from PORT, everywhere.' },
  docker:        { name: 'DockerHygiene', short: 'Dockerfile is non-deterministic or runs as root', help: 'Use lockfile installs, pinned bases, and a non-root USER.' },
  ci:            { name: 'CiGap', short: 'CI does not verify what the project needs', help: 'Run installs and tests in CI on the supported runtime.' },
  documentation: { name: 'DocumentationDrift', short: 'README setup instructions are missing or stale', help: 'Keep setup commands, ports, and variables in the README accurate.' },
  scripts:       { name: 'ScriptProblem', short: 'Package script problem', help: 'Make sure documented scripts exist and run.' },
  security:      { name: 'SecurityRisk', short: 'Secret exposure or exploitable configuration', help: 'Remove secrets from the repository, rotate them, and fix the exploitable pattern.' },
  dependencies:  { name: 'DependencyDrift', short: 'Imports and declared dependencies disagree', help: 'Declare every imported package in the package.json that ships it, and commit one lockfile.' },
  supply_chain:  { name: 'SupplyChainRisk', short: 'CI supply chain is exposed', help: 'Pin third-party actions to commit SHAs and give workflow tokens least privilege.' },
  tests:         { name: 'TestsNotRunning', short: 'Tests are committed but do not run', help: 'Remove .only and re-enable or delete skipped tests.' },
};

const GAP_RULES: Record<TestGap['category'], RuleInfo> = {
  no_test:                  { name: 'UntestedCode', short: 'Important code has no test evidence', help: 'Add tests that import this file and check its main behaviour.' },
  missing_error_test:       { name: 'UntestedErrorPath', short: 'Error paths are not tested', help: 'Add tests for the failure cases, not only the happy path.' },
  missing_edge_case:        { name: 'UntestedEdgeCase', short: 'Edge cases are not tested', help: 'Add tests for boundary and invalid inputs.' },
  missing_auth_test:        { name: 'UntestedAuthRejection', short: 'Authorization failures are not tested', help: 'Add tests that expect 401/403 for missing or invalid credentials.' },
  missing_integration_test: { name: 'UntestedIntegration', short: 'No integration test covers this path', help: 'Add an integration test that exercises the path end to end.' },
  partial_test:             { name: 'PartiallyTested', short: 'Tests reference this code only by name or path', help: 'Import the code in a test and assert on its behaviour.' },
};

const LEVEL: Record<IssueSeverity, SarifLevel> = { critical: 'error', high: 'error', medium: 'warning', low: 'note', info: 'note' };
const SECURITY_SEVERITY: Record<IssueSeverity, string> = { critical: '9.5', high: '7.5', medium: '5.0', low: '2.5', info: '0.0' };

const fingerprint = (...parts: string[]): string => createHash('sha256').update(parts.join('\u0000')).digest('hex').slice(0, 32);

function location(uri: string | undefined, line?: number): object[] {
  if (!uri) return [];
  return [{
    physicalLocation: {
      artifactLocation: { uri: uri.replace(/\\/g, '/'), uriBaseId: '%SRCROOT%' },
      region: { startLine: Math.max(1, line ?? 1) },
    },
  }];
}

/** Convert an analysis into a SARIF 2.1.0 log. */
export function toSarif(result: AnalysisResult): object {
  const fallbackFile = ['package.json', 'pyproject.toml', 'README.md'].find((f) => result.repositoryProfile.configFiles.includes(f));
  const rules = new Map<string, object>();
  const results: object[] = [];

  const addRule = (id: string, info: RuleInfo, security: boolean, severity: IssueSeverity): void => {
    if (rules.has(id)) return;
    rules.set(id, {
      id,
      name: info.name,
      shortDescription: { text: info.short },
      help: { text: info.help, markdown: info.help },
      helpUri: HOMEPAGE,
      properties: { tags: security ? ['security', 'doctor-dev'] : ['reliability', 'doctor-dev'], ...(security ? { 'security-severity': SECURITY_SEVERITY[severity] } : {}) },
    });
  };

  for (const i of result.configHealth.issues as ConfigIssue[]) {
    const id = `doctor-dev/${i.category}`;
    const security = SECURITY_CATEGORIES.has(i.category);
    addRule(id, CONFIG_RULES[i.category] ?? CONFIG_RULES.package, security, i.severity);
    results.push({
      ruleId: id,
      level: LEVEL[i.severity],
      message: { text: `${i.title.replace(/`/g, '')}. ${i.description} Fix: ${i.recommendedFix}`.replace(/`/g, "'") },
      locations: location(i.filePath ?? i.affectedFiles?.[0] ?? fallbackFile, i.line),
      partialFingerprints: { 'doctorDev/v1': fingerprint(id, i.title, i.filePath ?? '') },
      properties: { severity: i.severity, confidence: i.confidence, ...(security ? { 'security-severity': SECURITY_SEVERITY[i.severity] } : {}) },
    });
  }

  for (const g of result.testGaps) {
    const id = `doctor-dev/testing/${g.category}`;
    addRule(id, GAP_RULES[g.category], false, g.severity);
    results.push({
      ruleId: id,
      level: LEVEL[g.severity],
      message: { text: `${g.title}. ${g.reason}${g.recommendedTests.length ? ` Suggested tests: ${g.recommendedTests.slice(0, 3).join('; ')}.` : ''}` },
      locations: location(g.filePath, g.lineStart),
      partialFingerprints: { 'doctorDev/v1': fingerprint(id, g.title, g.filePath) },
      properties: { severity: g.severity, confidence: g.confidence },
    });
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'Doctor Dev', semanticVersion: VERSION, version: VERSION, informationUri: HOMEPAGE, rules: [...rules.values()] } },
      automationDetails: { id: 'doctor-dev/' },
      results,
      properties: {
        healthScore: result.healthScore.overall,
        grade: result.healthScore.grade,
        testing: result.healthScore.testing,
        configuration: result.healthScore.configuration,
        security: result.healthScore.security,
      },
    }],
  };
}
