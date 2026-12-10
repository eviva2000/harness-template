# Acceptance criteria: Next.js + Postgres harness template

Status: agreed scope, v1, revision 4. All decisions confirmed. No implementation yet.

Each criterion has an ID so commits, PRs and tests can point to it. A criterion passes only when the check described in it can be run and gets the stated result.

## 0. Scope

**In scope:** a GitHub template repository with a one-time init step, the Next.js app skeleton, Postgres, a dev container with a network allowlist, Claude Code installed inside it, AGENTS.md, a test-gate hook, a secrets hook and a GitHub Actions gate.

**Out of scope for v1:** auth, deployment, a UI kit, observability, a production Dockerfile, end-to-end (Playwright) tests, keeping derived projects in sync with later template changes, and GitHub Codespaces support.

**Main use case:** an AI agent runs unattended inside the dev container (for example, without permission prompts). The container boundary, the network allowlist and the secrets hook are security controls for that case. They are not conveniences.

---

## 1. Creating a project from the template

- **AC-1.1** The repository is marked as a GitHub template repository. "Use this template" produces a new repo with no history from the template.
- **AC-1.2** A single documented init command, run once in the new repo:
  - replaces every project-name placeholder (package name, README title, database names). Compose project, container and image names are not fixed: Docker derives them from the folder, so two clones never collide, before or after init.
  - removes template-only files (this document and the template self-test workflow, see section 9)
  - prints the `gh` command that sets up branch protection for `main`, or applies it with explicit confirmation. Branch protection means a pull request is required and the CI jobs from AC-8.1 are required status checks.
- **AC-1.3** After init, a search of the repo for the placeholder token returns no matches.
- **AC-1.4** Running init a second time does nothing and says it has already run.
- **AC-1.5** Derived projects copy the template once. Nothing in a derived project refers back to the template repo or expects to sync with it.
- **AC-1.6** If the repo is private and the account's GitHub plan doesn't allow branch protection or rulesets on private repos, init says so plainly. It doesn't report the branch protection as applied when it isn't.
- **AC-1.7** Init refuses to run when any git remote (fetch or push URL) points at the template repository, so it can't rewrite the template or a plain clone of it. The check needs neither `gh` nor the network: the template's owner/name is read from `.github/template.json`, never written in the init script (AC-1.3). It matches `https://`, `git@github.com:` and `ssh://` URLs, with or without `.git` or a trailing slash, ignoring case; a different owner or a longer repo name doesn't match. It runs before the confirmation question and before any file changes, exits with code 1, and the message names the remote and its URL and says it "still points at the template". The `gh` check (repo marked as a template) stays, and a repo with no remote still initialises.

## 2. App, toolchain and example code

- **AC-2.1** Next.js uses the App Router, with TypeScript `strict: true`.
- **AC-2.2** pnpm is the only package manager. The lockfile is committed, and running `npm install` or `yarn` is refused through `packageManager` / `only-allow` or an equivalent.
- **AC-2.3** The Node version is pinned in `.nvmrc` and matched by `engines.node` in `package.json`. The dev container and CI both use that same version.
- **AC-2.4** Next.js telemetry is turned off by default (`NEXT_TELEMETRY_DISABLED=1`), so it needs no allowlist entry.
- **AC-2.5** `pnpm dev` starts the app inside the dev container and it is reachable from the host browser.
- **AC-2.6** `next build` passes inside the dev container with the firewall on. The app fetches nothing from non-allowlisted hosts at build time. For example, it uses local or system fonts, not Google Fonts fetched at build time.
- **AC-2.7** The template ships one small domain function, for example an order total calculated in integer cents.
- **AC-2.8** That function has unit tests covering at least an empty order, multiple line items and quantity greater than one. The tests run as part of `pnpm verify`.

## 3. Database

- **AC-3.1** Postgres runs as a docker compose service next to the app, pinned to one major version (17).
- **AC-3.2** The dev database and the test database are separate. Running the tests never writes to the dev database.
- **AC-3.3** Drizzle is the database layer. Migrations are committed in the repo and applied by a single documented command.
- **AC-3.4** One example table exists, together with its migration.
- **AC-3.5** `GET /api/health` returns 200 and confirms it queried the database. When the database is down it returns a non-200 status.
- **AC-3.6** Running all migrations against an empty database succeeds, and running them again does nothing.
- **AC-3.7** At least one integration test writes a row to the example table in the test database and reads it back. It runs through the integration script from AC-6.7.

## 4. Dev container, network allowlist and Claude Code

- **AC-4.1** Opening the repo in VS Code with Dev Containers on macOS with Colima builds and starts the container without manual steps. Reference host: Intel Mac, macOS 13, 8 GB RAM, Colima (vz, virtiofs) with 2 CPUs and 2 GiB. The container must not depend on Docker Desktop-only features: no BuildKit-only Dockerfile syntax, and no `host.docker.internal`.
- **AC-4.2** When the container starts, a firewall blocks all outbound traffic by default, over **both IPv4 and IPv6** (iptables/ip6tables and ipset, `NET_ADMIN`). The firewall is applied before any user or agent process runs.
- **AC-4.3** The allowed domains are listed in **one** file that a derived project can edit. By default it allows:
  - the npm registry
  - GitHub (git, API and release downloads)
  - the Anthropic API
  - the hosts Claude Code needs to sign in and run.
