import path from 'node:path';
import picomatch from 'picomatch';
import { z } from 'zod';
import { readFileSafe } from '../utils/security';
import type { AppliedConfig, ConfigIssue, DoctorDevConfig, RepositoryProfile, TestGap } from '../types';

// `.doctordev.json`, after knip.json and .eslintrc: ignore folders such as a deliberately
// broken demo, switch off checks a team has decided against, and set CI defaults.

export const CONFIG_FILES = ['.doctordev.json', 'doctordev.json', '.doctordev.config.json'];

const schema = z.object({
  ignore: z.array(z.string().min(1).max(300)).max(200).optional(),
  disable: z.array(z.string().min(1).max(100)).max(100).optional(),
  failUnder: z.number().min(0).max(100).optional(),
  failOn: z.enum(['critical', 'high', 'medium', 'low']).optional(),
  vulnerabilities: z.boolean().optional(),
}).strict();

export interface LoadedConfig {
  file: string;
  config: DoctorDevConfig;
}

/** Read and validate the repository's config file. Throws a readable error when it is invalid. */
export function loadConfig(repoPath: string): LoadedConfig | null {
  for (const file of CONFIG_FILES) {
    const text = readFileSafe(path.join(repoPath, file), 200_000);
    if (text === null) continue;
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`${file} is not valid JSON`);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new Error(`${file}: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'root'} ${i.message}`).join('; ')}`);
    }
    return { file, config: parsed.data };
  }
  return null;
}

export interface ConfigFilter {
  isIgnored(file: string | undefined): boolean;
  /** Remove ignored files from every file list of the profile. */
  filterProfile(profile: RepositoryProfile): void;
  keepIssue(issue: ConfigIssue): boolean;
  keepGap(gap: TestGap): boolean;
  applied(suppressed: number): AppliedConfig;
}

/** Matchers for one config; with no config, nothing is ignored or disabled. */
export function createFilter(loaded: LoadedConfig | null): ConfigFilter {
  const ignore = loaded?.config.ignore ?? [];
  const disable = new Set(loaded?.config.disable ?? []);
  const match = ignore.length > 0 ? picomatch(ignore, { dot: true }) : null;
  const isIgnored = (file: string | undefined): boolean => Boolean(file && match?.(file.replace(/\\/g, '/')));
  const filter = (list: string[] | undefined): string[] | undefined => list?.filter((f) => !isIgnored(f));

  return {
    isIgnored,
    filterProfile(profile) {
      if (!match) return;
      profile.sourceFiles = filter(profile.sourceFiles)!;
      profile.testFiles = filter(profile.testFiles)!;
      profile.configFiles = filter(profile.configFiles)!;
      profile.fixtureFiles = filter(profile.fixtureFiles);
      profile.helperFiles = filter(profile.helperFiles);
      profile.benchmarkFiles = filter(profile.benchmarkFiles);
    },
    keepIssue: (i) => !disable.has(i.category) && !isIgnored(i.filePath)
      && !(i.affectedFiles && i.affectedFiles.length > 0 && i.affectedFiles.every((f) => isIgnored(f))),
    keepGap: (g) => !disable.has('testing') && !disable.has(`testing/${g.category}`) && !isIgnored(g.filePath),
    applied: (suppressed) => ({ file: loaded?.file ?? '', ignore, disable: [...disable], suppressed }),
  };
}
