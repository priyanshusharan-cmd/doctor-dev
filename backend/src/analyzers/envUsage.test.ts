import { afterEach, describe, expect, it } from 'vitest';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';
import { envReads } from './envUsage';
import { analyzeEnvVars, ENV_TEMPLATE_RE } from './envVars';

afterEach(cleanupFixtures);

const needs = (file: string, text: string): Record<string, string> => Object.fromEntries(envReads(file, text).map((r) => [r.name, r.need]));

describe('envReads', () => {
  it('tells required, optional, and defaulted reads apart in JavaScript', () => {
    expect(needs('a.ts', [
      'const a = process.env.PLAIN;', 'const b = parseInt(process.env.LIMIT, 10) || 200;', "const c = process.env['HOSTNAME_X'] ?? 'x';",
      'const d = process.env.PROXY ? 1 : 2;', "const e = process.env.FLAG === 'true';", 'if (process.env.SOCKET) listen();',
      'if (!process.env.MUST) throw new Error();', "process.env.WRITTEN = 'x';", 'const m = import.meta.env.MODE + import.meta.env.VITE_API;',
    ].join('\n'))).toEqual({ PLAIN: 'required', LIMIT: 'default', HOSTNAME_X: 'default', PROXY: 'optional', FLAG: 'optional', SOCKET: 'optional', MUST: 'required', VITE_API: 'required' });
  });

  it('reads the second argument of Python lookups, which the old pattern never saw', () => {
    expect(needs('settings.py', [
      'A = os.environ["A_KEY"]', 'B = os.environ.get("B_KEY", "x")', 'C = os.getenv("C_KEY", None)', 'D = os.environ.get("D_KEY")',
      'E = parse(\n    os.environ.get("E_KEY", "15 minutes")\n)', 'if "F_KEY" in os.environ:\n    F = os.environ["F_KEY"]', 'os.environ["G_KEY"] = "1"',
    ].join('\n'))).toEqual({ A_KEY: 'required', B_KEY: 'default', C_KEY: 'optional', D_KEY: 'optional', E_KEY: 'default', F_KEY: 'optional' });
  });

  it('understands django-environ only where it is imported', () => {
    expect(needs('settings.py', 'env = environ.Env()\nX = env("X_URL")\nY = env.bool("Y_FLAG", default=False)')).toEqual({ X_URL: 'required', Y_FLAG: 'default' });
    expect(needs('other.py', 'X = env("X_URL")')).toEqual({});
  });

  it('reads Ruby, PHP, Go, and Rust', () => {
    expect(needs('a.rb', "ENV['A1']\nENV['B1'] || 'x'\nENV.fetch('C1')\nENV.fetch('D1', 'x')\nENV.fetch('E1') { 'x' }\nENV['F1'] = 'x'\nENV.fetch('G1') if ENV.key?('G1')")).toEqual(
      { A1: 'optional', B1: 'default', C1: 'required', D1: 'default', E1: 'default', G1: 'optional' });
    expect(needs('config/app.php', "env('APP_NAME', 'x'); env('APP_KEY'); $this->env('NOT_READ');")).toEqual({ APP_NAME: 'default', APP_KEY: 'optional' });
    expect(needs('a.go', 'os.Getenv("GO_KEY")')).toEqual({ GO_KEY: 'optional' });
    expect(needs('a.rs', 'env::var("R1").expect("x"); env::var("R2").unwrap_or_default();')).toEqual({ R1: 'required', R2: 'default' });
  });
});

describe('analyzeEnvVars', () => {
  it('groups optional variables and the tail of a long list instead of reporting each one', async () => {
    const required = Array.from({ length: 9 }, (_, i) => `x${i} = os.environ["REQUIRED_${i}"]`).join('\n');
    const optional = Array.from({ length: 30 }, (_, i) => `y${i} = os.environ.get("OPTIONAL_${i}")`).join('\n');
    const repo = fixtureRepo({ 'settings.py': `${required}\n${optional}\nz = os.environ.get("WITH_DEFAULT", "1")\n` });
    const { issues, envVars } = await analyzeEnvVars(repo, ['settings.py']);
    expect(issues).toHaveLength(8);
    expect(issues.map((i) => i.title)).toEqual(expect.arrayContaining(['3 more environment variables are not documented', '30 optional environment variables are not documented']));
    expect(issues.at(-1)).toMatchObject({ severity: 'low' });
    expect(envVars.find((v) => v.name === 'WITH_DEFAULT')).toMatchObject({ hasDefault: true });
  });

  it('accepts templates with an environment in their name', async () => {
    for (const name of ['.env.example', 'app/.env.production.sample', 'example.env', 'env.example']) expect(ENV_TEMPLATE_RE.test(name)).toBe(true);
    for (const name of ['.env', '.env.production', 'environment.ts']) expect(ENV_TEMPLATE_RE.test(name)).toBe(false);
    const repo = fixtureRepo({ '.env.production.sample': 'REDIS_URL=\n', 'app.rb': "ENV.fetch('REDIS_URL')\n" });
    expect((await analyzeEnvVars(repo, ['app.rb'])).issues).toEqual([]);
  });
});
