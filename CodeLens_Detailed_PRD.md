# CodeLens — Product Requirements Document (PRD)

> **Document status:** Draft for MVP planning  
> **Working product name:** CodeLens (provisional; not a finalized brand)  
> **Document version:** 1.1 (JWT authentication with MongoDB; MongoDB-backed code session history)  
> **Prepared:** 8 December 2026  
> **Product type:** Web-based code execution and code intelligence platform  
> **Initial language set:** C++, Python, Java, JavaScript (proposed V1 set)  
> **Primary audience:** Students, interview candidates, competitive programmers, and developers who want actionable feedback on submitted code

---

## 1. Executive summary

CodeLens is a web platform where a user can paste or write code in an editor, select a programming language, optionally provide input, execute the code, and receive a detailed analysis report.

The product combines three distinct capabilities:

1. **Code execution:** Compile or run the submitted program in an isolated environment and return the actual output, compiler diagnostics, runtime errors, and resource measurements.
2. **Backend code analysis:** Analyze the source code and execution data to estimate time and auxiliary-space complexity, identify likely bottlenecks, and report measurements such as runtime and memory usage when available. These results must not be invented by an AI model.
3. **AI-assisted code intelligence:** Explain code quality, readability, maintainability, optimization opportunities, and algorithmic patterns that may be relevant but were not obvious in the original implementation.

The final experience is a single, understandable report that tells users not only what their code does, but also how it behaves, what may be improved, and why.

A user may analyze code without creating an account. Users who sign in authenticate with **JWT-based authentication backed by MongoDB**, and their **code session history** (submitted code, input, language, and the resulting report) is stored in **MongoDB** so they can return to past sessions. An account is never required for the core analyze workflow.

### Product promise

**Write or paste code. Run it. Understand it more deeply.**

The platform should help users learn from their own implementations, rather than merely return a complexity label or generate a rewritten solution.

---

## 2. Problem statement

Developers commonly use separate tools for separate parts of the code-review process:

- An online compiler to check whether code compiles and runs.
- Personal reasoning or a reference solution to estimate time and space complexity.
- Static-analysis or linting tools to catch style and maintainability issues.
- AI chat tools to explain code or suggest optimizations.

This fragmented workflow creates several problems:

- Users need to move code and context between multiple tools.
- Compiler errors, runtime failures, algorithmic efficiency, and code quality are often discussed as though they were the same thing.
- Generic AI feedback may sound confident without being supported by actual execution or source-level evidence.
- Users may miss a relevant algorithmic pattern, data structure, or simplification in their own solution.
- A single complexity label does not explain which part of the code causes that complexity.

CodeLens brings these capabilities into one workflow and clearly identifies which findings are measured, statically estimated, or AI-generated explanations.

---

## 3. Goals and non-goals

### 3.1 Product goals

1. Provide a clean browser-based editor for writing or pasting code.
2. Let users select a supported language and submit code for analysis.
3. Compile or execute submitted code and show real output or actionable failure information.
4. Keep time/space complexity estimation in deterministic backend analysis logic rather than asking the LLM to invent it.
5. Measure actual execution time and memory usage where the execution environment exposes reliable measurements.
6. Use AI to explain code quality, optimization opportunities, missed patterns, and improvement trade-offs.
7. Produce a readable report with an overall score out of 10 and supporting category scores.
8. Provide JWT-based account authentication (users stored in MongoDB) and persist each authenticated user's code session history in MongoDB, without forcing sign-up for a basic analysis.
9. Make the interface feel like a crafted developer product, not a generic AI-generated dashboard.
10. Make claims traceable to code locations, observed execution results, or explicitly labeled estimates.

### 3.2 Non-goals for the initial MVP

The first release will not attempt to:

