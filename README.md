<div align="center">

<img src="client/public/favicon.svg" alt="CodeLens logo" width="72" height="72">

# CodeLens

**Your code deserves a second read.**

Run a C++, Python, Java or JavaScript solution, see its worst-case time and space complexity with
the lines that cause it, and get a review of patterns and fixes. Built for DSA practice, contest
problems and interview prep.

![React 19](https://img.shields.io/badge/React-19-3557D5?style=flat-square&logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-3557D5?style=flat-square&logo=vite&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3557D5?style=flat-square&logo=typescript&logoColor=white)
![Express 5](https://img.shields.io/badge/Express-5-172238?style=flat-square&logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose_9-16856B?style=flat-square&logo=mongodb&logoColor=white)
![Tests](https://img.shields.io/badge/tests-321_server_%2B_18_integration_%2B_26_client-16856B?style=flat-square)
![CI](https://github.com/kanishk3114S/CodeLens/actions/workflows/ci.yml/badge.svg)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/landing-dark.png">
  <img alt="The CodeLens landing page: the headline 'Your code deserves a second read.' beside a sample two-sum analysis showing O(n²) time and O(1) space" src="docs/screenshots/landing-light.png" width="900">
</picture>

</div>

---

## Contents

- [What it does](#what-it-does)
- [Screenshots](#screenshots)
- [How it works](#how-it-works)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Scripts](#scripts)
- [API](#api)
- [Security](#security)
- [Project status](#project-status)
- [Deploying](#deploying)
  - [On Render, as one service](#on-render-as-one-service)
  - [With Docker Compose](#with-docker-compose)

## What it does

| | |
|---|---|
| **Run** | Sends your code and stdin to a sandboxed [Judge0](https://judge0.com) instance. Returns output, errors, time and memory, capped at 5 s CPU and 256 MB, with no network. |
| **Measure** | A deterministic analyzer reads the code's **syntax tree** (tree-sitter): loops (sequential vs nested, halving), recursion and data structures to estimate **worst-case time and auxiliary space**. It names the bottleneck lines, lists what allocates memory and gives a confidence level. Shapes it cannot model honestly come back as *Inconclusive*, never a guess. It never runs your code. |
| **Review** | An optional AI review of the **whole program** reports code-quality issues, patterns used and ones that could apply, and optimizations (what, where, why, the change, trade-offs). Every line reference and quote is checked against your code. The model can question the Big-O, but it cannot change it. |
| **Score** | A fixed, explainable rubric (efficiency 35%, implementation 25%, readability 20%, maintainability 20%) turns the evidence into a score out of 10. Every point lost is listed with its source. Without enough evidence it says *Score unavailable*. |
| **Keep** | Tick **Save to history** and a session (code, input and the full report) is stored privately to your account. You can reopen it later, search it by title and filter it by date and language. With the box unticked, your code is not stored. |
| **Share & export** | **Copy report** or **Download .md** gives the report as Markdown; **Print** lays out every section on paper (or as a PDF). From History you can turn on a **read-only link** for one saved session: anyone with it sees the code, input and saved results at `/share/…`, without signing in and without your name or email. A new link replaces the old one, and **Stop sharing** turns it off at once. |
| **Understand** | A guided, function-by-function explanation of your code at three depths (beginner, standard, technical), with an overview, a walkthrough, the data structures and algorithms. Every line reference is checked against your file and clicking it marks those lines in the editor. It is labelled a static explanation, never a trace of a real run; its worked example is marked hypothetical. Select lines to ask about just those. |
| **Edge cases** | Describe the input once (an *input contract*: integer, array, array and target, string, or a format in words). The AI proposes boundary, structural and algorithm-specific inputs, never expected outputs; each one is checked against the contract. Add your own, then run them in the sandbox, at most two at a time. Correctness is claimed only against your expected output or a reference implementation you supply. Without one, the result says *correctness not verified*. |
| **Improve** | Pick a real finding from the report (an AI optimization or issue, or an analyzer bottleneck). The AI proposes one alternative, which passes static checks (same language, still reads input, no new system or network calls) before you see it as a side-by-side diff. **Run & compare** runs both versions on the same input and re-runs the analyzer on both; every verdict (time, space, runtime, memory, output) comes from those results or says *Inconclusive* / *Unavailable*. Your editor changes only when you press **Apply** and confirm, and you can undo it. |
| **Growth** | The theoretical growth curve of the analyzer's class (log scale, with faint reference classes and a table view), and, separately, a **measured benchmark**: generated inputs at up to 5 sizes from a reproducible seed, up to 3 runs per size, median with the min–max range. No curve is fitted and no Big-O is read from the timings. |
| **Versions** | Save snapshots of your code (optionally with its last analysis), then rename, open, delete or compare any two: the line diff, complexity, findings, execution, saved benchmarks and score. A regression is reported only when the two measurements are comparable (same input, same environment, same rubric), each marked *definite* or *possible*. An optional AI summary describes the diff and drops anything it quotes that is not in it. |
| **Your way** | Light *Porcelain + Cobalt* and dark *Graphite Metal* (monochrome black, grey and silver) themes. The theme follows your OS until you pick one, with no flash of the wrong theme. |

## Screenshots

<table>
  <tr>
    <td width="50%"><img alt="Workspace in the dark theme: a C++ two-sum in the editor and the complexity report showing O(n²) time with high confidence, the nested-loop pattern on line 6 and its evidence" src="docs/screenshots/workspace-dark.png"></td>
    <td width="50%"><img alt="The same workspace and complexity report in the light theme" src="docs/screenshots/workspace-light.png"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Workspace, dark.</b> Each bound comes with its confidence, the lines behind it and the limits of the estimate.</sub></td>
    <td align="center"><sub><b>Workspace, light.</b> Report tabs: Execution, Complexity, AI Review, Improvements.</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img alt="History page listing three saved sessions (two sum in C++, binary search in Python, merge sort in JavaScript) with their language, date, run status, time complexity and Open and Delete buttons" src="docs/screenshots/history-light.png"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><sub><b>History.</b> Your saved sessions only, filterable by language. Open restores the code, input and results.</sub></td>
  </tr>
</table>

<p align="center">
  <img alt="The landing page on a phone in the light theme" src="docs/screenshots/mobile-landing-light.png" width="260">
  &nbsp;&nbsp;&nbsp;
  <img alt="The workspace on a phone in the dark theme" src="docs/screenshots/mobile-workspace-dark.png" width="260">
</p>
<p align="center"><sub>Responsive down to 375 px.</sub></p>

> [!NOTE]
> These screenshots were taken in Phase 1. Since then the dark theme has become *Graphite Metal*, and
> the report has gained an overview strip and the Code quality, Patterns, Optimizations and Score sections.
> The screenshots use a demo account and demo saved sessions. Every complexity result shown was
> produced by the real analyzer. Run and AI review appear as *not configured*, which is what the
> app shows when no Judge0 instance or AI key is set.

## How it works

```mermaid
flowchart LR
  subgraph Browser
    L["Landing page<br/>(static, prerendered)"]
    A["App: React 19<br/>Monaco editor"]
  end
  subgraph API["Express API /api/v1"]
    AU["Auth<br/>JWT + rotating refresh"]
    CX["Complexity analyzer<br/>(syntax tree, no execution)"]
    P["Analysis pipeline<br/>(in-process jobs)"]
    EX["Execution adapter"]
    AI["AI review adapter"]
    SC["Scoring rubric"]
    H["History"]
  end
  DB[("MongoDB")]
  J["Judge0 sandbox"]
  C["AI provider (Anthropic, xAI or Groq)"]

  L -- "Start analyzing" --> A
  A -- "same-origin /api" --> AU
  A -- "Analyze: start, then poll" --> P
  A -- "Run" --> EX
  P --> EX
  P --> CX
  P --> AI
  P --> SC
  P -- "only if Save is ticked" --> H
  A --> H
  AU --> DB
  H --> DB
  EX --> J
  AI --> C
```

### The analysis pipeline

**Run** only executes the code. **Analyze** starts one job on the server (`POST /analysis`), and the
page polls it (`GET /analysis/:id`, every 1 s, then every 2 s) until it finishes:

1. **Execution** (Judge0) and **static analysis** run at the same time.
2. The **AI review** then reads the whole program, the complexity evidence and the run's real output.
3. The **rubric** scores the evidence, and the report is **saved** only if *Save to history* is ticked.

Each stage ends as `completed`, `failed` or `skipped` (not configured, or a stage it needs failed), with a
stable error code. The job's overall status is `completed`, `partial` (some stages did not complete) or
`failed`. It is kept separate from the run's own outcome: a compile error is a completed run whose result
is `compilation_error`. When saving fails, the report is still returned, with the reason.

Jobs live in the API process's memory for 30 minutes after they finish. The source code is dropped as
soon as a job ends, and it reaches MongoDB only through *Save to history*. Each user can run two analyses
at a time, and a double submission reuses the running job. The client sends an `Idempotency-Key` with
every Analyze click, so a retried request gets the original job back (even after it finished) instead of
running and saving twice. Across all users, at most `EXECUTION_MAX_CONCURRENCY` runs are in flight at the
execution provider; up to 50 more wait (30 s at most) before the request fails with `503 execution_busy`.
Because the job store lives in one process, run the API as a single instance (or with sticky sessions) so
polling reaches the right process.

### How the score is calibrated (rubric-1.1)

1. The model never produces a number. An AI finding counts only when it is grounded: its quote is found
   in the code, or it points at real lines.
2. Generic advice ("add comments", "use better names") is shown as *General advice* and costs nothing.
3. Low-severity readability and maintainability notes are style, and cost nothing.
4. Unknown complexity is not inefficiency: an inconclusive estimate leaves efficiency unscored.
5. Only grounded asymptotic optimizations at medium or high confidence cost efficiency points.
   Constant-factor and memory tweaks are listed but do not count.
6. A problem found by both the analyzer and the review counts once (the larger deduction).
7. One clean run is never proof of correctness. A missing run makes the score provisional, not lower.
8. A failure of the execution service is not the code's fault and costs nothing.

Every report section is labelled with where its content comes from: *Execution evidence*, *Static
analysis*, *AI observations* or *Scoring evidence*.

### What the analyzer models

| Shape | Result |
|---|---|
| Sequential loops | Costs add; the largest wins (`O(n) + O(n²)` is `O(n²)`) |
| Nested loops | Costs multiply; the outermost loop of the dominant nest is reported as the bottleneck |
| `i *= 2`, `i /= 2`, `i >>= 1` loops, halving `while` loops | `O(log n)` per loop |
| Sorting and other library calls inside loops | Their documented cost, multiplied in (for example `O(n log n)`) |
| Linear recursion (`f(n-1)`) | `O(n)` time, `O(n)` call stack |
| Halving recursion (`f(n/2)`, `n >> 1`, `n // 2`, or `mid ± 1` where `mid = (lo + hi) / 2`), one or two calls | `O(log n)` / `O(n log n)` (divide and conquer) |
| Recursive calls on exclusive branches (`return f(a)` … `return f(b)`, `if`/`else`) | One call per invocation: recursive binary search is `O(log n)` |
| Functions that nothing calls from the entry point | Not counted, and listed as a limitation |
| Whole-collection copies (`vector<int> b = a`, `.copy()`, `clone()`, `[...a]`, `new Set(a)`) | `O(n)` space and time |
| Two or more calls on `n-1` | `O(2^n)`, medium confidence |
| Queue or stack worklists with adjacency loops (BFS/DFS) | `O(V + E)` amortised, medium confidence |
| Arrays, maps, sets, queues growing with the input | Auxiliary space, line by line; the input itself is not counted |
| Mutual recursion, a recursive call nested in another's arguments | **Unknown**: no bound is given rather than a guess |

**How it reads the code (ast-0.4.0).** The analyzer parses each program with
[tree-sitter](https://tree-sitter.github.io) grammars for C++, Python, Java and JavaScript, compiled to
WebAssembly and loaded once from `node_modules` (never a CDN, and nothing native to build). The syntax
tree gives it what text rules missed: loop headers split over several lines, nested functions, classes,
lambdas and arrow functions bound to names, Python comprehensions (each `for` clause is a loop; a
generator passed straight to `sum()` holds no list), stacked decorators (`@lru_cache` under another
decorator still counts as memoization), calls on templates (`maxOf<int>(…)`), `this.f()` versus
`other.f()`, and variables shadowed in an inner scope. Bounds are still computed by the same rules
as before; the tree only tells them where things are. Code that does not parse cleanly (a typo, a
missing brace) falls back to the text rules, and the report says so with the line of the first problem.
A 64 KB file is analyzed in well under a quarter of a second.

Its answers are estimates, with a confidence level and the limits it knows about. An undeterminable bound
reads *Unknown* in the report, which is different from *Complexity analysis failed*. A golden corpus of 61
programs across the four languages (`server/test/fixtures/complexity-corpus.ts`), 13 of them written for
the cases text rules got wrong, pins its answers.

```
client/                 React 19 + Vite + TypeScript
  index.html            the landing page, prerendered to static HTML at build time
  app.html              the app: /login /register /workspace /history /share/:token
  src/app/              auth context, API client, pages, report, Monaco editor
  src/styles/theme.css  the light and dark design tokens shared by both pages
server/                 Express 5 + Mongoose 9 + zod, TypeScript (ESM)
  src/routes, controllers, middleware, models
  src/services/analysis/     the pipeline: in-process jobs, stage statuses, optional save
  src/services/complexity/   the deterministic analyzer (ast.ts reads the tree-sitter syntax tree)
  src/services/execution/    Judge0 provider (no local fallback)
  src/services/ai/           structured-output AI review, checked against the source
  src/services/scoring/      the rubric and the code metrics it uses
  test/                      unit and HTTP tests, the complexity corpus and the AI evaluation set
  test/integration/          opt-in tests against a real MongoDB (an isolated test database)
  scripts/ai-eval.ts         opt-in evaluation of the real AI review (costs API credits)
  Dockerfile                 the API image
deploy/                 Caddyfile and the proxy image (site + /api on one origin)
docker-compose.yml      Caddy, the API and MongoDB on one host
.github/workflows/ci.yml   typecheck, lint, tests and builds on every push and pull request
docs/screenshots/       the images in this README
```

## Getting started

**You need:** Node.js 20+ and MongoDB 6+ (local `mongod`, Docker, or an Atlas connection string).
Judge0 and an AI key (Anthropic, xAI or Groq) are optional.

**1. Install and configure the API**

```powershell
cd server; npm install; Copy-Item .env.example .env
```

In `server/.env`, set `MONGODB_URI`. Then set `JWT_ACCESS_SECRET` and `REFRESH_TOKEN_SECRET` to two
**different** random values, generated with:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

**2. Install the client**

```powershell
cd client; npm install
```

**3. Run both** (two terminals)

```powershell
cd server; npm run dev
```

```powershell
cd client; npm run dev
```

Open **http://localhost:5173**. The Vite dev server proxies `/api` to the API on port 4000 and serves
the app for `/login`, `/register`, `/workspace`, `/history` and `/share/…`.

## Configuration

All configuration lives in `server/.env` (template: [`server/.env.example`](server/.env.example)).
At start-up the server checks it and reports only the *names* of invalid variables, never their values.

| Variable | Required | Default | Purpose |
|---|:---:|---|---|
| `MONGODB_URI` | ✅ | | MongoDB connection string |
| `JWT_ACCESS_SECRET` | ✅ | | HS256 key for 15-minute access tokens (32+ chars) |
| `REFRESH_TOKEN_SECRET` | ✅ | | HMAC key for hashing refresh tokens before storage (32+ chars) |
| `CLIENT_ORIGIN` | | `http://localhost:5173` (on Render: its `RENDER_EXTERNAL_URL`) | The exact browser origin (CORS and Origin check) |
| `SERVE_CLIENT` | | `false` | `true` makes this server also serve the built client (`client/dist`) on the same origin: the one-service deployment |
| `CLIENT_DIST` | | `client/dist` next to `server/` | Where the built client is, when `SERVE_CLIENT` is on |
| `PORT` | | `4000` | |
| `ACCESS_TOKEN_TTL_SECONDS` | | `900` | |
| `REFRESH_TOKEN_TTL_DAYS` | | `7` | |
| `BCRYPT_COST` | | `12` | |
| `TRUST_PROXY` | | `0` | Number of reverse proxies in front of the API |
| `EXECUTION_PROVIDER` | | | `judge0` to enable Run |
| `JUDGE0_BASE_URL`, `JUDGE0_API_KEY` | | | Public `https://ce.judge0.com` (testing only, no key), self-hosted (`X-Auth-Token`) or RapidAPI-hosted Judge0 CE |
| `AI_PROVIDER` | | | `anthropic` (Claude), `xai` (Grok) or `groq` (models hosted by Groq) to enable the AI features |
| `AI_API_KEY`, `AI_MODEL` | | `claude-opus-5-5` / `grok-4.7` / `openai/gpt-oss-120b` | Groq's free plan allows about 8,000 tokens a minute and 100 requests a day; a full analysis uses one request |
| `AI_DAILY_LIMIT_PER_USER` | | `50` | AI requests per user per 24 hours, across every AI feature |
| `AI_MAX_CONCURRENCY` | | `3` | AI requests in flight at the provider, across all users; more wait in a short queue, then get `503 ai_busy` |
| `EXECUTION_MAX_CONCURRENCY` | | `4` | Runs in flight at the execution provider, across all users |
| `LOG_LEVEL` | | `info` (`silent` in tests) | `debug`, `info`, `warn`, `error` or `silent` |

Without execution configured, Run answers `503 execution_unconfigured` and the button is disabled with
the reason. Analyze still runs: the execution stage is reported as *skipped*. Without AI configured, the
review stages say so, and the score is *unavailable*, because readability and approach cannot be judged
from structure alone. Nothing is ever faked.

## Scripts

| Where | Command | What it does |
|---|---|---|
| `server` | `npm run dev` | API with reload |
| `server` | `npm run typecheck` · `npm run build` · `npm start` | Type check, compile to `dist/`, run the compiled API |
| `server` | `npm test` | 321 tests, no database or `.env` needed: complexity corpus (63) and analyzer with its syntax-tree layer (38), HTTP (41), Judge0 adapter (20), Edge Case Lab (19), AI evaluation set (19), scoring calibration (16), optimization (15), Understand (13), AI providers (11 + 13), pipeline (12), version compare (10), benchmarks (8), diff (7), concurrency (5), serving the built site (5), logging (3), graceful shutdown (3). Providers are stubbed only inside tests |
| `server` | `npm run test:integration` | 18 tests against the MongoDB in `server/.env`, in a separate `codelens_integration_test` database: ownership, idempotent saves, expired and forged tokens, refresh rotation and reuse, logout-all, deletion, history search and date filters, share links (owner only, hashed, exact public fields, rotation, revocation) and versions. Cleans up after itself |
| `server` | `npm run eval:ai` | Sends four fixed sample programs to the configured model and checks the validated reviews. Needs `AI_API_KEY`; costs API credits |
| `client` | `npm run dev` | Landing page and app, with the API proxy |
| `client` | `npm run typecheck` · `npm run lint` · `npm test` | 26 tests: theme tokens, the no-flash setup, the report's labels, the highlighted-HTML sanitizer, the lab helpers, the security headers, the app-route rewrites and the Caddy config made from them, and the History date filter |
| `client` | `npm run build` | Type check, build both pages, prerender the landing page |
| `client` | `npm run preview` | Serve `dist/` on port 4173 with the same rewrites, security headers and API proxy. A development API (`NODE_ENV=development`) also accepts `http://localhost:4173`, so sign-in, refresh and logout work there without editing `.env` |

## API

Every route is under `/api/v1`. Errors always have the shape `{ "error": { "code", "message", "details?" } }`.

| Method | Path | Auth | Notes |
|---|---|---|---|
| `GET` | `/health` | | Liveness and database state |
| `POST` | `/auth/register` | | `{name, email, password}`. Returns 409 if the email is taken |
| `POST` | `/auth/login` | | Generic 401 on bad credentials. Rate limited per IP and per account |
| `POST` | `/auth/refresh` | cookie | Rotates the refresh token. Reusing an old one revokes the whole family |
| `POST` | `/auth/logout` | cookie | Revokes the token and clears the cookie |
| `POST` | `/auth/logout-all` | bearer | Signs out every device |
| `GET` | `/auth/me` | bearer | |
| `GET` | `/capabilities` | | Languages, whether execution and AI are configured, the rubric version |
| `POST` | `/analysis` | bearer | Starts the full pipeline. `202 {analysis}` (`200` when it reuses a job). Optional `Idempotency-Key` header: the same key returns the same job; the same key with a different submission is `422` |
| `GET` | `/analysis/:id` | bearer | The job: `status`, the stages (`status`, `data`, `error`), `score`, `history`. Another user's job returns 404 |
| `POST` | `/executions` | bearer | Run only: executes the code, no review |
| `POST` | `/analysis/complexity` | bearer | Deterministic static analysis |
| `POST` | `/analysis/ai` | bearer | AI review (structured, validated JSON) |
| `GET` | `/sessions` | bearer | Your saved sessions, cursor-paginated. Optional `?language=`, `?q=` (title contains, case-insensitive, plain text, ≤ 100 characters) and `?from=` / `?to=` (ISO dates or date-times, inclusive) |
| `GET` · `PATCH` · `DELETE` | `/sessions/:id` | bearer | Another user's id returns 404; a malformed id returns 400 |
| `POST` · `DELETE` | `/sessions/:id/share` | bearer | Turn a read-only link on (`201 {share: {token, path, sharedAt}}`; a new call replaces the link) or off (`204`). Owner only: anyone else gets 404 |
| `GET` | `/shared/:token` | | Public. `{snapshot}`: title, language, code, stdin and the saved results, never the owner or any id. `Cache-Control: no-store`, `X-Robots-Tag: noindex`, 60 a minute per IP. An unknown, replaced or revoked link is 404 |
| `POST` | `/intelligence/understand` | bearer | `{language, code, depth}` → `{explanation, cached}`; with `focus: {lineStart, lineEnd, aspect}` → `{focus, cached}`. AI rate limit |
| `POST` | `/test-lab/generate` | bearer | `{language, code, problem?, contract?, count ≤ 12, sampleStdin?}` → `{suite, cached}`. Inputs only, each validated against the contract. AI rate limit |
| `POST` | `/test-lab/run` | bearer | `{language, code, cases ≤ 12, reference?, comparison, contract?}` → `{run}`. Runs in Judge0, two at a time; 6 per minute |
| `POST` | `/optimization/propose` | bearer | `{language, code, finding}` → `{proposal, cached}`. A finding whose quote is not in the code is a 422 before any AI call. AI rate limit |
| `POST` | `/optimization/compare` | bearer | `{language, original, candidate, stdin, repetitions ≤ 3}` → `{comparison}`. Static only when execution is off; 6 per minute |
| `POST` | `/benchmarks` | bearer | `{language, code, contract, profile, sizes ≤ 5, repetitions ≤ 3, seed?, versionId?}` → `{benchmark, savedId}`. 6 per hour |
| `GET` · `POST` | `/versions` | bearer | List (cursor-paginated, optional `?language=`) or save (`{label, note, language, code, stdin, origin, analysisId? or analysisJobId?}`). At most 200 per account |
| `POST` | `/versions/compare` | bearer | `{baseId, targetId, summarize}` → `{comparison, summary}`. AI rate limit only when `summarize` is true |
| `GET` · `PATCH` · `DELETE` | `/versions/:id` | bearer | Detail (with its last 5 benchmarks), rename or re-note, delete (its benchmarks too, never your history) |

`/analysis`, `/executions` and the two single-stage endpoints take `{ language, code, stdin, save, sessionId? }`.
Limits: code 64 KB, stdin 16 KB. `sessionId` updates one of your saved sessions, and only when `save` is true.
Every response carries an `X-Request-Id` (a safe id sent by the caller is kept), which also appears in the logs.
`/capabilities` reports each lab feature as `ready`, `unconfigured` or `unavailable`, with its limits (`lab.limits`).

## Security

- 🧱 **Code never runs in the API.** Execution goes only to the configured Judge0 instance, with no
  local fallback and no `eval`. Isolation is Judge0's job: a self-hosted instance must run with its
  sandbox (isolate) enabled.
- ⏱️ **Execution limits**, sent with every submission: 5 s CPU, 10 s wall clock, 256 MB memory, no
  network. Code is capped at 64 KB, stdin at 16 KB, and each output stream at 64 KB (cut and flagged).
  Missing time or memory figures are shown as *Unavailable*, never as zero.
- 🔑 **Passwords** are hashed with bcrypt at cost 12. New passwords need 8 characters, a letter and a
  number, at most 72 bytes (bcrypt ignores the rest), and may not be a common password or contain the
  email name.
- 🔑 **Access tokens** are HS256 only and carry an issuer and audience that are checked, so a token
  signed for anything else, or with `alg: none`, is refused.
- 🔑 **Access tokens** live only in page memory; "log out everywhere" invalidates them at once.
- 🔑 **Refresh tokens** are random values, stored only as HMAC hashes, and sent in an
  `HttpOnly; SameSite=Strict` cookie scoped to `/api/v1/auth`. If a token is reused, the whole token
  family is revoked.
- 🗂️ **localStorage holds only the theme choice.**
- 🔒 **Ownership:** every history query filters by the signed-in user. Another user's session is
  indistinguishable from a missing one. History search is escaped to a literal match, so a query can
  never be a regular expression or a database operator.
- 🔗 **Share links** are off until the owner turns one on. The link carries 256 random bits; only its
  SHA-256 hash is stored, so the database cannot give a link back. The public view lists exactly the
  fields it shows (no user id, email or record ids), is never cached or indexed, and dies the moment the
  owner replaces it, turns it off or deletes the session.
- 🛑 **Graceful shutdown:** on `SIGTERM` or `SIGINT` the API stops accepting connections, refuses new
  analyses with `503`, gives running ones up to 10 seconds, then closes MongoDB.
- 🚦 **Rate limits** apply to auth, refresh, execution, analysis, AI, test runs and comparisons (6 a
  minute) and benchmarks (6 an hour), with a daily AI cap per user (`AI_DAILY_LIMIT_PER_USER`), a cap
  on AI requests in flight, and a ceiling of 600 API requests per network per 5 minutes. Request
  bodies are capped at 320 KB (a comparison carries two programs). Slow clients are cut off: headers
  within 15 s, the whole request within 30 s.
- 🛡️ **API headers and CORS:** every API response is `Cache-Control: no-store` with a
  `default-src 'none'; frame-ancestors 'none'` policy, `no-referrer` and a same-origin resource policy.
  CORS answers only the configured origin. Refresh and logout reject other origins and any request the
  browser marks as cross-site or same-site (`Sec-Fetch-Site`).
- 🛡️ **Site headers:** `npm run build` writes `client/dist/_headers` (read by Netlify and Cloudflare
  Pages) and `client/dist/security-headers.json` for other hosts: a Content-Security-Policy that allows
  scripts only from the site itself plus its inline scripts by SHA-256 hash, no framing, no plugins,
  HSTS, `nosniff` and a Permissions-Policy. `npm run preview` serves the same headers.
- 🧼 **Highlighted code** in reports is inserted only when it is exactly the colorizer's escaped
  `<span>` markup; anything else is shown as plain text. Titles, labels and AI text are always text.
- 🤖 **AI review:** the model is told that submitted code, comments and program output are untrusted
  data, and they are sent inside marked blocks, never in the system prompt. A literal `</program>` or
  `</execution_output>` inside them is defused, so they cannot close their block. Its output is
  schema-validated (with one retry), and its lines and quotes are checked against the source. It has no
  field for a score, a Big-O or a measurement, so it cannot produce one.
- 📜 **Logs** are JSON lines with an allowlist of fields (request id, analysis id, user id, stage,
  duration, status, failure category). Source code, stdin, program output, request bodies, tokens,
  cookies and passwords have no field, so they cannot be logged.
- 🧾 **Unsaved code stays unsaved:** analysis jobs hold the source in memory only while they run.
- 🧪 **Lab features:** generated inputs and proposed code never run on their own: only when you press
  Run, Run & compare or Run benchmark, and always in Judge0. A proposed alternative must pass static
  checks (language, structure, still reads stdin, no new process, file or network APIs) before it is
  shown, and it reaches your editor only through Apply, which asks first and can be undone. The AI
  never supplies expected outputs, timings or Big-O values. AI answers are cached per user (never
  shared between accounts). Versions and benchmarks are queried by owner, like history.

## Project status

| Area | Status |
|---|---|
| Landing page, light and Graphite Metal dark themes | ✅ Done, checked in the browser, theme tests |
| Auth API and UI | ✅ Done. Checked end to end against MongoDB |
| Complexity analyzer (ast-0.4.0) | ✅ Done. Reads tree-sitter syntax trees; 38 unit tests and a 61-program golden corpus across C++, Python, Java and JavaScript. Against the previous release on 233 inputs, every answer is the same except two corrected space bounds |
| Share links, Markdown download, print | ✅ Done. Owner-only sharing, public snapshot fields, rotation and revocation covered by integration and HTTP tests |
| History search and date filters | ✅ Done. Literal, case-insensitive title search and inclusive date ranges with cursor paging, covered by integration tests |
| One-service deployment (Render) | ✅ Express serves the built site; 5 tests. Run locally as a production build against MongoDB Atlas, Judge0 and Groq: sign-in, a full saved analysis, no CSP errors. Not yet deployed to Render itself |
| CI and container deployment | ✅ CI runs every check on GitHub Actions. The Dockerfiles, Compose file and Caddyfile are written but have not been built or run here (no Docker on the development machine) |
| Analysis pipeline and report | ✅ Done. Checked end to end against MongoDB and in the browser, with execution and AI unconfigured |
| History (save, list, open, update, delete, ownership) | ✅ Done. Covered by the integration tests against MongoDB (`npm run test:integration`) |
| Scoring (rubric-1.1) | ✅ Done, deterministic, 16 tests covering each calibration rule. Needs the AI review to produce a number |
| Code execution (Judge0) | ✅ Verified live against the public `ce.judge0.com` instance: all four languages, compile errors, runtime errors and time limits, plus Run, Edge Case Lab runs and benchmarks in the browser. Adapter also covered by 20 stubbed tests |
| Code Understanding Studio | ✅ Done. Line references validated against the file and the analyzer's function ranges (tests with a stubbed AI). Needs an API key to verify live |
| Edge Case Lab | ✅ Done. Contract validation, seeded generation, oracle judging and bounded concurrency tested with a stubbed provider. Needs Judge0 and an API key to verify live |
| Optimization Playground | ✅ Done. Static checks of candidates and every verdict rule tested; the diff view checked in the browser. Needs Judge0 and an API key to verify live |
| Complexity Visualizer | ✅ Done. Theoretical chart checked in the browser in both themes; benchmark planning, medians, outliers and comparability tested. Measurements need Judge0 |
| Version Intelligence | ✅ Done. Save, rename, open, undo, delete and compare checked in the browser against MongoDB; 7 integration tests, including ownership |
| AI review (Anthropic, xAI or Groq, schema 2.1) | ✅ Checked live with Groq (`openai/gpt-oss-120b`): full analysis, Understand, Generate cases, Improve and version summaries all returned validated output, and prompt injection in the code did not change the review. Also tested with stubbed clients for all three providers and a mocked evaluation set (19 tests). Anthropic and xAI have not been checked live |
| Security | ✅ 38 adversarial checks against the live API: cross-user access, forged, `alg:none` and swapped-user tokens, refresh reuse, CSRF, NoSQL and prototype-pollution payloads, oversized and malformed input, sandbox secrets and network, prompt injection, brute force. The built site loads under its CSP with no violations |

> [!NOTE]
> Phase 4 also fixed history paging: with `sanitizeFilter` on, the cursor's `$lt` was being stripped, so
> page 2 of a long history came back empty. It is now passed as a trusted filter, with a test.

> [!NOTE]
> `npm audit` is clean in both packages. `client/package.json` overrides `monaco-editor`'s DOMPurify
> dependency to a patched release. Monaco also bundles its own copy of DOMPurify, which the override
> cannot reach; the advisory concerns the `SAFE_FOR_TEMPLATES` option, which Monaco never enables.

## Deploying

### On Render, as one service

The simplest deployment: one Node process serves the site **and** the API on one origin, which the
`SameSite=Strict` refresh cookie needs. No Docker, no second host. `render.yaml` describes it.

1. Create a free **MongoDB Atlas** cluster (Render has no MongoDB). Under *Network Access*, allow
   `0.0.0.0/0`, because Render's free plan has no fixed IP address. Copy the `mongodb+srv://…`
   connection string.
2. In Render: **New → Blueprint**, pick this repository. Render reads `render.yaml`, generates both
   token secrets, and asks for the two values it cannot know:
   - `MONGODB_URI`: the Atlas connection string;
   - `AI_API_KEY`: your Groq key (or leave it empty: the AI parts then say *not configured*).
3. Deploy. The build runs `npm run install:all && npm run build` (client, then server); the service
   starts with `npm start` and Render waits for `/api/v1/health` before sending traffic.

The site is then at `https://<service>.onrender.com`. `CLIENT_ORIGIN` follows that address on its
own; set it only if you add a custom domain. What the server does with `SERVE_CLIENT=true`:

- `/` is the landing page; `/login`, `/register`, `/workspace`, `/history` and `/share/…` serve the app
  (the same routes as `dist/_redirects`); other paths are files from `client/dist`, or a plain 404.
- Every page carries the site's security headers from `dist/security-headers.json`, the same ones a
  static host sends. `/api` keeps the API's own stricter headers and `no-store`.
- Content-hashed files are cached for a year, pages are revalidated on every load.
- It refuses to start if the client build is missing or incomplete, and says what to run.

On the free plan the service sleeps after about 15 minutes without visits; the next visit waits
roughly 30–60 seconds while it starts. Analyses running when it sleeps or redeploys get 10 seconds to
finish. To try the same thing locally: `npm run build` in the repository root, then start
`node server/dist/server.js` with `SERVE_CLIENT=true`, `NODE_ENV=production`, and `CLIENT_ORIGIN`
set to the address you open (for example `http://localhost:4000`).

### On a static host plus a separate API

`client/dist` is static, so the web host has to do the routing:

1. Serve `dist/app.html` for `/login`, `/register`, `/workspace`, `/history` and `/share` (and their sub-paths),
   with status 200 so the URL stays. `npm run build` writes these rules to `dist/_redirects`, which
   Netlify and Cloudflare Pages read as is. They apply a rule only when no file matches, so static
   files are never rewritten. On another host, add the same rewrites.
2. Serve `/api/*` from the API on the **same origin**. The refresh cookie is `SameSite=Strict`. No
   rule in `dist/_redirects` touches `/api`: add the proxy to your API in the host's own
   configuration (for example a Netlify `/api/*  https://your-api.example/api/:splat  200` rule
   placed before the generated ones).
3. Serve every other path as a file.
4. Send the headers in `dist/_headers` (or `dist/security-headers.json` on other hosts).

On the API, set `NODE_ENV=production` so the refresh cookie is `Secure`, and set `CLIENT_ORIGIN` to
the public origin. A production API accepts no other origin.

### With Docker Compose

`docker-compose.yml` runs the whole stack on one host: [Caddy](https://caddyserver.com) serves the
site and proxies `/api/*` to the API on the **same origin**, the API runs from `server/Dockerfile`,
and MongoDB keeps its data in a volume. Only Caddy's ports (80 and 443) are published.

```powershell
Copy-Item .env.example .env
```

Fill in `JWT_ACCESS_SECRET` and `REFRESH_TOKEN_SECRET` (and, if you want them, the Judge0 and AI
settings), set `SITE_ADDRESS` to your domain, then:

```powershell
docker compose up -d --build
```

- The proxy image builds the client and turns the same headers and route rules that `npm run build`
  writes for static hosts into Caddy configuration (`client/scripts/caddy-site.mjs`), so both kinds of
  deployment send identical security headers. HSTS is left off when `SITE_ADDRESS` is `localhost`.
- Caddy gets and renews the HTTPS certificate for a real domain. For `localhost` it uses its own
  local certificate authority, which your browser will not trust until you accept it.
- Compose sets `NODE_ENV=production`, `CLIENT_ORIGIN=https://$SITE_ADDRESS`, `TRUST_PROXY=1` and the
  database address for the API; `.env` supplies the rest. `.env` is ignored by git.
- `docker compose down` sends `SIGTERM`: the API finishes running analyses (up to 10 seconds) before it exits.
- MongoDB runs without authentication inside the private Compose network. Enable it before exposing
  that network to anything else.

<div align="center">
<sub>Built for people learning to solve problems well.</sub>
</div>
