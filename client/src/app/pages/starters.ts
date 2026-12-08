import type { LanguageId } from '../types';

// The code a new editor starts with: a complete program that reads one number and prints its double,
// so Run has something real to execute. Nothing here is a result; it is only starting code.
export const STARTERS: Record<LanguageId, string> = {
  cpp: `#include <iostream>
using namespace std;

int main() {
    // Read from standard input, write to standard output.
    long long n;
    if (!(cin >> n)) return 0;
    cout << n * 2 << "\\n";
    return 0;
}
`,
  python: `import sys


def main():
    # Read from standard input, write to standard output.
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    print(n * 2)


main()
`,
  java: `import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        // Read from standard input, write to standard output.
        Scanner in = new Scanner(System.in);
        if (!in.hasNextLong()) return;
        long n = in.nextLong();
        System.out.println(n * 2);
    }
}
`,
  javascript: `const input = require('fs').readFileSync(0, 'utf8').trim();

// Read from standard input, write to standard output.
if (input) {
  const n = Number(input.split(/\\s+/)[0]);
  console.log(n * 2);
}
`,
};