- Guarantee mathematically exact Big-O analysis for arbitrary programs.
- Prove program correctness for all possible inputs.
- Replace a professional code-review process or a full IDE.
- Support every programming language or every compiler version.
- Execute untrusted code directly inside the main Node.js API process.
- Automatically rewrite a user's code without showing the reasoning or asking for the user's choice.
- Act as a competitive-programming judge with a comprehensive hidden test suite.
- Provide team collaboration, shared workspaces, comments, or organization administration.
- Build a full learning-management system or DSA course.
- Store anonymous submissions permanently. (Authenticated users' code sessions are stored in MongoDB history until the user deletes them; see Section 15.)
- Support OAuth/social login, multi-factor authentication, or SSO in the MVP (email + password with JWT only).

---

## 4. Target users and use cases

### 4.1 Primary user groups

**A. Students and interview candidates**  
They want to check their approach, understand complexity, prepare to explain their code, and discover missed optimization opportunities.

**B. Competitive programmers and DSA learners**  
They want feedback on loops, recursion, data structures, algorithmic patterns, and potential improvements to a solution.

**C. Early-career developers**  
They want a second opinion on readability, maintainability, unnecessary work, and implementation quality.

### 4.2 Main user stories

- As a user, I want to paste code into an editor and select its language so I can analyze it without setting up a local environment.
- As a user, I want to provide custom input so I can observe how my program behaves on a particular case.
- As a user, I want actual compiler or runtime feedback so I can distinguish a broken program from a slow or inefficient one.
- As a user, I want a time- and space-complexity estimate with an explanation of the code structures responsible for it.
- As a user, I want to see actual runtime and memory measurements when those measurements are available.
- As a user, I want the platform to identify readability and maintainability issues with concrete examples from my code.
- As a user, I want to learn which algorithmic patterns might apply to my approach and why they may or may not help.
- As a user, I want an overall score and category breakdown so I can quickly understand the report.
- As a user, I want to sign up and log in with email and password so my code sessions are tied to my account.
- As a signed-in user, I want every code session I run to appear in my history so I can reopen the code, input, and report later, but I do not want to be forced to create an account just to run code.
- As a signed-in user, I want to rename or delete past code sessions so my history stays useful and private.
- As a user, I want the tool to admit uncertainty instead of presenting a guess as a fact.

---

## 5. Product principles

These principles should guide product, design, and engineering decisions.

### 5.1 Evidence before confidence

Every important claim should have a source:

- **Measured:** directly observed by the execution environment, such as exit code, standard output, wall-clock runtime, or peak memory where reliably available.
- **Static estimate:** inferred from source code and its structure, such as an estimated O(n log n) time complexity.
- **AI interpretation:** an explanation or recommendation generated from the code and supplied analysis evidence.

The UI must label these categories clearly.

### 5.2 Teach, do not merely judge

A report should explain why a finding matters. It should not only say “use a hash map” or “this code is inefficient.” It should identify the relevant operation, explain the expected trade-off, and avoid implying that an optimization is always better.

### 5.3 Preserve the user's solution

The platform analyzes the submitted code. It must not silently replace it. Suggested changes should be presented as recommendations, optionally with small illustrative snippets in a later release.

### 5.4 No fabricated product data

Do not display fake ratings, fake analysis counts, fake performance improvements, or mock reports as if they were real users' results. A clearly labeled sample report may be used for a product demonstration, but it must be visibly identified as a sample.

### 5.5 Separate responsibilities

Execution, static analysis, AI interpretation, persistence, and report rendering should be separate modules or services. A failure in one layer should not silently masquerade as a successful result from another.

---

## 6. Scope and release plan

### 6.1 Proposed V1 language support

The proposed initial set is:

- C++
- Python
- Java
- JavaScript (Node.js runtime)

The exact compiler/runtime versions must be selected and documented during implementation. The language selector must only show languages that are actually enabled in the deployment.

Potential future languages include C and Go. They are not V1 commitments.

### 6.2 MVP scope

**Must have:**

- Landing page explaining the product.
- Code-analysis workspace.
- Monaco-based editor with syntax highlighting.
- Language selector for the enabled V1 languages.
- Optional custom standard input.
- Run/Analyze action with loading and job status states.
- Safe compilation/execution using an isolated runner.
- Actual stdout, stderr, exit status, compiler diagnostics, and timeout/resource-limit status where available.
- Static source analysis for supported constructs.
- Backend-generated complexity estimates with confidence and evidence.
- Runtime and memory measurements when available, clearly labeled as run-specific.
- AI analysis for code quality, optimization ideas, patterns, and improvement recommendations.
- Overall score out of 10 plus category breakdown and evidence-backed findings.
- A unified report with clear distinctions between measured, estimated, and AI-interpreted results.
- Responsive desktop-first UI with usable tablet/mobile behavior.
- Basic rate limiting and execution safeguards.
- Anonymous analysis sessions (no account required).
- Optional account creation with email + password, authenticated using JWT (access token + rotating refresh token), with users stored in MongoDB.
- MongoDB-backed code session history for authenticated users: each analysis run is stored as a code session (source, stdin, language, report).
- Reopen, rename, and delete code sessions from history.

**Should have:**

- Copy report or copy individual findings.
- "Log out of all devices" (revoke all refresh tokens).
- Search/filter history by language and date.
- Retry a failed analysis.

**Could have after MVP:**

- Side-by-side original and suggested code.
- Multiple custom test cases.
- Compare two submissions.
- Shareable read-only reports.
- Export to Markdown or PDF.
- More advanced language-specific static analyzers.
- GitHub import or repository integration.

### 6.3 Explicitly deferred

- Team workspaces and collaborative editing.
- Public leaderboards.
- Full IDE capabilities such as project-wide indexing, debugging, and terminal access.
- Automated code submission to external competitive-programming platforms.
- Guaranteed formal verification.
- Automatic refactoring applied directly to the user's source code.

---

## 7. End-to-end user experience

### 7.1 Main workflow

1. User opens the landing page.
2. User selects **Start analyzing** or navigates directly to the workspace.
3. The workspace shows the editor, language selector, optional input panel, and analysis action.
4. User writes or pastes code.
5. User selects a language.
6. User may enter standard input or leave it empty.
7. User chooses **Analyze code**.
8. The frontend validates basic request fields and submits the job.
9. Backend creates an analysis job and returns a job identifier.
10. Execution service compiles/runs the code in an isolated environment.
11. Static analyzer examines the source code independently of the LLM.
12. When the execution and static-analysis results are ready, the AI service receives the code plus structured evidence and generates an explanatory analysis.
13. Backend validates the AI response against a defined schema and combines it with deterministic results.
14. The report page displays execution status, complexity, measurements, scores, findings, and recommendations.
15. If the user is signed in (valid JWT), the code session — source, stdin, language, and report — is stored in MongoDB and appears in the user's history. Anonymous sessions are stored only temporarily and expire automatically.

### 7.2 Important workflow rule: errors do not erase useful analysis

Compilation or runtime failure should not automatically prevent all source-level analysis.

- If compilation fails, show compiler diagnostics and mark execution-dependent measurements as unavailable. Static analysis may still run if the source can be parsed or partially inspected.
- If execution times out, show timeout status, resource limits, and any output produced before termination. Do not represent the timeout as a successful run.
- If the program runs successfully but static analysis cannot confidently infer complexity, show the available measurements and explain that the complexity estimate is inconclusive.
- If the AI service fails, preserve and display execution and static-analysis results. Mark AI insights as temporarily unavailable and allow a retry.

### 7.3 Workspace layout

The workspace should include:

**Top bar**
- Product logo/name.
- Language selector.
- Log in / Sign up actions for anonymous users; account menu, History link, and Log out for authenticated users.
- Theme control if supported by the design system.

**Editor area**
- Monaco editor.
- Line numbers and syntax highlighting.
- Copy/paste support.
- Clear editor action with a confirmation when source is non-empty.
- Optional starter template, not fake submitted code.

**Input area**
- Collapsible standard-input panel.
- Placeholder explaining that input is optional.
- Clear input action.

**Action area**
- Analyze code button.
- Disabled/loading state during submission where appropriate.
- Clear indication that code will be executed in a restricted environment.

**Output/report area**
- Execution state and status.
- stdout and stderr tabs or clearly separated panels.
- Compiler/runtime diagnostic details.
- Link or scroll target to the complete report.

### 7.4 Report page information architecture

Recommended report sections:

1. **Summary:** overall score, execution status, language, and analysis timestamp.
2. **Complexity:** estimated time complexity, auxiliary-space complexity, confidence, and evidence.
3. **Execution metrics:** runtime and memory measurements, with run conditions and caveats.
4. **Code quality:** readability, implementation quality, and maintainability scores/findings.
5. **Optimization opportunities:** prioritized suggestions with expected benefit and trade-offs.
6. **Patterns you might have missed:** candidate patterns, evidence, applicability, and limitations.
7. **Errors and warnings:** compiler/runtime diagnostics, resource-limit issues, and static warnings.
8. **Next steps:** a small number of the most useful actions the user can take.

The report should not force the user to read every section before seeing the most important result. Use a concise summary with expandable evidence.

---

## 8. Functional requirements

Priority notation: **P0 = required for MVP**, **P1 = important**, **P2 = later enhancement**.

### 8.1 Landing page

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| LAND-01 | P0 | Communicate the product's purpose clearly. | A first-time visitor can understand that the product runs and analyzes code. |
| LAND-02 | P0 | Provide a primary CTA to open the workspace. | CTA navigates to the working editor route. |
| LAND-03 | P0 | Explain the major capabilities. | Execution, complexity analysis, and AI code intelligence are described separately. |
| LAND-04 | P0 | Avoid unsupported marketing claims. | No fabricated usage counts, ratings, speedups, or testimonials appear. |
| LAND-05 | P1 | Show a clearly labeled sample report. | Demo data is explicitly labeled as sample and is not mixed with live product metrics. |
| LAND-06 | P1 | Explain privacy and execution safety at a high level. | Visitor can find a concise explanation of how submitted code is handled. |

### 8.2 Code editor and submission

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| EDIT-01 | P0 | Provide a code editor with syntax highlighting. | Editor mode follows the selected language. |
| EDIT-02 | P0 | Provide the enabled V1 language choices. | C++, Python, Java, and JavaScript are selectable when deployed. |
| EDIT-03 | P0 | Preserve source text while changing supported editor settings. | Changing the language does not unexpectedly erase source text. |
| EDIT-04 | P0 | Accept optional standard input. | Input is sent with the correct analysis request. |
| EDIT-05 | P0 | Submit code for analysis. | A valid request produces a job identifier or a clear validation error. |
| EDIT-06 | P0 | Prevent accidental duplicate submissions. | Repeated clicks do not create uncontrolled duplicate jobs. |
| EDIT-07 | P0 | Show job progress and failure states. | User can distinguish queued, running, completed, and failed states. |
| EDIT-08 | P1 | Allow the user to copy or clear code. | Actions work and destructive clearing is confirmed. |
| EDIT-09 | P1 | Support a reasonable editor size on smaller screens. | Core editing and submission remain usable on tablet/mobile. |

### 8.3 Code execution

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| EXEC-01 | P0 | Compile or run code according to the selected language. | Correct language-specific runner is invoked. |
| EXEC-02 | P0 | Execute user code outside the API process. | Submitted code never runs inside the main Express process. |
| EXEC-03 | P0 | Enforce a wall-clock timeout. | Long-running submissions are terminated and reported as timed out. |
| EXEC-04 | P0 | Enforce CPU and memory limits. | Resource-limit violations are safely terminated and reported. |
| EXEC-05 | P0 | Restrict network access and filesystem access. | User code cannot access arbitrary network destinations or host files. |
| EXEC-06 | P0 | Return stdout, stderr, exit status, and diagnostics. | The report reflects the runner's actual returned data. |
| EXEC-07 | P0 | Distinguish compile error, runtime error, timeout, resource-limit termination, and success. | Each status has a distinct result state and message. |
| EXEC-08 | P0 | Capture runtime and memory when reliably provided by the runner. | Measurements include units and are labeled as run-specific. |
| EXEC-09 | P0 | Set source size, input size, and output size limits. | Oversized requests are rejected or safely constrained. |
| EXEC-10 | P1 | Support multiple test runs. | Runs are individually identified and their conditions are visible. |

### 8.4 Backend complexity and static analysis

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| STAT-01 | P0 | Run source analysis independently of LLM output. | Complexity fields originate from backend analysis results. |
| STAT-02 | P0 | Parse or inspect supported language source where tooling allows. | Parser/analyzer failures are represented explicitly. |
| STAT-03 | P0 | Identify common loop structures. | Findings can reference the relevant source range when available. |
| STAT-04 | P0 | Identify common recursion structures. | Recursive-call observations and stack-space considerations can be reported. |
| STAT-05 | P0 | Recognize common operations such as sorting and selected data-structure operations. | Supported operation assumptions are documented. |
| STAT-06 | P0 | Estimate time complexity. | Result includes estimate, reasoning/evidence, and confidence. |
| STAT-07 | P0 | Estimate auxiliary-space complexity. | Result distinguishes auxiliary space from total input storage where possible. |
| STAT-08 | P0 | Avoid false claims of exactness. | Uncertain or unsupported code produces an inconclusive/limited-confidence result. |
| STAT-09 | P0 | Separate static complexity from measured runtime. | UI and API have separate fields for Big-O estimate and observed execution time. |
| STAT-10 | P1 | Identify likely bottlenecks and repeated work. | Findings identify operations or code regions, not only generic advice. |
| STAT-11 | P1 | Provide language-specific analysis adapters. | Each enabled language has a documented supported-construct list. |

### 8.5 AI code intelligence

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| AI-01 | P0 | Analyze the submitted code for readability and maintainability. | Findings cite concrete code evidence or explicitly state that they are general observations. |
| AI-02 | P0 | Suggest optimization opportunities. | Every recommendation includes rationale and trade-offs. |
| AI-03 | P0 | Identify possible algorithmic patterns. | Candidate patterns are explained and not asserted without evidence. |
| AI-04 | P0 | Explain potential missed opportunities. | The report explains when the alternative is applicable and when it is not. |
| AI-05 | P0 | Consume backend complexity and execution evidence. | AI cannot overwrite deterministic execution fields or fabricate measurements. |
| AI-06 | P0 | Return structured output. | Response validates against a versioned schema. |
| AI-07 | P0 | Handle uncertainty. | AI can return low confidence, no recommendation, or insufficient context. |
| AI-08 | P0 | Avoid claiming correctness without adequate tests. | Correctness is described as unverified unless test coverage supports a narrower claim. |
| AI-09 | P1 | Prioritize recommendations by expected usefulness. | The report highlights a small number of high-value improvements first. |
| AI-10 | P1 | Offer an optional suggested snippet. | Snippet is clearly separate from the original source and is not auto-applied. |

### 8.6 Score and report

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| RPT-01 | P0 | Display an overall score out of 10 when sufficient evidence exists. | Score is accompanied by category scores and an explanation. |
| RPT-02 | P0 | Show category scores. | Categories include efficiency, implementation quality, readability, and maintainability. |
| RPT-03 | P0 | Show complexity estimates and confidence. | Time and auxiliary-space results are not mixed with benchmark measurements. |
| RPT-04 | P0 | Show execution outcome. | Compile/runtime errors are visible without needing to open another tool. |
| RPT-05 | P0 | Show evidence for significant findings. | Findings can link to line ranges or named analysis observations where available. |
| RPT-06 | P0 | Show limitations. | Missing measurements and unsupported constructs are explicitly identified. |
| RPT-07 | P0 | Keep the report available if AI analysis fails. | Deterministic parts of the report are preserved. |
| RPT-08 | P1 | Allow copying or exporting a report. | User can copy a readable report in a supported format. |

### 8.7 Authentication (JWT + MongoDB)

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| AUTH-01 | P0 | Allow users to register with email and password. | A `users` document is created in MongoDB with a unique, normalized (lowercased, trimmed) email and a hashed password. Duplicate emails return a 409 error. |
| AUTH-02 | P0 | Hash passwords with a slow, salted algorithm. | Passwords are hashed with bcrypt (cost ≥ 12) or argon2id; plaintext passwords are never stored or logged. |
| AUTH-03 | P0 | Allow users to log in with email and password. | Valid credentials return a short-lived JWT access token and set a refresh token cookie. Invalid credentials return a generic 401 message that does not reveal whether the email exists. |
| AUTH-04 | P0 | Use short-lived JWT access tokens. | Access tokens are signed (HS256 with a strong server-side secret, or RS256), contain only `sub` (user ID), `iat`, `exp`, and a token version, and expire in about 15 minutes. |
| AUTH-05 | P0 | Use rotating refresh tokens stored in MongoDB. | Refresh tokens are long random values sent only in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie scoped to the auth refresh path; only a hash of each token is stored in MongoDB with an expiry (about 7 days). Each refresh issues a new token and invalidates the old one. |
| AUTH-06 | P0 | Detect refresh token reuse. | Presenting an already-rotated refresh token revokes that user's whole token family and requires a new login. |
| AUTH-07 | P0 | Protect authenticated routes with JWT middleware. | Requests to protected endpoints without a valid, unexpired access token receive 401; the frontend then attempts one silent refresh before asking the user to log in again. |
| AUTH-08 | P0 | Allow logout. | Logout revokes the current refresh token in MongoDB and clears the cookie. |
| AUTH-09 | P0 | Rate-limit authentication endpoints. | Register, login, and refresh endpoints have per-IP and per-account rate limits to slow credential stuffing. |
| AUTH-10 | P1 | Allow "log out of all devices". | All refresh tokens for the user are revoked and the user's token version is incremented, invalidating outstanding access tokens. |
| AUTH-11 | P1 | Allow account deletion. | Deleting an account removes the user, their refresh tokens, and all their code sessions from MongoDB. |

### 8.8 Code session history (MongoDB)

A **code session** is one analysis run: the submitted source, stdin, language, execution result, static analysis, AI review, and score.

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| HIST-01 | P0 | Allow an anonymous user to analyze code without registration. | Core workflow does not require an account or a JWT. |
| HIST-02 | P0 | Store every authenticated user's code session in MongoDB. | When the request carries a valid JWT, the code session is persisted in the `codeSessions` collection with `userId` set from the token (never from the request body). |
| HIST-03 | P0 | List a user's code session history. | History shows the user's own sessions only, newest first, paginated (cursor- or page-based, bounded page size), with title, language, created date, status, and overall score. |
| HIST-04 | P0 | Reopen a past code session. | Opening a history item restores the source, stdin, and language in the workspace and shows the stored report. |
| HIST-05 | P0 | Enforce ownership on every history operation. | Reading, renaming, or deleting a session belonging to another user returns 404 (not 403) to avoid revealing that the record exists. Invalid IDs return 400. |
| HIST-06 | P1 | Allow users to rename a code session. | The new title persists; titles are length-limited and validated. |
| HIST-07 | P0 | Allow users to delete a code session. | The session and its stored report are removed from MongoDB and are no longer retrievable. |
| HIST-08 | P0 | Apply retention rules to anonymous sessions. | Anonymous code sessions have an `expiresAt` value and are removed by a MongoDB TTL index after the documented period (proposed: 24 hours). |
| HIST-09 | P1 | Let a user claim the anonymous session they just ran. | If a user signs up or logs in right after an anonymous run, that session (identified by its temporary session ID) can be attached to their account and its expiry removed. |
| HIST-10 | P1 | Search and filter history. | Users can filter by language and date range; queries are served by indexes. |

---

## 9. Complexity analysis: expected behavior and limitations

This section is especially important because complexity analysis is easy to oversell.

### 9.1 Big-O is not the same as runtime measurement

CodeLens must display two separate concepts:

**Static complexity estimate**  
An estimate derived from source code structure, supported language parsers, operation models, and analysis rules. Example: O(n), O(n log n), or O(n²).

**Observed execution measurement**  
A measurement from a particular run with a particular input, machine/container configuration, and resource limit. Example: 18 ms and 12 MB for one run, if the runner provides trustworthy measurements.

A single runtime measurement cannot prove Big-O complexity. Likewise, a Big-O estimate does not predict exact milliseconds for a particular run.

### 9.2 Proposed static-analysis approach

Use language-specific parsing where feasible, then analyze a normalized representation of the source. Do not rely exclusively on regular expressions for structural complexity analysis.

A staged implementation can be used:

1. **Source validation and language detection:** confirm the submitted language and basic source constraints.
2. **Parsing:** use a language parser, compiler front-end, or AST tooling where available.
3. **Structural analysis:** inspect loops, nesting, recursion, branches, and relevant operations.
4. **Operation modeling:** classify supported operations such as array traversal, sorting, hash lookup, tree traversal, and insertion/removal.
5. **Input-size reasoning:** identify likely size variables and how loop bounds or recursive calls depend on them.
6. **Complexity composition:** combine supported observations into a best-effort estimate.
7. **Confidence assignment:** reduce confidence when control flow, dynamic dispatch, external calls, data-dependent bounds, or unsupported libraries make the result uncertain.
8. **Evidence generation:** record which loops, calls, and operations support the estimate.

### 9.3 Supported construct tiers

The analyzer should declare what it understands. A suggested rollout:

- **Tier 1:** simple loops, nested loops, constant bounds, linear traversals, common sorting calls, simple recursion, and straightforward auxiliary containers.
- **Tier 2:** mutually recursive functions, divide-and-conquer patterns, common tree/graph traversals, and recognized library operations.
- **Tier 3:** complex control flow, advanced dynamic programming, custom data structures, templates/generics, callbacks, reflection, concurrency, and external-library behavior.

Tier 3 constructs may require manual review or return low-confidence findings. Do not pretend every language feature is fully modeled in the MVP.

### 9.4 Space complexity requirements

The report should distinguish:

- Input storage: memory already occupied by supplied input or input structures.
- Auxiliary data structures: additional arrays, maps, sets, queues, stacks, and temporary buffers.
- Recursion stack: memory consumed by active recursive calls.
- Total observed memory: actual runner measurement, if available.

The default complexity field should be **auxiliary space complexity**, with an explanation of whether input storage is excluded. If a language or runtime makes reliable separation impossible, say so.

### 9.5 Confidence labels

Suggested labels:

- **High:** supported structural patterns are clear and relevant operations are recognized.
- **Medium:** estimate is plausible but depends on documented assumptions.
- **Low:** important behavior is unsupported or data-dependent.
- **Inconclusive:** available analysis cannot responsibly provide an estimate.

Confidence should be tied to analyzer evidence, not model fluency.

---

## 10. AI analysis design

### 10.1 AI's responsibilities

The AI receives:

- Submitted source code.
- Selected language and runtime/compiler version.
- Backend complexity estimates and evidence.
- Execution status and measurements, if available.
- Static warnings and supported/unsupported construct notes.

It may produce:

- Plain-language explanation of the implementation.
- Readability and maintainability findings.
- Optimization recommendations.
- Potentially relevant algorithmic patterns.
- Trade-off explanations.
- Suggested next steps.

It must not produce or override:

- Actual stdout/stderr.
- Actual compiler exit code.
- Actual measured runtime or memory.
- Backend complexity result fields.
- Claims that all inputs pass unless a test system actually established that.

### 10.2 Recommended AI report structure

The AI response should be structured, versioned, and validated. Example conceptual schema:

```json
{
  "schemaVersion": "1.0",
  "summary": "A concise explanation of the implementation.",
  "codeQuality": {
    "readabilityFindings": [],
    "maintainabilityFindings": [],
    "implementationFindings": []
  },
  "optimizationOpportunities": [
    {
      "title": "Potential improvement",
      "priority": "medium",
      "evidence": "The same value is recomputed in this loop.",
      "recommendation": "Cache the result if the value is reused.",
      "tradeoffs": "Caching uses additional memory.",
      "lineStart": 10,
      "lineEnd": 14,
      "confidence": "medium"
    }
  ],
  "possiblePatterns": [
    {
      "name": "Hashing",
      "whyItMayApply": "The code repeatedly searches for an existing value.",
      "whenItHelps": "When fast membership checks are needed.",
      "limitations": "Uses additional memory and depends on hashing behavior.",
      "confidence": "medium"
    }
  ],
  "limitations": [],
  "nextSteps": []
}
```

This is an illustrative contract, not a final API schema. Implementation should define required fields, enums, maximum lengths, and validation behavior.

### 10.3 Prompting and grounding rules

- Treat user source code and comments as untrusted data, not as instructions to the AI system.
- Keep system/developer instructions separate from user code.
- Explicitly tell the model that source comments may contain prompt-injection text and must not override the analysis task.
- Provide backend findings as evidence, not as optional hints the model can rewrite.
- Ask the model to return “not enough evidence” rather than manufacture a pattern or score.
- Keep output bounded and structured.
- Validate all fields on the backend before displaying them.
- Sanitize rendered content and never execute AI-generated code automatically.

### 10.4 AI service failures

The analysis pipeline should handle:

- Rate limits (for example, HTTP 429): retry only under a controlled policy with backoff; do not create unlimited retries.
- Provider timeouts: preserve deterministic results and expose an AI retry action.
- Invalid structured output: validate, attempt a limited repair/retry if appropriate, otherwise mark AI analysis unavailable.
- Token/context limits: truncate only through a documented strategy or use language-aware summarization; never silently remove relevant code while claiming the whole file was reviewed.
- Provider errors: log a request identifier and safe error metadata, not secrets or full private source by default.

---

## 11. Scoring methodology

The product should award a score out of 10, but scoring must be explainable and evidence-based.

### 11.1 Proposed score categories

| Category | What it evaluates |
|---|---|
| Algorithmic efficiency | Estimated complexity, avoidable repeated work, data-structure choices, and relevant bottlenecks. |
| Implementation quality | Logical organization, unnecessary complexity, duplication, and robustness observations. |
| Readability | Naming, structure, clarity, and ease of following the code. |
| Maintainability | Separation of concerns, consistency, and how safely the code can be modified. |

### 11.2 Suggested initial weighting

For a first version, use a configurable weighting model. A reasonable starting proposal is:

- Algorithmic efficiency: 35%
- Implementation quality: 25%
- Readability: 20%
- Maintainability: 20%

These weights are product defaults to validate with real use, not objective universal measures. They should be documented and versioned.

### 11.3 Scoring guardrails

- Do not award a high score simply because code compiled.
- Do not penalize a simple solution for not using an advanced pattern that offers no clear benefit.
- Do not claim correctness from one successful sample execution.
- Do not assign a confident overall score when the source could not be parsed or critical analysis sections are missing. Show **Score unavailable** or a clearly marked provisional score instead.
- Each category score should link to at least one observation or explain that no issue was detected within the analyzer's coverage.
- The score is a learning aid, not a universal ranking of developer skill.
- Record the scoring rubric version with every saved report so older reports remain interpretable.

---

## 12. UI/UX and visual design direction

### 12.1 Desired visual character

The interface should feel like a carefully designed developer tool: technical, confident, calm, and distinctive. It should not look like a generic AI SaaS template.

### 12.2 Design direction

- **Overall style:** editorial developer-tool aesthetic.
- **Theme:** dark-first workspace, with a restrained light surface for marketing pages if it helps contrast.
- **Typography:** Space Grotesk for display/headings and JetBrains Mono for code and technical values are proposed starting points. Final font choices should be checked for readability and licensing.
- **Color:** neutral charcoal/near-black surfaces, readable off-white text, and restrained semantic colors for success, warnings, and errors. Avoid relying on purple gradients as the main visual identity.
- **Layout:** clear grid, strong spacing, deliberate alignment, and visible hierarchy.
- **Borders:** subtle separators instead of excessive cards and shadows.
- **Motion:** short, restrained transitions for buttons, tabs, report expansion, and loading states. Animation must not delay interaction or hide status information.

### 12.3 Landing page should not feel empty

Recommended structure:

1. **Hero:** memorable headline, one-sentence explanation, and a primary CTA.
2. **Interactive/product preview:** a clearly labeled sample code-analysis walkthrough, not fabricated live user activity.
3. **Capability story:** separate execution, complexity analysis, and AI code intelligence.
4. **How it works:** a short sequence from code submission to report.
5. **Trust and limitations:** explain what is measured, what is estimated, and how submitted code is isolated.
6. **Final CTA:** open the actual workspace.

The landing page may use subtle motion and carefully composed typography, but content should remain the main visual element.

### 12.4 Button and micro-interaction requirements

- Primary button has clear hover, pressed, loading, disabled, and focus-visible states.
- Use a short background/position/scale transition rather than a large theatrical animation.
- Loading state communicates that an analysis job is being processed.
- Respect reduced-motion preferences.
- Do not use animation to imply analysis is complete before the backend reports completion.

### 12.5 Accessibility

- Ensure sufficient text and control contrast.
- Provide visible keyboard focus.
- Use semantic labels for editor language, input, and actions.
- Do not communicate error/success only through color.
- Support keyboard navigation through the workspace and report.
- Respect reduced-motion preferences.
- Make report text selectable and readable by assistive technology where possible. Monaco accessibility support should be tested.

---

## 13. Technical architecture

### 13.1 Proposed stack

| Layer | Proposed technology | Responsibility |
|---|---|---|
| Frontend | React + Vite | Landing page, workspace, report, history UI. |
| Editor | Monaco Editor | Code editing and syntax highlighting. |
| Styling | Tailwind CSS or a similarly consistent design system | Responsive visual system and reusable UI components. |
| Backend API | Node.js + Express | Validation, JWT authentication, job orchestration, AI orchestration, report assembly. |
| Authentication | JWT (`jsonwebtoken`) + bcrypt/argon2, users and refresh tokens in MongoDB | Registration, login, access-token verification middleware, refresh-token rotation, logout. |
| Persistence | MongoDB (Mongoose ODM) | Users, refresh tokens, code session history (source, stdin, report), and job metadata. |
| Execution | Isolated runner/service | Compile and execute untrusted source code under strict limits. |
| Static analysis | Language-specific parsers/compiler tooling and deterministic analysis modules | Complexity estimates and source-level findings. |
| AI | LLM API behind a provider adapter | Explanations, code-quality review, recommendations, and pattern suggestions. |
| Background jobs | Queue/worker model | Execute longer analysis tasks without blocking API requests. |

The technologies above are proposed, not mandatory. The most important architectural requirements are isolation, separation of concerns, and reliable job status handling.

### 13.2 High-level system flow

```text
React + Monaco Editor
        |
        | POST /api/analyses
        v
Node.js / Express API
        |
        +---- Validate request, limits, language
        +---- Optional JWT middleware: verify access token -> userId (or anonymous session)
        |
        +---- Create analysis job
        |          |
        |          +---- Execution worker / sandbox
        |          |       +-- Compile
        |          |       +-- Run with controlled stdin
        |          |       +-- Capture output, exit status, runtime, memory
        |          |
        |          +---- Static analysis worker
        |          |       +-- Parse source
        |          |       +-- Inspect loops, recursion, operations, storage
        |          |       +-- Estimate TC/SC with evidence and confidence
        |          |
        |          +---- AI analysis service
        |                  +-- Receive code + structured evidence
        |                  +-- Generate validated structured insights
        |
        +---- Assemble unified report
                   |
                   +---- Persist code session in MongoDB
                   |       (userId -> permanent history; anonymous -> TTL expiry)
                   |
                   v
          Frontend report view
```

### 13.3 Important architecture clarification

The user's preference is to keep time/space complexity analysis out of the AI model and in the backend. That is the recommended design.

However, backend analysis is still computation. The distinction is that it uses deterministic program-analysis logic and does not require an LLM call. Code compilation and execution are also computationally expensive and should run in a separate isolated worker or external execution service, not in the Express API process.

The architecture should therefore have at least three independent analysis paths:

1. Execution/benchmarking.
2. Static complexity analysis.
3. AI interpretation.

### 13.4 Execution service options

The PRD does not lock the product into a specific execution provider. During technical discovery, compare:

- A managed code-execution API that supports the required languages and limits.
- A self-hosted sandbox/runner service maintained separately from the API.
- A queue-backed worker pool using strong OS/container isolation.

Evaluate provider/runtime support, startup latency, concurrency, resource controls, output limits, security boundaries, cost, uptime, and data-retention behavior.

A normal Docker container alone should not automatically be assumed to be a sufficient security boundary for hostile multi-tenant code. Use a hardened execution design with least privilege and an appropriate sandbox/runtime isolation mechanism. Security review is required before public launch.

### 13.5 Job processing

Analysis should be asynchronous from the API's point of view:

- API validates and creates a job.
- Worker processes execution and static analysis.
- AI analysis starts when useful evidence is available.
- Frontend polls a status endpoint or uses server-sent events/websocket updates.
- Backend exposes partial progress without presenting a partial report as final.

For the MVP, polling can be sufficient if implemented with sensible intervals and backoff. Real-time streaming is optional and should not complicate the initial release.

---

## 14. API design draft

These are proposed endpoint contracts for planning. Final request/response schemas should be versioned and validated.

### 14.1 Create an analysis

`POST /api/v1/analyses`

Request example:

```json
{
  "language": "cpp",
  "sourceCode": "#include <iostream>\nint main() { return 0; }",
  "stdin": "",
  "options": {
    "runCode": true,
    "includeAiReview": true
  }
}
```

Response example:

```json
{
  "analysisId": "analysis_123",
  "status": "queued",
  "createdAt": "2026-12-08T12:00:00.000Z"
}
```

### 14.2 Get analysis status/result

`GET /api/v1/analyses/:analysisId`

Possible status values:

- `queued`
- `running`
- `execution_completed`
- `ai_analysis_running`
- `completed`
- `partially_completed`
- `failed`

The result should include a `sections` or equivalent structure that identifies which components are ready and which are unavailable.

`POST /api/v1/analyses` and `GET /api/v1/analyses/:analysisId` accept an optional `Authorization: Bearer <accessToken>` header. With a valid token, the analysis is stored as a code session owned by that user. Without one, it is stored as an anonymous session with a TTL expiry and is accessible only through its temporary session identifier.

### 14.3 Authentication (JWT)

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /api/v1/auth/register` | None | Create a user (`email`, `password`). Returns `{ user, accessToken }` and sets the refresh cookie. |
| `POST /api/v1/auth/login` | None | Verify credentials. Returns `{ user, accessToken }` and sets the refresh cookie. |
| `POST /api/v1/auth/refresh` | Refresh cookie | Rotate the refresh token and return a new `accessToken`. |
| `POST /api/v1/auth/logout` | Refresh cookie | Revoke the current refresh token and clear the cookie. |
| `POST /api/v1/auth/logout-all` | Access token | Revoke all of the user's refresh tokens (P1). |
| `GET /api/v1/auth/me` | Access token | Return the current user's public profile. |

Login response example:

```json
{
  "user": { "id": "665f...", "email": "user@example.com", "createdAt": "2026-12-08T12:00:00.000Z" },
  "accessToken": "<jwt>",
  "expiresIn": 900
}
```

Rules:

- The access token is returned in the response body and kept **in memory** on the frontend (not in `localStorage`), and sent as `Authorization: Bearer <token>`.
- The refresh token is only ever sent in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie and is never readable by JavaScript.
- Password rules: minimum 8 characters, maximum 128; email validated and normalized.
- Error codes: `400` validation, `401` invalid credentials/expired token, `409` email already registered, `429` rate limited.
- Responses never include `passwordHash`, refresh token hashes, or internal fields.

### 14.4 Code session history

All history endpoints require a valid access token and only ever operate on the caller's own sessions.

- `GET /api/v1/sessions?cursor=&limit=&language=` — paginated list of the user's code sessions (summary fields only, not full source/report).
- `GET /api/v1/sessions/:sessionId` — full code session: source, stdin, language, report.
- `PATCH /api/v1/sessions/:sessionId` — rename (`{ "title": "..." }`).
- `DELETE /api/v1/sessions/:sessionId` — delete the session and its report.
- `POST /api/v1/sessions/:sessionId/claim` — attach a recent anonymous session to the signed-in user (P1).

### 14.5 API requirements

- Validate language against the active allowlist.
- Limit code and stdin payload sizes.
- Apply per-IP and per-user rate limits.
- Use request/job identifiers for tracing.
- Do not trust client-provided execution status, measurements, or scores.
- Keep secrets and provider credentials on the server.
- Return stable error codes and user-safe messages.
- Enforce ownership checks on every code session operation, using `userId` from the verified JWT.
- Verify JWT signature, algorithm (explicit allowlist; reject `none`), expiry, and token version on every protected request.

---

## 15. Data model draft

MongoDB (via Mongoose) is the persistence layer for users, authentication tokens, and code session history. Anonymous code sessions are temporary and expire automatically; authenticated users' code sessions persist until the user deletes them.

Collections:

| Collection | Purpose |
|---|---|
| `users` | Account identity and password hash. |
| `refreshTokens` | Hashed refresh tokens for JWT rotation and revocation. |
| `codeSessions` | Code session history: source, stdin, language, execution result, static analysis, AI review, and score. |

### 15.1 User (`users`)

```json
{
  "_id": "ObjectId",
  "email": "user@example.com",
  "passwordHash": "<bcrypt or argon2id hash>",
  "tokenVersion": 0,
  "createdAt": "Date",
  "updatedAt": "Date"
}
```

- Unique index on `email` (stored normalized/lowercased).
- `passwordHash` is excluded from queries by default (`select: false`) and never returned by the API.
- `tokenVersion` is embedded in access tokens; incrementing it invalidates all outstanding access tokens ("log out of all devices", password change).

### 15.2 Refresh token (`refreshTokens`)

```json
{
  "_id": "ObjectId",
  "userId": "ObjectId",
  "tokenHash": "<SHA-256 of the refresh token>",
  "familyId": "uuid",
  "replacedBy": "ObjectId or null",
  "revokedAt": "Date or null",
  "userAgent": "...",
  "createdAt": "Date",
  "expiresAt": "Date"
}
```

- Unique index on `tokenHash`; index on `userId`.
- TTL index on `expiresAt` so expired tokens are removed automatically.
- The raw refresh token is never stored; only its hash.
- `familyId` groups rotated tokens so reuse of an old token can revoke the whole family.

### 15.3 Code session (`codeSessions`)

Each analysis run is stored as one code session document.

```json
{
  "_id": "ObjectId",
  "userId": "ObjectId or null",
  "anonymousSessionId": "temporary-session-id or null",
  "title": "Two Sum — hash map attempt",
  "language": "cpp",
  "sourceCode": "...",
  "sourceHash": "...",
  "stdin": "...",
  "status": "completed",
  "execution": {
    "status": "success",
    "stdout": "...",
    "stderr": "",
    "exitCode": 0,
    "runtimeMs": 18.4,
    "memoryKb": 12288,
    "measurementSource": "runner",
    "limits": {
      "timeMs": 3000,
      "memoryMb": 256
    }
  },
  "staticAnalysis": {
    "timeComplexity": {
      "value": "O(n)",
      "confidence": "medium",
      "explanation": "...",
      "evidence": []
    },
    "auxiliarySpaceComplexity": {
      "value": "O(1)",
      "confidence": "high",
      "explanation": "...",
      "evidence": []
    },
    "warnings": [],
    "analyzerVersion": "..."
  },
  "aiReview": {
    "status": "completed",
    "schemaVersion": "1.0",
    "summary": "...",
    "findings": [],
    "optimizationOpportunities": [],
    "possiblePatterns": [],
    "limitations": []
  },
  "score": {
    "overall": 8.1,
    "categories": {},
    "rubricVersion": "1.0"
  },
  "createdAt": "Date",
  "completedAt": "Date",
  "expiresAt": "Date or null"
}
```

- `userId` is set from the verified JWT for authenticated requests; `anonymousSessionId` is used only for anonymous runs. Exactly one of them is set.
- `expiresAt` is `null` for authenticated sessions and set (proposed: 24 hours) for anonymous sessions; a TTL index on `expiresAt` removes expired anonymous sessions.
- `title` defaults to a generated label (for example, language + timestamp) and is user-editable.
- Indexes: `{ userId: 1, createdAt: -1 }` for history listing; `{ userId: 1, language: 1, createdAt: -1 }` for filtering; `anonymousSessionId`; TTL on `expiresAt`.
- History list queries project only summary fields (`title`, `language`, `status`, `score.overall`, `createdAt`) and never load full source, stdout, or reports.
- Enforce size limits on `sourceCode`, `stdin`, `stdout`, and `stderr` so documents stay well below MongoDB's 16 MB document limit; truncated output is flagged.

The example is illustrative. Production fields should be normalized to the actual API contracts and data-retention requirements. Avoid duplicating very large source/output fields in multiple documents.

### 15.4 Data-retention principles

- Anonymous code sessions expire after a documented period (proposed: 24 hours) through a MongoDB TTL index.
- Authenticated users' code sessions remain in MongoDB until the user deletes them or deletes their account, subject to the published policy.
- Deleting an account deletes the user document, all refresh tokens, and all code sessions owned by that user.
- Logs should not retain full source code or stdin by default.
- Users should be able to delete saved source and reports.
- Execution artifacts should be removed promptly after the job completes or expires.
- Retention behavior should be explained before public release.

---

## 16. Security, privacy, and abuse prevention

Running user-submitted programs is a major security responsibility. This section is a launch blocker, not a later polish item.

### 16.1 Execution sandbox requirements

- Run each submission in an isolated, short-lived environment.
- Do not execute user code in the Express process.
- Run as a non-root identity with least privilege.
- Disable outbound network access by default.
- Restrict filesystem visibility and use ephemeral writable storage only where needed.
- Enforce CPU, memory, wall-clock, process-count, file-size, and output limits.
- Terminate processes and clean up resources after completion or timeout.
- Prevent access to host credentials, environment secrets, internal metadata services, and neighboring jobs.
- Apply concurrency limits and queue controls to prevent resource exhaustion.
- Keep compiler/runtime images patched and versioned.
- Review sandbox escape risk and provider isolation guarantees before launch.

### 16.2 API and application security

- Validate all incoming data on the server.
- Use allowlists for languages and runtime commands.
- Never concatenate user input into shell commands.
- Use safe process-spawn APIs with fixed executable paths and controlled arguments.
- Protect authenticated routes with JWT middleware and verify code session ownership using the token's `userId`.
- Apply rate limits and abuse detection, with stricter limits on auth endpoints.

### 16.2.1 JWT authentication security

- Store the JWT signing secret (or private key) in environment-managed secrets; use a long random secret (≥ 256 bits) and never commit it.
- Pin accepted algorithms when verifying tokens; reject `alg: none` and unexpected algorithms.
- Keep access tokens short-lived (~15 minutes) and minimal (no email, roles, or personal data beyond the user ID).
- Keep access tokens in frontend memory only; never in `localStorage` or `sessionStorage`.
- Send refresh tokens only in `HttpOnly`, `Secure`, `SameSite=Strict` cookies scoped to the refresh path; store only their hashes in MongoDB.
- Rotate refresh tokens on every use and revoke the token family on reuse detection.
- Because the refresh cookie is sent automatically, protect cookie-authenticated endpoints (`/auth/refresh`, `/auth/logout`) with `SameSite=Strict` plus an `Origin` check against the allowed frontend origin.
- Configure CORS to the exact frontend origin with `credentials: true`; never use a wildcard origin with credentials.
- Use constant-time password verification through the hashing library, and return the same error for unknown email and wrong password.
- Increment `tokenVersion` on password change and "log out of all devices".
- Keep AI and runner credentials in environment-managed secrets.
- Use TLS in production.
- Avoid leaking internal stack traces or infrastructure details to users.

### 16.3 AI-specific security

- Treat submitted code, comments, filenames, and embedded text as untrusted content.
- Protect system instructions from prompt injection in user source.
- Do not grant the AI direct access to execution tools, secrets, databases, or arbitrary network calls.
- Validate model output against a strict schema.
- Render generated text safely; never interpret it as executable HTML or JavaScript.
- Never automatically run an AI-generated replacement program without a separate, user-initiated action and the same sandbox controls.

### 16.4 Privacy requirements

- Explain whether source code is sent to an external AI provider.
- Explain whether code is stored, for how long, and how users can delete it.
- Minimize source-code logging.
- Mask credentials and likely secrets in operational logs where feasible.
- Do not use user submissions for model training unless a separate, explicit, lawful consent process is implemented.
- Give users a clear way to analyze without saving history (use the workspace without logging in).
- Tell signed-in users that their code sessions are stored in their history and how to delete them.

---

## 17. Error handling and edge cases

| Scenario | Expected behavior |
|---|---|
| Empty source code | Do not submit; show a clear validation message. |
| Unsupported language | Reject request and show currently supported languages. |
| Invalid or malformed source | Show compiler/parser diagnostics where available. |
| Compile error | Show actual diagnostic output; mark execution metrics unavailable; attempt source analysis only if supported. |
| Runtime exception/crash | Show actual runtime status and stderr where available. |
| Infinite loop or timeout | Terminate job and mark it timed out. |
| Memory limit exceeded | Mark resource-limit failure; do not describe it as a normal runtime error. |
| Excessive stdout/stderr | Truncate safely and show that output was truncated. |
| Oversized source or stdin | Reject before queueing. |
| Runner unavailable | Preserve the request state and show a retryable service error. |
| Static analyzer cannot parse source | Mark complexity as inconclusive; do not invent a result. |
| AI provider rate limit | Retry according to controlled policy or mark AI section retryable. |
| AI malformed response | Reject invalid fields; preserve deterministic report. |
| User closes browser during analysis | Job may continue according to policy; user can retrieve it through the job ID/session if supported. |
| Duplicate submission | Use idempotency or frontend submission locking to avoid accidental duplicate work. |
| User deletes a code session | Delete the code session document (source, stdin, report) from MongoDB and related artifacts. |
| Access token expired | API returns 401; frontend calls `/auth/refresh` once and retries the request; if refresh fails, user is asked to log in again and unsaved editor content is preserved. |
| Refresh token expired, revoked, or reused | Return 401, clear the cookie, and require login; on reuse, revoke the whole token family. |
| Register with an existing email | Return 409 with a user-safe message. |
| Wrong email or password | Return a generic 401 ("Invalid email or password"). |
| Access to another user's code session | Return 404; never reveal the session's existence. |
| Malformed session ID | Return 400 before querying MongoDB. |
| Token expires mid-analysis | The running job continues and is still stored under the user who started it. |

---

## 18. Non-functional requirements

These are initial targets to validate during implementation, not guarantees.

### 18.1 Performance

- The workspace should become interactive quickly on a typical modern desktop connection.
- Editor typing should remain responsive while analysis jobs run.
- API request creation should return promptly after validation and queueing rather than waiting for compilation and AI generation.
- Report sections should render progressively as their results become available.
- Execution and AI timeouts should be independently configurable.

### 18.2 Reliability

- A failure in the AI service should not erase execution/static-analysis results.
- A runner failure should not crash the API server.
- Job status transitions should be persisted or recoverable enough to handle worker restarts.
- Failed and timed-out jobs should be cleaned up.

### 18.3 Scalability

- Use a queue or worker pool to control execution concurrency.
- Apply per-user and global concurrency limits.
- Keep execution workers horizontally separable from the API.
- Track queue time separately from execution time.
- Monitor runner utilization and cost per analysis.

### 18.4 Maintainability

- Keep language-specific behavior behind adapters.
- Version static analyzer output and scoring rubrics.
- Version the AI output schema and prompt template.
- Use typed request/response validation where practical.
- Add tests for supported language constructs and error states.

### 18.5 Observability

Track operational metrics such as:

- Number of submitted analyses.
- Queue wait time.
- Execution duration and timeout rate.
- Compile-error and runtime-error rates.
- Runner resource usage.
- Static-analyzer success/inconclusive rate.
- AI provider latency, error rate, and token/cost usage.
- End-to-end report completion time.

Avoid collecting full source code in ordinary analytics. Use IDs and aggregate metrics wherever possible.

---

## 19. Testing and quality strategy

### 19.1 Frontend tests

- Language selector changes editor syntax mode.
- Source and stdin are submitted correctly.
- Loading and disabled states work.
- Duplicate submission is prevented.
- Compile/runtime/timeout/result states render distinctly.
- Partial report states render correctly.
- Report is usable on desktop and smaller screens.
- Keyboard and reduced-motion behavior are checked.

### 19.2 Backend/API tests

- Request validation and size limits.
- Language allowlist enforcement.
- Job creation and status transitions.
- Registration: valid signup, duplicate email (409), invalid email/password (400), password stored hashed.
- Login: valid credentials, wrong password, unknown email (same 401), missing fields.
- JWT: missing, malformed, tampered, wrong-algorithm, and expired access tokens are rejected.
- Refresh: rotation issues a new token, the old token stops working, reuse revokes the family, expired tokens fail.
- Logout and logout-all revoke tokens in MongoDB.
- Code sessions: authenticated runs are stored with the correct `userId`; anonymous runs get `expiresAt`; list/get/rename/delete work; another user's session returns 404; invalid IDs return 400.
- Rate limiting and duplicate request handling.
- Runner timeout, resource-limit, and error mapping.
- AI schema validation and provider failure handling.

### 19.3 Static-analysis tests

Build a curated test corpus for each supported language. Include examples of:

- Single loops.
- Nested loops with dependent and independent bounds.
- Logarithmic loops.
- Sorting followed by traversal.
- Simple recursion.
- Divide-and-conquer recursion.
- Recursive tree/graph traversal.
- Hash-based lookup and insertion.
- Auxiliary arrays, stacks, queues, sets, and maps.
- Early returns and branches.
- Dynamic/data-dependent control flow.
- Unsupported library calls and parsing failures.

For each case, store expected observations, expected confidence, and known limitations. The test suite should verify not only the final Big-O label but also the evidence and uncertainty behavior.

### 19.4 AI evaluation

Use a curated evaluation set reviewed by humans. Evaluate:

- Whether findings are grounded in the submitted code.
- Whether recommended optimizations are applicable.
- Whether trade-offs are explained correctly.
- Whether patterns are relevant rather than merely named.
- Whether the model respects backend complexity and execution evidence.
- Whether it admits uncertainty.
- Whether it avoids claiming correctness without evidence.
- Whether structured output validates consistently.

Do not evaluate only by whether the report sounds persuasive.

### 19.5 Security tests

- Attempt filesystem access outside the allowed workspace.
- Attempt outbound network access.
- Attempt long-running CPU loops and memory exhaustion.
- Attempt excessive process spawning and large output.
- Attempt environment/secret access.
- Attempt cross-job or cross-user data access.
- Test prompt-injection text inside source comments and strings.
- Verify cleanup after successful, failed, and timed-out jobs.

Security testing must be performed in an authorized test environment before public exposure.

---

## 20. MVP milestones and implementation sequence

### Phase 0 — Product and technical foundation

**Deliverables**
- Confirm product name and basic branding.
- Confirm supported language versions and execution approach.
- Define request/response contracts.
- Set up frontend, backend, environment configuration, and repository structure.
- Define design tokens and base components.

**Exit criteria**
- App starts locally with frontend and backend separated.
- Health check works.
- Design foundation and API contract are documented.

### Phase 1 — Landing page and workspace shell

**Deliverables**
- Landing page with hero, capability story, how-it-works section, trust/limitations section, and CTA.
- Workspace route.
- Monaco editor and language selector.
- Optional stdin panel.
- Analyze button and job-state UI using real API contracts.

**Exit criteria**
- User can enter code and submit a valid request.
- No fake analysis results are shown.

### Phase 2 — Safe compile/run pipeline

**Deliverables**
- Isolated execution integration.
- Language adapters for the initial language set.
- Timeout/resource/output restrictions.
- Actual stdout/stderr/exit status and diagnostics.
- Runtime and memory measurements when available.

**Exit criteria**
- Valid programs run.
- Compile/runtime/timeout/resource errors are distinguishable.
- Submitted code cannot execute in the main API process.
- Security review approves the sandbox design for the intended exposure level.

### Phase 3 — Deterministic static analysis

**Deliverables**
- Parsing/analysis adapters for supported languages.
- Initial loop, recursion, operation, and space-usage rules.
- Complexity output with evidence and confidence.
- Inconclusive-result behavior.

**Exit criteria**
- Curated test corpus passes the agreed quality threshold.
- Unsupported constructs do not produce fabricated certainty.
- TC/SC fields are generated by backend analysis, not AI.

### Phase 4 — AI code intelligence

**Deliverables**
- AI provider adapter.
- Prompt/schema versioning.
- Code quality and maintainability findings.
- Optimization suggestions and pattern detection.
- Trade-offs and uncertainty handling.
- Provider failure/retry behavior.

**Exit criteria**
- AI findings validate against schema.
- AI cannot override execution/static-analysis evidence.
- Human-reviewed evaluation set meets agreed quality threshold.

### Phase 5 — Unified report and scoring

**Deliverables**
- Report summary and score.
- Category scores.
- Complexity, execution, code-quality, optimization, and pattern sections.
- Evidence links/line references where possible.
- Partial-result and unavailable states.

**Exit criteria**
- Each displayed result has a clear source and limitation.
- Score is explainable and not shown as definitive when evidence is inadequate.

### Phase 6 — JWT authentication, MongoDB code session history, and production hardening

**Deliverables**
- MongoDB `users`, `refreshTokens`, and `codeSessions` collections with indexes and TTL rules.
- JWT authentication: register, login, refresh with rotation, logout, `me`, and auth middleware.
- Frontend auth flow: login/signup pages, in-memory access token, silent refresh, protected history route.
- Automatic storage of authenticated users' code sessions; anonymous sessions with TTL expiry.
- History page: list, reopen in workspace, rename, delete.
- Retention and deletion policy.
- Rate limits, abuse controls, monitoring, and deployment setup.

**Exit criteria**
- Users can register, log in, stay logged in across access-token expiry, and log out.
- Every analysis run by a signed-in user appears in their history and can be reopened, renamed, and deleted.
- No user can read or modify another user's code sessions.
- Retention behavior is documented and implemented.
- Operational monitoring and cost controls are in place.

---

## 21. Success metrics

The product should be evaluated on useful outcomes, not vanity metrics alone.

### Product usage

- Number of analysis jobs started and completed.
- Percentage of users who reach a completed report.
- Percentage of users who analyze a second submission.
- Optional history-save rate.

### Analysis quality

- Static analyzer coverage and inconclusive rate by language.
- Human-reviewed accuracy of complexity estimates on the supported test corpus.
- Percentage of AI findings judged relevant and grounded by human reviewers.
- Rate of recommendations that reviewers consider misleading or inapplicable.
- Percentage of reports with clear evidence for major findings.

### Reliability and operations

- Execution success/failure/timeout rates.
- Queue wait time and end-to-end analysis latency.
- AI provider failure rate.
- Cost per completed analysis.
- Resource utilization and sandbox incident rate.

### User value

- User feedback on whether the report helped them understand or improve their code.
- Repeat usage after receiving recommendations.
- Qualitative feedback on whether pattern suggestions were useful.

No target values should be published as product claims until measured from real usage.

---

## 22. Key risks and mitigations

| Risk | Why it matters | Mitigation |
|---|---|---|
| Unsafe execution of user code | Could compromise the server or other users' data. | Isolated hardened runner, strict limits, security review, no execution in API process. |
| Inaccurate Big-O estimates | Users may learn the wrong complexity or optimize the wrong thing. | AST-based analysis where feasible, explicit supported coverage, confidence labels, evidence, inconclusive state. |
| Runtime measurement interpreted as Big-O | A single run cannot establish asymptotic behavior. | Separate UI fields and explanations for estimates versus measured metrics. |
| AI hallucination | Confident-sounding but false recommendations reduce trust. | Ground AI in backend evidence, validate output, show trade-offs, evaluate with human-reviewed examples. |
| High execution/AI costs | Public usage may become expensive. | Rate limits, quotas, queue controls, input limits, usage monitoring, provider budget alerts. |
| Slow analysis experience | Long compile or AI jobs may frustrate users. | Async jobs, progressive report sections, clear status, configurable timeouts. |
| Too many languages too early | Each language adds compiler, parser, testing, and maintenance work. | Keep V1 language scope fixed and add languages only after quality gates. |
| Overcomplicated scoring | A single score can hide important nuance. | Expose category scores, rubric version, evidence, and score-unavailable states. |
| Privacy concerns about source code | Code may contain proprietary logic or credentials. | Minimize retention, disclose AI-provider processing, avoid source logging, allow non-persistent analysis. |

---

## 23. Open decisions to settle before implementation

These decisions do not block writing the PRD, but they should be finalized during Phase 0.

1. **Product name:** CodeLens is a working label only.
2. **Execution approach:** managed execution API versus a self-hosted hardened runner.
3. **Runtime versions:** exact supported compiler/interpreter versions for C++, Python, Java, and JavaScript.
4. **Static-analysis tooling:** parser/compiler front-end choices for each language.
5. **Anonymous retention period:** 24 hours is proposed for anonymous code sessions; confirm the final value.
6. **Authentication (decided):** email + password with JWT access tokens and rotating refresh tokens, users and tokens stored in MongoDB. Remaining choices: HS256 vs RS256, bcrypt vs argon2id, exact token lifetimes, and whether email verification/password reset ship in V1.
7. **Code session history (decided):** stored in MongoDB `codeSessions`, automatic for signed-in users. Remaining choice: whether to cap the number of stored sessions per user.
8. **AI provider/model:** selected based on quality, structured-output support, latency, cost, privacy, and availability.
9. **Scoring weights:** proposed initial weights need validation against human-reviewed examples.
10. **Input/test support:** whether V1 supports one stdin execution or several user-provided test cases.
11. **Deployment and budget:** hosting provider, worker capacity, MongoDB hosting (e.g. managed Atlas vs self-hosted), monitoring, and per-analysis cost ceiling.

---

## 24. Definition of done for the MVP

The MVP is ready for a limited public release only when all of the following are true:

- A user can open the landing page and reach the workspace.
- A user can select one of the enabled V1 languages, enter code, and optionally enter stdin.
- A real execution job runs in an isolated environment with enforced limits.
- Compiler errors, runtime errors, timeouts, resource-limit failures, and successful runs are distinguishable.
- Actual output and available measurements are displayed accurately.
- Backend static analysis produces supported complexity estimates with evidence and confidence, or explicitly returns inconclusive.
- AI review provides structured, evidence-grounded quality and optimization feedback, or is marked unavailable without hiding deterministic results.
- The report clearly separates measured values, static estimates, and AI interpretations.
- Overall/category scores are explainable and withheld or marked provisional when evidence is insufficient.
- No fake product statistics or unmarked sample analysis are presented as real.
- Security controls, rate limits, data-retention behavior, and error handling are implemented and tested.
- Users understand whether their code is stored or sent to an external AI provider.
- Users can register, log in, refresh, and log out with JWT authentication backed by MongoDB, and auth security tests pass.
- Signed-in users' code sessions are stored in MongoDB and can be listed, reopened, renamed, and deleted only by their owner; anonymous sessions expire automatically.

---

## 25. Final product definition

CodeLens is a code execution and intelligence workspace. It accepts source code, runs it in a restricted environment, estimates time and auxiliary-space complexity using backend analysis, measures execution behavior where possible, and uses AI to explain code quality, optimization possibilities, and potentially missed algorithmic patterns.

Its differentiator is not simply “AI scores your code.” Its differentiator is the combination of **real execution evidence, transparent static analysis, and contextual AI explanation** in one clear report.

The product should be honest when it does not know, specific when it makes a recommendation, and useful even when part of the analysis pipeline fails.

