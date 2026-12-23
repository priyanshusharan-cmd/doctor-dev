import { issue } from './issue';
import type { ConfigIssue } from '../types';

// Further GitHub Actions exposures, after zizmor's `artipacked`, `secrets-inherit`,
// `insecure-commands`, and `self-hosted-runner` audits.

type Yaml = Record<string, unknown>;
const asObject = (v: unknown): Yaml => (v && typeof v === 'object' && !Array.isArray(v) ? v as Yaml : {});

function lineOf(content: string, re: RegExp): number | undefined {
  const index = content.split('\n').findIndex((l) => re.test(l));
  return index >= 0 ? index + 1 : undefined;
}

/** Audit one parsed workflow for exposures beyond injection, permissions, and pinning. */
export function auditExposure(file: string, content: string, doc: Yaml, triggers: string[]): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const jobs = Object.entries(asObject(doc.jobs)).map(([id, job]) => ({ id, job: asObject(job) }));
  const fromForks = triggers.filter((t) => ['pull_request', 'pull_request_target', 'issue_comment'].includes(t));

  for (const { id, job } of jobs) {
    const steps = Array.isArray(job.steps) ? job.steps.map(asObject) : [];

    // The checkout leaves the job's token in .git/config; uploading the workspace publishes it
    const checkout = steps.findIndex((s) => /^actions\/checkout@/.test(String(s.uses ?? '')) && String(asObject(s.with)['persist-credentials'] ?? 'true') !== 'false');
    const upload = steps.findIndex((s, i) => i > checkout && /^actions\/upload-artifact@/.test(String(s.uses ?? ''))
      && String(asObject(s.with).path ?? '').split('\n').some((p) => /^(?:\.\/?|\$\{\{\s*github\.workspace\s*\}\}\/?)$/.test(p.trim())));
    if (checkout >= 0 && upload > checkout) {
      issues.push(issue(
        'high', 0.75, 'supply_chain',
        `${file} uploads the whole workspace, including the checkout's token`,
        `Job \`${id}\` checks out the repository with saved credentials and then uploads \`.\` as an artifact. The upload can include \`.git/config\`, which holds a GitHub token that anyone able to download the artifact can use while the job runs.`,
        'Set `persist-credentials: false` on the checkout step, and upload only the build output.',
        { filePath: file, line: lineOf(content, /upload-artifact@/), evidence: [`${file}: job ${id} runs checkout, then upload-artifact with path "."`],
          fix: { label: 'Do not keep the token on disk', language: 'yaml', path: file, content: '- uses: actions/checkout@<sha>\n  with:\n    persist-credentials: false' },
          whyUncertain: 'Recent versions of upload-artifact skip hidden files by default, and checkout v6 stores the token outside the workspace.' },
      ));
    }

    // Any fork can run code on a machine that outlives the job
    const runner = JSON.stringify(job['runs-on'] ?? '');
    if (fromForks.length > 0 && /self-hosted/.test(runner)) {
      issues.push(issue(
        'high', 0.6, 'supply_chain',
        `${file} runs pull requests on a self-hosted runner`,
        `Job \`${id}\` is triggered by \`${fromForks[0]}\` and runs on a self-hosted machine. On a public repository, a pull request from any fork can run its own code there and leave something behind for the next job.`,
        'Use GitHub-hosted runners for pull requests, or ephemeral self-hosted runners that are destroyed after each job.',
        { filePath: file, line: lineOf(content, /self-hosted/), evidence: [`${file}: job ${id} runs-on self-hosted, on: ${fromForks.join(', ')}`], whyUncertain: 'Not a risk in a private repository whose contributors are all trusted.' },
      ));
    }

    // A third party's reusable workflow receives every secret, not the ones it needs
    const uses = String(job.uses ?? '');
    if (job.secrets === 'inherit' && uses && !uses.startsWith('./')) {
      issues.push(issue(
        'medium', 0.7, 'supply_chain',
        `${file} passes every secret to \`${uses.split('@')[0]}\``,
        `Job \`${id}\` calls a reusable workflow from another repository with \`secrets: inherit\`, so it can read every secret this repository has.`,
        'List only the secrets that workflow needs under `secrets:`.',
        { filePath: file, line: lineOf(content, /secrets:\s*inherit/), evidence: [`${file}: job ${id} uses ${uses} with secrets: inherit`], whyUncertain: 'Lower risk when the other repository belongs to the same organization.' },
      ));
    }

    for (const step of steps) {
      const piped = String(step.run ?? '').match(/\b(?:curl|wget)\b[^\n|]{0,400}\|\s*(?:sudo\s+(?:-\S+\s+)*)?(?:ba|z|da)?sh\b/);
      if (!piped) continue;
      issues.push(issue(
        'low', 0.6, 'supply_chain',
        `${file} pipes a downloaded script straight into a shell`,
        `Job \`${id}\` runs whatever the server returns at that moment, with the job's token and secrets in reach. There is no version and no checksum to notice a change.`,
        'Pin a released version and verify its checksum before running it, or use an action pinned to a commit SHA.',
        { filePath: file, line: lineOf(content, /\b(?:curl|wget)\b.{0,400}\|/), evidence: [`${file}: ${piped[0].slice(0, 100)}`] },
      ));
      break;
    }
  }

  if (/ACTIONS_ALLOW_UNSECURE_COMMANDS['"]?\s*:\s*['"]?true/i.test(content)) {
    issues.push(issue(
      'high', 0.85, 'supply_chain',
      `${file} turns the removed \`set-env\` and \`add-path\` commands back on`,
      '`ACTIONS_ALLOW_UNSECURE_COMMANDS` lets any text a step prints set environment variables, so printing untrusted input is enough to run code in later steps.',
      'Remove the variable and write to `$GITHUB_ENV` and `$GITHUB_PATH` instead.',
      { filePath: file, line: lineOf(content, /ACTIONS_ALLOW_UNSECURE_COMMANDS/), evidence: [`${file}: ACTIONS_ALLOW_UNSECURE_COMMANDS: true`] },
    ));
  }
  return issues;
}