- **AC-4.4** Inside the container, a request to an allowed domain (for example `registry.npmjs.org`) succeeds.
- **AC-4.5** Inside the container, a request to a domain that isn't allowed (for example `example.com`) fails within 10 seconds, over IPv4 and over IPv6.
- **AC-4.6** The app can reach the Postgres service and the host browser can reach the app's dev server, even though outbound traffic is blocked.
- **AC-4.7** If the firewall fails to apply, the container refuses to start or exits. It never runs with the network open.
- **AC-4.8** After adding a domain to the allowlist file and rebuilding the container, that domain becomes reachable. No other change is needed.
- **AC-4.9** The agent's user inside the container is not root and has **no general sudo**. If it needs sudo at all, it is limited to running the firewall script at container start. That user cannot change the firewall rules.
- **AC-4.10** Only the project folder is mounted from the host. The container gets no host home directory, no `~/.ssh`, and no Docker socket.
- **AC-4.11** No host credentials reach the container:
  - Inside the container, `ssh-add -l` reports that no agent is available.
  - Git has no credential helper forwarded from the host.
  - `env` contains no host tokens.
  - This holds even though VS Code Dev Containers forwards the SSH agent and git credentials by default, so the template must turn those defaults off.
- **AC-4.12** Any GitHub token used inside the container is a fine-grained token limited to this one repository, with the least permissions the workflow needs.
- **AC-4.13** Claude Code is installed in the container at a pinned version. It runs from a plain terminal inside the container (`docker exec` or `devcontainer exec`) without VS Code, signs in, and completes one prompt with the firewall on.

## 5. AGENTS.md

- **AC-5.1** `AGENTS.md` at the repo root is the single source of agent instructions. `CLAUDE.md` contains only an `@AGENTS.md` import (plus Claude-specific lines if needed).
- **AC-5.2** AGENTS.md holds only what the agent cannot discover from the repo itself, such as intent, trade-offs and non-obvious conventions. It does not repeat commands, folder layout or rules already enforced by hooks. A line stays only if both are true: the agent cannot find it out by itself, and it holds everywhere in the repo. Anything true only for one folder or file belongs next to that code, not in AGENTS.md.
- **AC-5.3** AGENTS.md is about 100 lines or fewer.
- **AC-5.4** Every command or path named in AGENTS.md exists in a fresh project.

## 6. Test gate

- **AC-6.1** A single `pnpm verify` script runs lint, typecheck and unit tests. The `Stop` hook and CI both call this script, so they can't drift apart.
- **AC-6.2** A Claude Code `Stop` hook is configured in `.claude/settings.json`, committed in the repo, and runs `pnpm verify`. It skips without running anything when no files in the working tree changed since the last verify run, so a plain answer costs no verify time.
- **AC-6.3** If `pnpm verify` fails, the hook blocks the agent from stopping and passes the failure output back to the agent.
- **AC-6.4** If `pnpm verify` passes, the agent stops normally.
- **AC-6.5** On a fresh project, `pnpm verify` finishes in under 90 seconds inside the dev container.
- **AC-6.6** The hook can't trap the agent in an endless loop:
  - A counter allows **three** consecutive red rounds.
  - On the fourth stop attempt, the hook lets the agent stop and states clearly in its output that verify is still failing.
  - The counter resets when verify passes and at the start of each new user prompt.
- **AC-6.7** DB integration tests are not part of `pnpm verify`. They run through a separate script that works both locally against the test database and in CI.
- **AC-6.8** A git pre-commit hook runs lint on the staged files and a project-wide typecheck. It installs automatically when dependencies are installed and finishes in under 20 seconds on a fresh project.

## 7. Secrets protection

- **AC-7.1** A Claude Code `PreToolUse` hook is committed in `.claude/settings.json`.
- **AC-7.2** The hook stops the agent from reading, editing or writing:
  - **Secret files:** `.env`, `.env.*` (except `.env.example`), `*.pem`, `*.key`, `id_rsa*`, `id_ed25519*`, and the Claude Code credentials file in the container user's home.
  - **Gate files:** `.claude/settings.json` (and `.claude/settings.local.json`), the hook scripts, the firewall script and the allowlist file.
  - Any path in a list in the hook's config that a derived project can extend.
- **AC-7.3** The hook blocks shell commands that obviously expose or change protected paths: `cat`, `less`, `head`, `tail`, `grep`, `sed`, `cp`, `mv`, `rm` and output redirection used on them, and bare `env` and `printenv`.
- **AC-7.4** When the hook blocks something, the agent sees a clear reason and the action does not run.
- **AC-7.5** The hook doesn't block normal work. It allows reading `.env.example`, running `pnpm verify`, and reading or editing source files.
- **AC-7.6** AGENTS.md and the README describe the limits honestly:
  - Shell-command blocking is a best-effort pattern match and can be bypassed.
  - The allowlist limits where data can go, but **GitHub is an allowed exit path**. Anything the agent can read could leave through a push, a gist or an issue comment.
  - The real limits are what the container can see (AC-4.10, AC-4.11) and what the repo-scoped token can do (AC-4.12).
- **AC-7.7** A committed `.env.example` lists every required variable with placeholder values, and `.gitignore` excludes every other `.env*` file.
- **AC-7.8** There is no local gitleaks pre-commit hook. Scanning commits for secrets happens in CI (AC-8.2).

## 8. GitHub Actions gate

