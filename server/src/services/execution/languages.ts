/** The V1 language allowlist. Judge0 language ids are those of a standard Judge0 CE deployment. */
export const LANGUAGES = {
  cpp: { label: 'C++', judge0Id: 54, runtime: 'GCC 9.2.0' },
  python: { label: 'Python', judge0Id: 71, runtime: 'Python 3.8.1' },
  java: { label: 'Java', judge0Id: 62, runtime: 'OpenJDK 13.0.1' },
  javascript: { label: 'JavaScript', judge0Id: 63, runtime: 'Node.js 12.14.0' },
} as const;

export type LanguageId = keyof typeof LANGUAGES;
export const LANGUAGE_IDS = Object.keys(LANGUAGES) as [LanguageId, ...LanguageId[]];

export const LIMITS = {
  codeBytes: 64 * 1024,
  stdinBytes: 16 * 1024,
  outputBytes: 64 * 1024,
  cpuTimeSeconds: 5,
  wallTimeSeconds: 10,
  memoryKb: 256_000,
} as const;
