// The code and analysis shown in the page's product pictures. Everything here is a worked example
// for the landing page, labelled as a sample where it appears: no figure is a measurement, and no
// runtime or memory number is shown, because those only exist once real code has run.

/** A highlighted token: k keyword, f function or type name, n number or literal, c comment. */
export type Token = string | readonly ['k' | 'f' | 'n' | 'c', string];
export type CodeLine = { n: number; tokens: readonly Token[]; mark?: boolean };

const line = (n: number, tokens: readonly Token[], mark = false): CodeLine => ({ n, tokens, mark });

/** Brute-force two sum in C++ (2-space indent, so a phone shows whole lines): the hero and the tour. */
export const twoSumCpp: readonly CodeLine[] = [
  line(1, [['f', 'vector'], '<', ['k', 'int'], '> ', ['f', 'twoSum'], '(']),
  line(2, ['    ', ['k', 'const'], ' ', ['f', 'vector'], '<', ['k', 'int'], '>& nums,']),
  line(3, ['    ', ['k', 'int'], ' target) {']),
  line(4, ['  ', ['k', 'int'], ' n = nums.', ['f', 'size'], '();']),
  line(5, ['  ', ['k', 'for'], ' (', ['k', 'int'], ' i = ', ['n', '0'], '; i < n; i++)']),
  line(6, ['    ', ['k', 'for'], ' (', ['k', 'int'], ' j = i + ', ['n', '1'], '; j < n; j++)'], true),
  line(7, ['      ', ['k', 'if'], ' (nums[i] + nums[j] == target)']),
  line(8, ['        ', ['k', 'return'], ' {i, j};']),
  line(9, ['  ', ['k', 'return'], ' {};']),
  line(10, ['}']),
];

/** Linear search in Python: the steps and the sample report. */
export const findIndexPy: readonly CodeLine[] = [
  line(1, [['k', 'def'], ' ', ['f', 'find_index'], '(nums, target):']),
  line(2, ['    ', ['k', 'for'], ' i ', ['k', 'in'], ' ', ['f', 'range'], '(', ['f', 'len'], '(nums)):'], true),
  line(3, ['        ', ['k', 'if'], ' nums[i] == target:']),
  line(4, ['            ', ['k', 'return'], ' i']),
  line(5, ['    ', ['k', 'return'], ' ', ['n', '-1']]),
  line(6, []),
  line(7, ['nums = [', ['n', '4'], ', ', ['n', '8'], ', ', ['n', '15'], ', ', ['n', '16'], ', ', ['n', '23'], ', ', ['n', '42'], ']']),
  line(8, [['f', 'print'], '(', ['f', 'find_index'], '(nums, ', ['n', '16'], '))']),
];

/** The sample report for findIndexPy. Overall = the mean of the four categories, rounded to one place. */
export const sampleReport = {
  file: 'find_index.py',
  language: 'Python',
  overall: '7.8',
  categories: [
    { name: 'Efficiency', score: 8 },
    { name: 'Implementation', score: 8 },
    { name: 'Readability', score: 7 },
    { name: 'Maintainability', score: 8 },
  ],
  complexity: [
    { label: 'Time, worst case', value: 'O(n)', why: 'One pass over nums; the target may be last or absent.' },
    { label: 'Auxiliary space', value: 'O(1)', why: 'One index variable, whatever the length of nums.' },
  ],
  observations: [
    'Iterate with enumerate(nums) instead of range(len(nums)) to read each value directly.',
    'Returning -1 when the target is missing is a convention: state it in a docstring.',
    'For many lookups on the same list, build a dict of value to index once.',
  ],
  patterns: [
    { name: 'Hashing', when: 'Repeated lookups: O(1) average each after an O(n) build, O(n) space.' },
    { name: 'Binary search', when: 'Only when nums is sorted: O(log n) time per lookup.' },
  ],
  next: 'Solve two sum with a hash map, then compare the two reports.',
} as const;
