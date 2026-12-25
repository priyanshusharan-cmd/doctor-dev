// Packs the CLI the way npm would publish it, installs the archive in an empty folder, and
// scans the demo repository with it. Catches files missing from the package, dependencies
// that are only declared for development, and a broken `doctor-dev` command.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dir = mkdtempSync(path.join(tmpdir(), 'dd-package-'));
const npm = (args, cwd) => execFileSync('npm', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

// The demo's problems are not this build's problems: no annotations or job summary for them
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GITHUB_')));

try {
  npm(['pack', '--silent', '--pack-destination', dir], path.join(root, 'backend'));
  const archive = readdirSync(dir).find((f) => f.endsWith('.tgz'));
  const files = execFileSync('tar', ['-tzf', path.join(dir, archive)], { encoding: 'utf8' }).trim().split('\n');
  const unwanted = files.filter((f) => /\.(?:map|test\.js|test\.d\.ts)$|\/\.env|\/src\//.test(f));
  if (unwanted.length > 0) throw new Error(`These files must not be published: ${unwanted.slice(0, 5).join(', ')}`);

  writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
  npm(['install', '--silent', '--no-audit', '--no-fund', '--ignore-scripts', path.join(dir, archive)], dir);
  const bin = path.join(dir, 'node_modules', '.bin', 'doctor-dev');
  const version = execFileSync(bin, ['--version'], { encoding: 'utf8' }).trim();
  const scan = JSON.parse(execFileSync(bin, [path.join(root, 'demo-repository'), '--format', 'json', '--quiet'], { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 }));
  if (scan.healthScore?.grade !== 'F') throw new Error(`The demo repository should score F, got ${scan.healthScore?.grade}`);
  process.stdout.write(`Package works: ${archive}, ${files.length} files, ${version}, demo grade ${scan.healthScore.grade}\n`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
