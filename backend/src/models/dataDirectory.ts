import path from 'node:path';

/**
 * Folder that keeps finished analyses, or null to keep them in memory only.
 *
 * On your own computer they are saved in `.doctor-dev/`. A deployment is shared by its
 * visitors, and the privacy policy promises them that results are gone after a restart,
 * so there nothing is written unless DOCTOR_DEV_DATA_DIR asks for it.
 */
export function dataDirectory(env: NodeJS.ProcessEnv, projectRoot: string): string | null {
  const configured = env.DOCTOR_DEV_DATA_DIR?.trim();
  if (configured) return configured === 'off' ? null : path.resolve(projectRoot, configured);
  return env.NODE_ENV === 'production' ? null : path.join(projectRoot, '.doctor-dev');
}
