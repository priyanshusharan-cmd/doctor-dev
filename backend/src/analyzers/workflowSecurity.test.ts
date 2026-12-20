import { afterEach, describe, expect, it } from 'vitest';
import { analyzeWorkflows } from './workflowSecurity';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';

afterEach(cleanupFixtures);

const SHA = 'b4ffde65f46336ab88eb53be808477a3936bae11';

async function audit(files: Record<string, string>, hasDependencies = true) {
  return analyzeWorkflows(fixtureRepo(files), hasDependencies);
}

describe('workflow security', () => {
  it('flags untrusted event fields expanded inside run scripts, but not when passed through env', async () => {
    const { issues } = await audit({
      '.github/workflows/triage.yml': [
        'on: issues',
        'permissions: { contents: read }',
        'jobs:',
        '  triage:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: echo "${{ github.event.issue.title }}"',
        '      - env:',
        '          TITLE: ${{ github.event.issue.title }}',
        '        run: echo "$TITLE"',
      ].join('\n'),
    });
    const injections = issues.filter((i) => i.title.startsWith('Script injection'));
    expect(injections).toHaveLength(1);
    expect(injections[0]).toMatchObject({ severity: 'high', category: 'security', line: 7 });
  });

  it('flags pull_request_target workflows that check out the pull request head', async () => {
    const { issues } = await audit({
      '.github/workflows/pr.yml': [
        'on: pull_request_target',
        'permissions: read-all',
        'jobs:',
        '  build:',
        '    steps:',
        `      - uses: actions/checkout@${SHA}`,
        '        with:',
        '          ref: ${{ github.event.pull_request.head.sha }}',
        '      - run: npm test',
      ].join('\n'),
    });
    expect(issues.filter((i) => i.severity !== 'info').map((i) => i.severity)).toEqual(['critical']);
  });

  it('separates moving branches from tags and accepts SHAs and first-party actions', async () => {
    const { issues, report } = await audit({
      '.github/workflows/ci.yml': [
        'on: push',
        'permissions: { contents: read }',
        'jobs:',
        '  ci:',
        '    steps:',
        '      - uses: actions/checkout@v4',
        '      - uses: github/codeql-action/upload-sarif@v3',
        '      - uses: some-org/branch-action@main',
        '      - uses: some-org/tag-action@v2',
        `      - uses: some-org/pinned-action@${SHA} # v1`,
        '      - uses: ./.github/actions/local',
      ].join('\n'),
      '.github/dependabot.yml': 'version: 2',
    });
    expect(report).toMatchObject({ thirdPartyActions: 3, pinnedActions: 1, workflowsWithPermissions: 1, hasDependencyUpdateTool: true });
    expect(issues.map((i) => [i.severity, i.title])).toEqual([
      ['medium', '1 third-party action(s) run from a moving branch'],
      ['low', '1 third-party action(s) are not pinned to a commit SHA'],
    ]);
  });

  it('flags write-all tokens, missing permissions, and missing dependency updates', async () => {
    const { issues } = await audit({
      '.github/workflows/release.yml': 'on: push\npermissions: write-all\njobs:\n  r:\n    steps:\n      - run: echo hi\n',
      '.github/workflows/ci.yml': 'on: push\njobs:\n  t:\n    steps:\n      - run: npm test\n',
    });
    expect(issues.map((i) => [i.severity, i.category])).toEqual([
      ['high', 'supply_chain'],
      ['low', 'supply_chain'],
      ['info', 'supply_chain'],
    ]);
  });

  it('reports nothing for a repository without workflows', async () => {
    const { issues, report } = await audit({ 'package.json': '{}' });
    expect(issues).toEqual([]);
    expect(report.workflows).toEqual([]);
  });
});
