import { balanced, stripCommentsAndStrings } from '../complexity/source.js';
import { LIMITS, type LanguageId } from '../execution/languages.js';

/**
 * Checks an AI-generated alternative before it is ever shown as a candidate. These are cheap static
 * checks (it is never compiled or run here): the same language, the same entry point and input
 * convention, balanced brackets, a real change, and no system or network APIs the original does not
 * use. Execution later happens only in the isolated provider, and only when the user asks for it.
 */

const READS_STDIN: Record<LanguageId, RegExp> = {
  cpp: /\b(cin|scanf|getline|getchar|fgets|fread|gets)\b/,
  python: /\b(input\s*\(|sys\.stdin|fileinput|open\s*\(\s*0)/,
  java: /\b(Scanner|BufferedReader|System\.in|DataInputStream|StreamTokenizer)\b/,
  javascript: /\b(process\.stdin|readline|require\(\s*['"]fs['"]\s*\)|readFileSync)\b/,
};

/** APIs that reach outside the program: processes, network, files other than stdin. */
const SYSTEM_APIS: Record<LanguageId, RegExp> = {
  cpp: /\b(system|popen|fork|exec[lv]p?e?|socket|connect|fopen|ofstream|remove|unlink)\s*\(/,
  python: /\b(import\s+(os|subprocess|socket|shutil|requests|urllib|http)|from\s+(os|subprocess|socket|shutil|requests|urllib|http)\b|__import__|eval\s*\(|exec\s*\(|open\s*\((?!\s*0))/,
  java: /\b(Runtime\.getRuntime|ProcessBuilder|java\.net\.|Socket\b|FileWriter|FileOutputStream|Files\.(write|delete))/,
  javascript: /\b(child_process|require\(\s*['"](net|http|https|dgram|child_process)['"]\s*\)|eval\s*\(|new\s+Function\s*\(|fetch\s*\(|writeFileSync|unlinkSync)/,
};

const NOT_THIS_LANGUAGE: Record<LanguageId, RegExp> = {
  cpp: /^\s*(def |import java|public class |console\.log)/m,
  python: /^\s*(#include|public (static )?class |int main\s*\(|function \w+\s*\()/m,
  java: /^\s*(#include|def |function \w+\s*\(|console\.log)/m,
  javascript: /^\s*(#include|def |public (static )?class |int main\s*\()/m,
};

const squashAll = (s: string) => s.replace(/\s+/g, '');

export interface CandidateCheck {
  passed: boolean;
  problems: string[];
}

export function checkCandidate(language: LanguageId, original: string, candidate: string): CandidateCheck {
  const problems: string[] = [];
  if (!candidate.trim()) return { passed: false, problems: ['The alternative is empty.'] };
  if (Buffer.byteLength(candidate, 'utf8') > LIMITS.codeBytes) problems.push('The alternative is larger than 64 KB.');
  if (squashAll(candidate) === squashAll(original)) problems.push('The alternative is the same as the original apart from whitespace.');
  if (NOT_THIS_LANGUAGE[language].test(candidate)) problems.push('The alternative does not look like the same language as the original.');

  const family = language === 'python' ? 'python' : 'c';
  const code = stripCommentsAndStrings(candidate, family);
  const orig = stripCommentsAndStrings(original, family);
  if (family === 'c' && !balanced(code)) problems.push('The alternative has unbalanced brackets.');

  if (language === 'cpp' && /\bmain\s*\(/.test(orig) && !/\bmain\s*\(/.test(code)) problems.push('The alternative has no main function, which the original has.');
  if (language === 'java') {
    const cls = /\bpublic\s+class\s+(\w+)/.exec(orig)?.[1] ?? /\bclass\s+(Main)\b/.exec(orig)?.[1];
    if (cls && !new RegExp(`\\bclass\\s+${cls}\\b`).test(code)) problems.push(`The alternative renames or removes the class ${cls}, which the runner needs.`);
    if (/static\s+void\s+main\s*\(/.test(orig) && !/static\s+void\s+main\s*\(/.test(code)) problems.push('The alternative has no main method, which the original has.');
  }
  if (READS_STDIN[language].test(original) && !READS_STDIN[language].test(candidate)) {
    problems.push('The original reads standard input but the alternative does not, so it would not accept the same input.');
  }
  // checked on the raw text: module names such as 'child_process' sit inside string literals
  if (SYSTEM_APIS[language].test(candidate) && !SYSTEM_APIS[language].test(original)) {
    problems.push('The alternative uses system, file or network APIs that the original does not.');
  }
  return { passed: problems.length === 0, problems };
}