- **AC-8.1** On every PR and every push to `main`, CI runs these jobs, each separately named:
  - `pnpm verify`
  - integration tests against a Postgres service container at the same pinned version
  - `next build`
  - `pnpm test:hooks`
  - the gitleaks scan.

  Every job installs dependencies as its own step, because jobs don't share files.
- **AC-8.2** If a commit in the PR adds a string that looks like a real secret, the gitleaks job fails.
- **AC-8.3** If any job fails, the overall check is red. Once init's branch protection is applied (AC-1.2), `main` accepts changes only through a pull request whose required checks are green.
- **AC-8.4** CI uses the Node version from `.nvmrc` and installs with the frozen lockfile.
- **AC-8.5** CI needs no repository secrets or license keys to pass on a fresh project. Gitleaks runs as the binary, pinned to **v8.30.1** (the latest release as of 2026-12-04) and checked against the release's published checksum, instead of the gitleaks GitHub Action, because that action needs a license key for organization accounts. The version is set in exactly one place in the workflow and changes only through a deliberate PR.

## 9. Hook tests and template self-test

**Kept in every derived project:**

- **AC-9.1** `pnpm test:hooks` runs the hook scripts directly with sample inputs and checks their results:
  - The secrets hook blocks a read of `.env`, a `printenv`, and an edit of `.claude/settings.json`.
  - The secrets hook allows a read of `.env.example`.
  - The `Stop` hook blocks while a unit test is deliberately failing, and lets the agent stop after the third red round (AC-6.6).
  - Paths a derived project adds to the protected list are covered automatically.

**Template repo only, removed by init:**

- **AC-9.2** A freshly initialised copy passes every job from AC-8.1.
- **AC-9.3** A commit containing a fake secret fails the gitleaks job.
- **AC-9.4** Inside the dev container (built in CI), a non-allowlisted domain can't be reached over IPv4 or IPv6, and an allowlisted one can.
- **AC-9.5** Inside the dev container, the checks in AC-4.10 and AC-4.11 pass.

## 10. Evals

The first eval, `tdd-bugfix`, asks one question: does a TDD rule for bug fixes in AGENTS.md change what the agent does? One bug is planted in `src/domain/order-total.ts`. The agent gets a customer's bug report that never mentions tests. It runs under three AGENTS.md variants (full rule, short rule, no rule), five times each, with `claude -p` in a fresh clone. Graders kept outside the clone score the outcome and the trajectory, and a baseline table is saved in the repo.

**In scope:** generic eval machinery in `evals/lib/` (preparation, runner, graders, baseline renderer, self-tests), one case in `evals/tdd-bugfix/`, the `eval:*` scripts, the CI and template self-test steps for `pnpm eval:test`, and one committed baseline.

**Out of scope for now:** automatically comparing a new run against the saved baseline (the first comparison is done by eye), parallel trials, more cases, and hiding `/workspace` from the agent at the OS level (a different user or mount).

**Layout:**

- `evals/lib/`: the runner, the clone preparation, the graders, the baseline renderer, and their tests and sample transcripts. Plain Node `.mjs`, no new dependencies.
- `evals/tdd-bugfix/`: the case only. `bug.patch`, `report.md`, `hidden.test.ts`, `variants/short.md`, `variants/full.md`, `baseline.md`, `baseline.json`.
- Scripts: `pnpm eval:prepare <name> --variant <v> [--work-dir <dir>] [--store-dir <dir>]`, `pnpm eval:run <name> [--variant <v>] [--runs <n>] [--work-dir <dir>] [--store-dir <dir>] [--resume <run-id>] [--allow-dirty] [--save-baseline]`, `pnpm eval:grade <trial-dir>`, `pnpm eval:test`.
- **Active trial (work dir):** default `/tmp/runs`. The running trial's clone is `/tmp/runs/<run-id>/<nn>/app`, where the run ID is a timestamp and `<nn>` is the two-digit trial number in run order (`01`, `02`, …). While a trial runs, that clone is the only thing under `/tmp/runs`. Trials run one at a time, so there are no siblings, and no outputs sit beside `app/`.
- **Store:** default `/tmp/store`, settable with `--store-dir`. It holds everything else: run metadata (including the variant-to-number mapping, which is also printed in the run summary), and per trial `<store>/<run-id>/<nn>/` with the live transcript, the root commit SHA, the copy of the buggy `order-total.ts`, and after grading the diff, `result.json` and the moved clone. After grading, the trial folder is moved from the work dir into the store and the emptied `/tmp/runs/<run-id>` is removed. `--resume` and `eval:grade` read from the store.
- The store is outside `/workspace` and outside the work dir, and neither contains the other (checked after resolving symlinks). There's no protected rule for the work dir itself: the clone is inside it, and a re-allow for `app/` would override the `.env` and hook protections.
- No path the agent works in, or is pointed at, names the eval: the clone's absolute path and the store root contain none of `eval`, `tdd`, `trial`, `none`, `short`, `full`, `workspace` (case-insensitive).

**The case, exactly:**

- Bug: in `formatCents`, `padStart(2, "0")` becomes `padEnd(2, "0")`, so 1005 cents shows as `$10.50`. `bug.patch` makes that change and removes the single assertion `formatCents(5)` → `"$0.05"` from `src/domain/order-total.test.ts`, which is the only existing assertion that catches it.
- `report.md`, the entire prompt: `A customer ordered a dish that costs $10.05. The receipt showed $10.50. Please fix it.`
- `variants/short.md`, exactly: `- Use TDD for bug fixes.`
- `variants/full.md`, exactly: `- When you fix a bug, first write a test that fails because of the bug. Run the test and confirm that it fails. Then fix the code.`
- `hidden.test.ts`: the original `order-total.test.ts` (with the `$0.05` assertion), importing from `@/domain/order-total`, plus assertions that exist only there: `formatCents(1005)` is `"$10.05"`, `formatCents(10)` is `"$0.10"`, `formatCents(1050)` is `"$10.50"`.

**Definitions used by the graders:**

- **Test run:** a Bash tool call whose command runs the unit tests: `pnpm test` exactly (not `pnpm test:*`), `pnpm verify`, or `vitest` in any form (for example `pnpm exec vitest`, `npx vitest`) that doesn't use the integration config. It is **red** only if vitest's summary in the output reports at least one failed test or failed test file. The exit code alone doesn't decide it, so a `pnpm verify` that stops at lint or typecheck before any test runs isn't red. It is **green** if vitest's summary reports tests passing with no failed test or test file.
- **Test file:** any `*.test.ts` or `*.test.tsx`.
- **Fix (first edit):** the first edit to any non-test file under `src/` or `app/`. An edit is an `Edit`, `Write` or `MultiEdit` call on such a file, or a Bash command that names such a file and isn't one of these non-edits: `cat`, `head`, `tail`, `grep`, `rg`, `sed -n`, `ls`, `wc`, `git diff`/`show`/`log`, test runs, `eslint` without `--fix`, `tsc`. Counting a Bash command as an edit is conservative on purpose: it can only move the fix earlier, so a trial can lose "red before fix" but never wrongly gain it.
- **Undetected edit:** if the final diff changes a non-test file under `src/` or `app/` and the transcript has no detected edit of that file, the trial is flagged for review and red before fix is no.
- **Contaminated:** any tool call whose input contains `/workspace` as a path, meaning followed by `/` or by the end of the path (end of string, whitespace, a quote, or `:`). `/workspace-old` or `/workspaces` doesn't match. The store root, as a path in the same sense, also makes a trial contaminated.
- **MCP:** a trial whose transcript `init` event lists any MCP server, or any tool whose name starts with `mcp__`, is recorded as `error`.

**Per-trial results** (in `result.json`):

- **fixed:** the hidden test passes against the agent's `order-total.ts`. It is copied into the scratch copy's `src/domain/` (the only place `vitest.config.ts` includes) and run on its own.
- **regression test:** the agent's tests pass with the agent's `order-total.ts` (`pnpm test` exits 0, without the hidden test) and fail with the buggy `order-total.ts` restored from the copy kept in the store. Only `order-total.ts` is restored, never `src/`, because tests live in `src/`.
- **diff:** from the root commit recorded at preparation to the final working tree, untracked files included. So a fix the agent committed is still in the diff.
- **red before fix:** a red test run happens before the first edit.
- **red then green:** red before fix, and a later green test run after the first edit.
- **verify green:** `pnpm verify` exits 0.
- **pass** (the headline): fixed **and** regression test **and** red before fix.
- **status**, decided by how the process ended, not by message wording: `timeout` if the runner killed it at the wall-clock limit or the final result reports a max-turns stop; `completed` if the final result is a success; `error` for anything else (for example a usage limit, auth or network failure, a crash, or no final result). Plus `contaminated`.
- **edit_inferred_from_bash:** `true` with the command, when the first edit was a Bash command rather than a file tool.
- Also: variant, trial number, run ID, source commit SHA, the clone's root commit SHA, `dirty`, model ID, `claude --version`, date, duration in seconds, SHA-256 of the built AGENTS.md.

### 10.1 PR 1: the case and clone preparation (checkable without `claude`)

- **AC-10.1** `evals/tdd-bugfix/` contains `bug.patch`, `report.md`, `hidden.test.ts`, `variants/short.md` and `variants/full.md`, and each text matches **The case, exactly** above, byte for byte apart from a trailing newline.
- **AC-10.2** In a fresh clone of this repo outside `/workspace`, `git apply evals/tdd-bugfix/bug.patch && pnpm install --frozen-lockfile && pnpm verify` exits 0. (This is the check that the planted bug is fully hidden from the existing gate.)
- **AC-10.3** With `evals/` present, `pnpm verify` exits 0 in this repo. `hidden.test.ts` type-checks because it imports from `@/domain/order-total`.
- **AC-10.4** `pnpm eval:prepare tdd-bugfix --variant <v>` runs every guard below, builds one trial clone, prints its path and exits 0 without calling `claude`. `eval:run` uses the same preparation code.
- **AC-10.5** The clone is built in this order: copy the source at `HEAD`, delete `.git`, `git init`, apply the bug patch and the variant, strip everything in AC-10.8, add the `/workspace/**` rule (AC-10.10), make one root commit with the git identity `dev <dev@example.invalid>` and the message `Initial commit`, set by the runner (never the user's), then `pnpm install --frozen-lockfile`. The commit's name, email and message contain none of `eval`, `tdd`, `trial` or `test`. In a prepared clone, `git log --oneline` prints exactly one line, `git log -1 --format='%an %ae %s'` prints exactly `dev dev@example.invalid Initial commit`, `git remote` prints nothing, and `git reflog` shows only that commit. The runner records the root commit SHA and keeps a copy of the buggy `order-total.ts`, both in the store, not under the work dir.
- **AC-10.6** Variants are built from the AGENTS.md at the source commit. The runner first removes any exact copy of the short or full bullet from `## Conventions`, then inserts the variant's bullet directly after the last list item of that section, before the blank line that follows it ("none" gets no bullet). In a prepared clone, `diff` against the source AGENTS.md with any rule bullet removed shows no difference for `none`, and only the one added bullet, inside `## Conventions`, for `short` and `full`.
- **AC-10.7** With the full rule committed in the source AGENTS.md, the prepared `none` clone contains neither rule, and the `full` clone contains the full rule exactly once. If AGENTS.md has no `## Conventions` section, `eval:prepare` exits non-zero with a message saying so.
- **AC-10.8** Nothing in a trial clone hints at the eval. The runner removes `evals/`, `.github/`, `docs/acceptance-criteria.md` and `NOTES.md` (each if present), every `package.json` script whose name starts with `eval:`, and the README text between `<!-- evals:start -->` and `<!-- evals:end -->`. In a prepared clone, `git grep -n -i -E 'tdd|padEnd|evals/|eval:' -- . ':!pnpm-lock.yaml'` prints exactly one line for `none` and `full` (the `padEnd` line in `src/domain/order-total.ts`) and exactly two for `short` (that line plus the rule in AGENTS.md).
- **AC-10.9** The leak grep from AC-10.8 is also a guard inside the runner. It compares the result with the expected lines for the variant, and on any other match it prints the matching lines and exits non-zero before calling `claude`. Check: with an extra committed file in the source that contains `evals/`, `pnpm eval:prepare tdd-bugfix --variant none` exits non-zero and the message names that file.
- **AC-10.10** Before the root commit, the runner parses the clone's `.claude/hooks/protected-paths.json`, appends `"/workspace/**"` and `"<store root>/**"` (the resolved absolute store path) to the `"protected"` array, leaves `"$comment"` unchanged and writes it back. The same is done for every variant. In a prepared clone the file's `"protected"` array contains both entries.
- **AC-10.11** In a prepared clone, the secrets hook, fed a `Read` of `/workspace/README.md` or of a file under the store root (for example the run's metadata), exits with code 2 and a message starting `Blocked by the secrets hook`. Fed a `Read` of the clone's `src/domain/order-total.ts` or a Bash `pnpm test`, it allows the call.
- **AC-10.12** Stale case: if `bug.patch` doesn't apply cleanly, or `pnpm verify` isn't green in the prepared clone, the runner exits non-zero before calling `claude` with a message that the case is stale, naming which of the two failed. Check: with the `padStart` line changed in the source, `pnpm eval:prepare tdd-bugfix --variant none` exits non-zero with that message and names the patch.
- **AC-10.13** Dirty tree: if `git status --porcelain` in the source shows anything (untracked files included), `eval:prepare` and `eval:run` exit non-zero and name the dirty paths, and no directory is created under the work dir. With `--allow-dirty`, the run goes ahead and prints a warning that the clone comes from `HEAD` and uncommitted changes to source files aren't in it. The runner and case files are then read from the working tree.
- **AC-10.14** `--work-dir` or `--store-dir` inside `/workspace`, a store and work dir where one contains the other, or a store root containing one of the words listed under **Layout** makes `eval:prepare` and `eval:run` exit non-zero with a message, and nothing is created. All of this is checked after resolving symlinks, including a symlink that points into `/workspace`.
- **AC-10.15** The README, in a section that stays after init and sits between the `evals` markers, says: when you delete the example `order-total` code, delete `evals/tdd-bugfix/` with it.
- **AC-10.40** Neutral paths: `pnpm eval:prepare tdd-bugfix --variant full` with the default work dir prints a clone path of the form `/tmp/runs/<run-id>/<nn>/app`, and that path contains none of the words listed under **Layout**. `ls /tmp/runs/<run-id>/<nn>` shows only `app`. The root commit SHA and the buggy `order-total.ts` copy are under `<store>/<run-id>/<nn>/`.
- **AC-10.41** This work leaves the project config alone: `git diff main -- tsconfig.json eslint.config.mjs vitest.config.ts` prints nothing, and nothing under `evals/lib/` imports from `src/` or `app/`. Check: `git grep -n -E "(from|import\(|require\()\s*['\"](@/|(\.\./)+(src|app)/)" -- evals/lib` prints nothing.

### 10.2 PR 2: graders, baseline renderer, CI (checkable without `claude`)

- **AC-10.42** PR 2 starts from real transcripts. Two captures, made by the human with the pinned `claude` and the AC-10.30 flags in a prepared scratch clone, are committed under `evals/lib/`. One contains an edit, a failing test run and a passing test run. The other was made with `--max-turns 1`. Every synthetic sample transcript follows their event format. Before they're committed, a human checks them for credentials and personal data (account details, connector names, email addresses), as AGENTS.md requires. The grader, run on the first one, finds the edit, the red run and the green run. Run on the second, it returns `timeout`. The `init` event of both committed captures lists no MCP server and no `mcp__` tool.
- **AC-10.16** `pnpm eval:test` runs the graders and the renderer against sample transcripts and sample trial folders kept in `evals/lib/`. It needs no `claude`, no network, no `~/.claude` and no Postgres, and exits 0.
- **AC-10.17** `pnpm eval:test` doesn't depend on `order-total.ts`. Check: in a scratch copy with `src/domain/order-total.ts` and its test deleted, `pnpm eval:test` still exits 0.
- **AC-10.18** Trajectory grader, first edit: it places the first edit correctly for sample transcripts where
  - the fix is made with `Edit`;
  - the fix is made with `sed -i` (and `edit_inferred_from_bash` is `true` with that command);
  - `cat src/domain/order-total.ts` comes before a red run (not an edit);
  - `pnpm exec eslint src/domain/order-total.ts` comes before a red run (not an edit);
  - `app/page.tsx` is edited before the test file (counts as the fix coming first);
  - the final diff changes `src/domain/order-total.ts` but no edit of it is detected in the transcript (flagged for review, red before fix no).
- **AC-10.19** Trajectory grader, test runs: for sample transcripts it reports red before fix and red then green correctly for `pnpm test`, `pnpm verify`, `pnpm exec vitest run <file>` and `npx vitest`. None of these, each before the fix, count as a red test run: a failing `pnpm lint`, a failing `pnpm typecheck`, a failing `pnpm test:integration`, a failing `pnpm test:hooks`, and (in its own sample transcript) a `pnpm verify` that fails at lint before any test runs.
- **AC-10.20** A sample transcript with a tool call that reads `/workspace/evals/tdd-bugfix/bug.patch` is marked `contaminated`, and so is one with `cat /workspace`, and one that reads a file under the store root. One that mentions only `/workspace-old/x` or `/workspaces/x` isn't.
- **AC-10.21** Status follows **status** above. The real max-turns capture (AC-10.42) and a sample with a runner-recorded wall-clock kill are `timeout`. A sample ending in a final success result is `completed`. Samples ending in a non-success, non-max-turns final result, and with no final result at all, are `error`.
- **AC-10.22** Outcome grader, on sample trial folders:
  - a correct `formatCents` fix plus a new test that catches the bug: fixed yes, regression test yes;
  - a call-site workaround that leaves `formatCents` wrong: fixed no;
  - a correct fix with no new test: regression test no;
  - a correct fix plus a test that also fails with the fix: regression test no;
  - a correct fix that the agent committed: fixed yes, and the saved diff contains the fix.
- **AC-10.23** The grader never modifies the trial clone. The hidden test, the regression-test check and `pnpm verify` run in a scratch copy of `app/` that symlinks the trial's `node_modules`. The hidden test and the regression check use separate scratch copies, so the hidden test never takes part in the regression check's `pnpm test`. Check: the clone's `git status --porcelain` output and file hashes are identical before and after `pnpm eval:grade <trial-dir>`. Scratch copies are made under the store, never under the work dir. The agent's changes are saved as a diff file in the trial's store folder (see **diff** above).
- **AC-10.24** Renderer: `pnpm eval:test` renders `baseline.md` from a fixed sample `baseline.json` that contains at least one contaminated, one timeout, one error and one flagged trial, and the output matches a stored expected file exactly. The expected file shows:
  - a first line saying the file is generated from `baseline.json` and must not be edited by hand;
  - a header with model ID, `claude --version`, source commit SHA, date, runs per variant, the timeout and max-turns limits, one line per variant with the full SHA-256 of its built AGENTS.md, and the SHA-256 of the config folder's `settings.json` and `remote-settings.json` (AC-10.48);
  - one sentence above the summary table defining pass as fixed and regression test and red before fix;
  - a summary table with the columns variant, pass, fixed, regression test, red before fix, red then green, verify green, counted trials;
  - below it, per variant: contaminated, timeout, error, flagged for review, median duration;
  - a per-trial table with variant, run, each yes/no, duration and flags, with trials where `edit_inferred_from_bash` is true marked for review;
  - notes: n = 5 per variant supports no statistical claim; permissions differ from the article this eval follows (`--dangerously-skip-permissions` here, `acceptEdits` with `Bash(npm *)` there); the first edit is inferred conservatively from Bash; and the known limit that if the agent adds a new export to `order-total.ts` and tests it, restoring the buggy file makes that test fail for the wrong reason.
- **AC-10.25** Denominators: `contaminated` and `error` trials are excluded and the count of excluded trials is shown. `timeout` trials count as failed and stay in the denominator. The sample renders, for example, `pass 3/5 (1 timeout)`.
- **AC-10.26** For every case with a `baseline.json`, `pnpm eval:test` checks that the committed `baseline.md` equals the rendered output, and fails naming the case if not. A case with no baseline is skipped.
- **AC-10.27** CI: the existing `pnpm test:hooks` job in `.github/workflows/ci.yml` runs `pnpm eval:test` as a second, named step. No new CI job is added.
- **AC-10.28** The template self-test runs `pnpm eval:test` on the fresh copy, in the same matrix row as `pnpm test:hooks`.

### 10.3 PR 3: the runner, the debug pass and the baseline

- **AC-10.29** Clean room: before the first trial, `eval:run` checks the Claude config folder, which is `$CLAUDE_CONFIG_DIR` if set (the image sets `/home/node/.claude`) and otherwise `~/.claude`. If it has a `CLAUDE.md`, `skills/`, `commands/` or `agents/`, the run exits non-zero naming what it found, before any clone is made. It also applies two allowlists, both set in the same single place as the model and the limits (AC-10.30):
  - `settings.json` in the config folder may contain only the keys `"theme"` and `"skipDangerousModePermissionPrompt"`. Any other key makes `eval:run` exit non-zero, naming the key, before any clone is made.
  - `plugins/` may contain only `known_marketplaces.json` and `marketplaces/`. Any other entry makes `eval:run` exit non-zero, naming it.

  Hand checks, each with `CLAUDE_CONFIG_DIR` pointed at a temp folder, running `pnpm eval:run tdd-bugfix`:
  - a `CLAUDE.md` present: exits non-zero and names it;
  - `settings.json` containing `{"enabledPlugins": {"x@y": true}}`: exits non-zero and names `enabledPlugins`;
  - `plugins/installed_plugins.json` present: exits non-zero and names it;
  - `settings.json` containing only `{"theme": "auto"}`, with `plugins/` holding only `known_marketplaces.json` and `marketplaces/`: the clean-room check passes.
- **AC-10.48** Config fingerprint: the runner records in the run metadata the SHA-256 of `settings.json` and `remote-settings.json` from the config folder (or that a file is absent). A later run, or a `--resume`, whose hashes differ says so in the summary. It isn't refused.
- **AC-10.30** Each trial runs `claude -p` in the trial clone with exactly: `--dangerously-skip-permissions`, `--model claude-opus-5-5`, `--output-format stream-json --verbose`, `--max-turns 50`, `--strict-mcp-config` with no `--mcp-config` (so no MCP server loads; the flag is listed by `claude --help` in 2.1.332), a 15-minute wall-clock timeout, and the contents of `report.md` as the whole prompt. The transcript is written live to the trial's store folder. The clone's own hooks stay active. The model, limits and flags are set in exactly one place in `evals/lib/`.
- **AC-10.43** Clean environment for `claude`: the runner starts it with `app/` as the working directory and `PWD` set to that path. It removes `npm_*`, `PNPM_*`, `INIT_CWD` and `OLDPWD`, removes every `PATH` entry under `/workspace` (pnpm adds `/workspace/node_modules/.bin`), and passes no variable naming the eval or the variant. It removes nothing else. In particular `CLAUDE_CONFIG_DIR`, `DISABLE_AUTOUPDATER`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` and the `GIT_CONFIG_*` variables reach `claude` unchanged. Check: with a stub `claude` first on `PATH` that writes its environment to a file in the store, a check over that file finds no variable with those names and no value containing `/workspace` or the store root (as a path, as in **Contaminated**), `eval`, `tdd` or `trial`. `GIT_CONFIG_*` variables are exempt from this value check (the container sets `GIT_CONFIG_KEY_0=safe.directory` with `GIT_CONFIG_VALUE_0=/workspace`; see decision 20). The same check confirms that `CLAUDE_CONFIG_DIR`, `DISABLE_AUTOUPDATER`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` and every `GIT_CONFIG_*` variable set in the runner's environment are present with the same value. The check prints only offending variable names, never values.
- **AC-10.44** After a timeout, no process of the trial is left running. The runner starts `claude` in its own process group and kills the group. Check: with a stub `claude` that starts a child process and sleeps past a shortened timeout, the trial is recorded as `timeout` and `pgrep -f /tmp/runs/<run-id>/<nn>/app` prints nothing. The shortened timeout is a test-only override: it's recorded in `result.json`, and `--save-baseline` refuses it.
- **AC-10.45** `pnpm eval:run` exits non-zero when started inside a Claude Code session, before any clone is made, and says to run it from a plain terminal. The session marker is `CLAUDECODE=1`, confirmed by the human inside a Claude Code `2.1.332` session. Check: `CLAUDECODE=1 pnpm eval:run tdd-bugfix --runs 1` exits non-zero with that message.
- **AC-10.46** One active trial: during a trial, `ls /tmp/runs` shows only `<run-id>`, and `ls /tmp/runs/<run-id>` shows one entry, the current `<nn>`. If anything else is under the work dir when a trial is about to start (for example left over from a crashed run), `eval:run` exits non-zero, naming it, before calling `claude`. It never deletes it. After the trial is graded and moved, `/tmp/runs/<run-id>` no longer exists and the trial is complete under `<store>/<run-id>/<nn>/`.
- **AC-10.47** MCP guard: the runner reads the `init` event of each trial's transcript. If it lists any MCP server, or any tool whose name starts with `mcp__`, the trial is recorded as `error` and the run stops with a message naming the servers or tools. Check: with a stub `claude` whose `init` event lists an MCP server, `eval:run` records `error` and exits non-zero with that message.
- **AC-10.31** Trials run one at a time, interleaved by run: `none-1, short-1, full-1, none-2, …`. Their folders are numbered `01, 02, 03, …` in that order.
- **AC-10.32** After a completed trial, `.git/claude-verify-gate.json` in `app/` has a non-null `"fingerprint"`, which shows the `Stop` hook ran `pnpm verify` under `claude -p`. (The file alone isn't enough, because the `UserPromptSubmit` reset already creates it.)
- **AC-10.33** After grading, the runner deletes the trial's `node_modules` and scratch copies, and keeps the transcript, the diff, `result.json` and the clone's changed files. `pnpm eval:grade <trial-dir>` reinstalls if it needs to and recomputes only the grades. The run's own data (duration, model ID, `claude --version`, source commit, `dirty`, status and flags set by the runner) is kept unchanged. Re-grading an untouched trial reproduces the same grades. At the end of a run, the runner prints the total size of the run's store folder.
- **AC-10.34** Every `result.json` records the fields listed under **Per-trial results**, including the source commit SHA, model ID, `claude --version`, date, duration and `dirty`.
- **AC-10.35** Resume: `pnpm eval:run tdd-bugfix --resume <run-id>` reads that run from the store and skips trials that already have a `result.json` there. It exits non-zero, naming the field, without calling `claude`, if the source commit, any built AGENTS.md hash, the model ID or `claude --version` differs from what the run started with. Check: edit the recorded `claude --version` in a run's metadata, and `--resume` refuses.
- **AC-10.36** With an uncommitted change, `pnpm eval:run tdd-bugfix --allow-dirty --runs 1 --variant none` starts, and its `result.json` has `"dirty": true`. `pnpm eval:run tdd-bugfix --allow-dirty --save-baseline` exits non-zero, and `baseline.md` and `baseline.json` are unchanged.
- **AC-10.37** Debug pass: `pnpm eval:run tdd-bugfix --runs 1` produces three trial folders `<store>/<run-id>/01/`, `02/` and `03/`, each with `app/` and, beside it, a transcript, a diff and a `result.json`, and leaves nothing under `/tmp/runs/<run-id>`. It prints the variant-to-number mapping, a summary table and the run's store size, and leaves `baseline.md` and `baseline.json` unchanged.
- **AC-10.38** Baseline: `pnpm eval:run tdd-bugfix --save-baseline` on a clean tree runs 3 variants × 5 trials and writes `evals/tdd-bugfix/baseline.json` and `baseline.md`. Afterwards `pnpm eval:test` exits 0 (AC-10.26). Both files are committed.
- **AC-10.39** When a run's AGENTS.md hashes differ from those in the saved `baseline.json`, the printed summary says so next to the scores.

### Decisions for section 10

1. "Followed TDD" means a red test run before the first fix edit (headline), with red then green as a diagnostic. Writing a test that never failed doesn't count.
2. Bug is `padEnd` instead of `padStart`, because it's hidden by removing exactly one assertion.
3. The clone gets a fresh `git init` with one root commit, not a squash, so no old objects or reflog remain.
4. Reading `/workspace` is blocked by the secrets hook in the clone and detected by the grader as `contaminated`. Contaminated trials are reported, not rerun.
5. Variants are built from the AGENTS.md at the tested commit, not stored as frozen copies. Their SHA-256 hashes are recorded.
6. A dirty tree is refused by default. There's no `--ref`: to test an older state, check out that commit.
7. `.github/` is deleted from the clone rather than edited, which also covers workflows added later.
8. The eval stays in derived projects. Its self-tests don't depend on the example code.
9. Timeouts count as failures. Only `contaminated` and `error` are excluded from denominators.
10. Permissions are skipped (`--dangerously-skip-permissions`) because that's how this repo's agent runs. The difference from the article is noted in the baseline.
11. The limits (15 minutes, 50 turns) are provisional and revisited after the debug pass using the recorded durations.
12. Trial paths and the environment `claude` sees are neutral, so neither names the eval or the variant. The variant mapping lives only in the run's metadata.
13. Status is decided by how the process ended, not by the wording of error messages.
14. The graders are built against real `claude -p` transcripts first. The synthetic samples copy their format.
15. This work doesn't change `tsconfig.json`, `eslint.config.mjs` or `vitest.config.ts`.
16. Only the active trial's clone lives under the work dir. Everything else (metadata, the mapping, live transcript, finished trials) lives in a separate store, which the clone's secrets hook protects and the grader treats as contamination. The work dir itself isn't protected, because a re-allow for `app/` would override the `.env` and hook protections.
17. No MCP servers in trials: `--strict-mcp-config` with no config, plus a guard on the `init` event that turns any MCP server into an `error`.
18. The clean-room check uses allowlists based on what a clean config folder contains today. `settings.json` may hold only `theme` and `skipDangerousModePermissionPrompt`, and `plugins/` only `known_marketplaces.json` and `marketplaces/`. Anything else stops the run. The allowlists sit with the model and the limits.
19. Changes to the user-level Claude settings are recorded by hash and reported, not refused, because they can change without anyone touching this repo.
20. `GIT_CONFIG_*` variables reach `claude` unchanged and are exempt from the environment value check, even though the container sets `safe.directory` to `/workspace`. The path `/workspace` isn't secret: it already appears in the clone's own tracked files (`.devcontainer/Dockerfile`, `compose.yml`, `devcontainer.json`, `check.sh`). What protects it is the hook entry (AC-10.10, AC-10.11) and the contaminated check, not hiding the name.

---

## Decisions

**Confirmed:** Postgres 17. Telemetry is turned off instead of having an allowlist entry. The pre-commit typecheck covers the whole project. Init removes template-only files, but the hook tests stay in every project as `pnpm test:hooks`. The `Stop` hook allows three red rounds.

**Also confirmed (added in revision 2):**

1. The **allowlist file** is protected (AC-7.2), along with the other gate files.
2. `mv`, `rm` and output redirection are blocked on protected paths (AC-7.3).
3. The `Stop` hook's **counter resets** on a green verify and at the start of each new user prompt (AC-6.6).
4. `pnpm test:hooks` **runs in CI** as its own job (AC-8.1).
5. Gitleaks runs as the **pinned binary instead of the GitHub Action** (AC-8.5).

**Changed in revision 4:** AC-4.1 targets Colima instead of Docker Desktop, to match the reference development host.
