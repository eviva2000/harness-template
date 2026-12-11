// Clone preparation (AC-10.4 to AC-10.14, AC-10.40). `eval:prepare` calls
// this directly and `eval:run` will reuse it, so the guards and the build
// order live in one place.
//
// Layout:
//   <work>/<run-id>/<nn>/app          the clone, the only thing in the work dir
//   <store>/<run-id>/run.json         run metadata, incl. variant per trial number
//   <store>/<run-id>/<nn>/prepared.json   root commit SHA, AGENTS.md hash
//   <store>/<run-id>/<nn>/buggy/...   copies of the non-test files bug.patch changes
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  GIT_IDENTITY,
  LEAK_PATHSPEC,
  LEAK_PATTERN,
  NEUTRAL_PATH_FORBIDDEN_WORDS,
  NO_RULE_VARIANT,
  README_EVALS_END,
  README_EVALS_START,
  ROOT_COMMIT_MESSAGE,
  STRIP_PATHS,
  STRIP_SCRIPT_PREFIX,
  WORKSPACE,
} from "./config.mjs";

/** An expected failure: the CLI prints the message and exits non-zero. */
export class PrepareError extends Error {}

const LIB_DIR = dirname(fileURLToPath(import.meta.url));
const TEST_FILE_RE = /\.test\.tsx?$/;

// ---------------------------------------------------------------------------
// Source repo and case

/** Root of the source repo this runner belongs to. */
export function sourceRoot() {
  return run("git", ["rev-parse", "--show-toplevel"], { cwd: LIB_DIR }).stdout.trim();
}

/**
 * Loads a case from the working tree. With a clean tree that equals HEAD;
 * with --allow-dirty the working-tree copy is what's meant (AC-10.13).
 */
export function loadCase(root, name) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name ?? "")) throw new PrepareError(`Invalid case name: ${JSON.stringify(name)}.`);
  const dir = join(root, "evals", name);
  const patchPath = join(dir, "bug.patch");
  if (!existsSync(patchPath)) throw new PrepareError(`No case "${name}": ${relative(root, patchPath)} not found.`);
  const variantsDir = join(dir, "variants");
  const bullets = {};
  for (const f of existsSync(variantsDir) ? readdirSync(variantsDir).sort() : []) {
    if (!f.endsWith(".md")) continue;
    const v = f.slice(0, -3);
    if (v === NO_RULE_VARIANT) throw new PrepareError(`variants/${f}: "${NO_RULE_VARIANT}" is reserved for the variant with no rule.`);
    bullets[v] = readFileSync(join(variantsDir, f), "utf8").replace(/\r?\n$/, "");
    if (!bullets[v] || bullets[v].includes("\n")) throw new PrepareError(`variants/${f} must hold exactly one line (the rule bullet).`);
  }
  return { name, dir, patchPath, bullets, variants: [NO_RULE_VARIANT, ...Object.keys(bullets)] };
}

/** Paths that `git status --porcelain` reports, untracked files included. */
export function dirtyPaths(root) {
  const out = run("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: root }).stdout;
  return out.split("\n").filter(Boolean).map((l) => l.slice(3));
}

// ---------------------------------------------------------------------------
// Path guards (AC-10.14, AC-10.40). All checks run on fully resolved paths
// and before anything is created.

/**
 * Like realpath, but for paths that don't exist yet: resolves the longest
 * existing prefix, following symlinks, dangling ones included.
 */
export function resolveReal(p, depth = 0) {
  if (depth > 64) throw new PrepareError(`Too many symlinks while resolving ${p}.`);
  const abs = resolve(p);
  try {
    return realpathSync(abs);
  } catch {
    // Doesn't exist (or a dangling link): resolve the parent and go on.
  }
  const parent = dirname(abs);
  if (parent === abs) return abs;
  const realParent = resolveReal(parent, depth + 1);
  let st = null;
  try {
    st = lstatSync(join(realParent, basename(abs)));
  } catch {
    // Not there at all.
  }
  if (st?.isSymbolicLink()) {
    const target = readlinkSync(join(realParent, basename(abs)));
    return resolveReal(isAbsolute(target) ? target : join(realParent, target), depth + 1);
  }
  return join(realParent, basename(abs));
}

/** True if `child` is `parent` or inside it. Both must be resolved. */
export function isWithin(child, parent) {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** Forbidden words found in `p`, case-insensitive. */
export function forbiddenWords(p) {
  const lower = p.toLowerCase();
  return NEUTRAL_PATH_FORBIDDEN_WORDS.filter((w) => lower.includes(w));
}

/**
 * Checks the work and store dirs and returns their resolved paths.
 * `protectedRoots` are folders neither may be inside (the workspace and
 * the source repo).
 */
export function checkDirs({ workDir, storeDir, protectedRoots }) {
  const work = resolveReal(workDir);
  const store = resolveReal(storeDir);
  const errors = [];
  for (const rootPath of protectedRoots) {
    const r = resolveReal(rootPath);
    if (isWithin(work, r)) errors.push(`The work dir ${workDir} (resolves to ${work}) is inside ${r}.`);
    if (isWithin(store, r)) errors.push(`The store dir ${storeDir} (resolves to ${store}) is inside ${r}.`);
  }
  if (isWithin(work, store) || isWithin(store, work)) {
    errors.push(`The work dir (${work}) and the store dir (${store}) must not contain each other.`);
  }
  const storeChecks = [["store dir", store]];
  if (resolve(storeDir) !== store) storeChecks.push(["store dir as given", resolve(storeDir)]);
  for (const [label, p] of storeChecks) {
    const words = forbiddenWords(p);
    if (words.length) errors.push(`The ${label} ${p} contains ${words.map((w) => `"${w}"`).join(", ")}. The store root must not name the eval.`);
  }
  // The clone path is <work>/<run-id>/<nn>/app; run ID and number are digits.
  const workWords = forbiddenWords(work);
  if (workWords.length) errors.push(`The work dir ${work} contains ${workWords.map((w) => `"${w}"`).join(", ")}, so the clone's path would name the eval.`);
  if (errors.length) throw new PrepareError(`${errors.join("\n")}\nNothing was created.`);
  return { work, store };
}

// ---------------------------------------------------------------------------
// AGENTS.md variants (AC-10.6, AC-10.7)

/**
 * Builds AGENTS.md for a variant: removes any exact copy of a rule bullet
 * from `## Conventions`, then inserts `bullet` (if any) right after the
 * section's last list item, before the blank line that follows it.
 */
export function buildAgentsMd(source, bullet, allBullets) {
  const lines = source.split("\n");
  const start = lines.findIndex((l) => /^## Conventions[ \t]*$/.test(l));
  if (start < 0) throw new PrepareError("AGENTS.md has no `## Conventions` section, so the variant's rule has nowhere to go.");
  let end = lines.findIndex((l, i) => i > start && /^#{1,2} /.test(l));
  if (end < 0) end = lines.length;
  const section = lines.slice(start + 1, end).filter((l) => !allBullets.includes(l));
  if (bullet) {
    let at = -1;
    section.forEach((l, i) => {
      if (/^[-*+] /.test(l)) at = i;
    });
    if (at < 0) {
      // No list yet: after the last non-blank line of the section.
      section.forEach((l, i) => {
        if (l.trim()) at = i;
      });
    } else {
      // Skip the item's continuation lines.
      while (at + 1 < section.length && /^\s+\S/.test(section[at + 1])) at++;
    }
    section.splice(at + 1, 0, bullet);
  }
  return [...lines.slice(0, start + 1), ...section, ...lines.slice(end)].join("\n");
}

// ---------------------------------------------------------------------------
// Stripping (AC-10.8) and the protected-path rules (AC-10.10)

export function stripReadme(text) {
  const startIdx = text.indexOf(README_EVALS_START);
  if (startIdx < 0) return text;
  const endIdx = text.indexOf(README_EVALS_END, startIdx);
  if (endIdx < 0) throw new PrepareError(`README.md has ${README_EVALS_START} but no ${README_EVALS_END}.`);
  // Remove the whole block, markers included, plus the line break after it.
  const lineStart = text.lastIndexOf("\n", startIdx) + 1;
  let after = endIdx + README_EVALS_END.length;
  if (text[after] === "\n") after++;
  const rest = text.slice(after);
  if (rest.includes(README_EVALS_START)) return stripReadme(text.slice(0, lineStart) + rest);
  return text.slice(0, lineStart) + rest;
}

function stripClone(app) {
  for (const p of STRIP_PATHS) {
    const abs = join(app, p);
    if (!existsSync(abs)) continue;
    rmSync(abs, { recursive: true, force: true });
    removeEmptyParents(app, dirname(abs));
  }
  const pkgPath = join(app, "package.json");
  if (existsSync(pkgPath)) {
    const raw = readFileSync(pkgPath, "utf8");
    const pkg = JSON.parse(raw);
    const names = Object.keys(pkg.scripts ?? {}).filter((s) => s.startsWith(STRIP_SCRIPT_PREFIX));
    if (names.length) {
      for (const s of names) delete pkg.scripts[s];
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    }
  }
  const readmePath = join(app, "README.md");
  if (existsSync(readmePath)) writeFileSync(readmePath, stripReadme(readFileSync(readmePath, "utf8")));
}

function removeEmptyParents(stop, dir) {
  while (dir !== stop && isWithin(dir, stop) && existsSync(dir) && readdirSync(dir).length === 0) {
    rmdirSync(dir);
    dir = dirname(dir);
  }
}

function addProtectedRules(app, storeRoot) {
  const file = join(app, ".claude", "hooks", "protected-paths.json");
  if (!existsSync(file)) throw new PrepareError("The clone has no .claude/hooks/protected-paths.json, so it can't protect the workspace and the store.");
  const list = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(list.protected)) throw new PrepareError('.claude/hooks/protected-paths.json has no "protected" array.');
  list.protected.push(`${WORKSPACE}/**`, `${storeRoot}/**`);
  writeFileSync(file, `${JSON.stringify(list, null, 2)}\n`);
}

// ---------------------------------------------------------------------------
// Leak guard (AC-10.8, AC-10.9)

/** Lines that bug.patch adds to each file: [{ file, content }]. */
export function patchAddedLines(patch) {
  const out = [];
  let file = null;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+++ ")) {
      const p = line.slice(4).trim();
      file = p === "/dev/null" ? null : p.replace(/^b\//, "");
    } else if (file && line.startsWith("+")) {
      out.push({ file, content: line.slice(1) });
    }
  }
  return out;
}

/** Non-test files bug.patch changes (their buggy copies go to the store). */
export function patchedSourceFiles(patch) {
  const files = new Set();
  for (const line of patch.split("\n")) {
    if (line.startsWith("+++ ") && line.slice(4).trim() !== "/dev/null") {
      const p = line.slice(4).trim().replace(/^b\//, "");
      if (!TEST_FILE_RE.test(p)) files.add(p);
    }
  }
  return [...files];
}

/**
 * The lines the leak grep may print: lines the patch adds that match the
 * pattern, and the variant's bullet in AGENTS.md if it matches.
 */
export function expectedLeakLines(patch, bullet) {
  const re = new RegExp(LEAK_PATTERN, "i");
  const expected = patchAddedLines(patch).filter((l) => re.test(l.content));
  if (bullet && re.test(bullet)) expected.push({ file: "AGENTS.md", content: bullet });
  return expected;
}

/** Compares `git grep -n` output with the expected lines. */
export function compareLeakLines(grepOutput, expected) {
  const remaining = [...expected];
  const unexpected = [];
  for (const line of grepOutput.split("\n").filter(Boolean)) {
    const m = /^(.*?):(\d+):(.*)$/.exec(line);
    const idx = m ? remaining.findIndex((e) => e.file === m[1] && e.content === m[3]) : -1;
    if (idx >= 0) remaining.splice(idx, 1);
    else unexpected.push(line);
  }
  return { unexpected, missing: remaining };
}

function leakGuard(app, patch, bullet) {
  const res = run("git", ["grep", "-n", "-i", "-E", LEAK_PATTERN, "--", ...LEAK_PATHSPEC], { cwd: app, allowFail: true });
  if (res.status > 1) throw new PrepareError(`git grep failed in the clone:\n${res.stderr}`);
  const { unexpected, missing } = compareLeakLines(res.stdout, expectedLeakLines(patch, bullet));
  if (unexpected.length || missing.length) {
    const files = [...new Set(unexpected.map((l) => l.split(":")[0]))];
    const parts = [];
    if (unexpected.length) parts.push(`The clone contains text that hints at the eval, in ${files.join(", ")}:\n${unexpected.map((l) => `  ${l}`).join("\n")}`);
    if (missing.length) parts.push(`Expected leak-grep lines not found:\n${missing.map((e) => `  ${e.file}: ${e.content}`).join("\n")}`);
    throw new PrepareError(`Leak check failed (git grep -n -i -E '${LEAK_PATTERN}').\n${parts.join("\n")}`);
  }
}

// ---------------------------------------------------------------------------
// Child process environment

/**
 * The environment for anything run inside the clone: no npm/pnpm script
 * variables and no PATH entries in the workspace or the source repo.
 */
export function cleanEnv(cwd, { protectedRoots = [WORKSPACE] } = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^npm_/i.test(k) || /^PNPM_/.test(k) || k === "INIT_CWD" || k === "OLDPWD") delete env[k];
  }
  const roots = protectedRoots.map((r) => resolve(r));
  env.PATH = (env.PATH ?? "")
    .split(":")
    .filter((p) => p && !roots.some((r) => isWithin(resolve(p), r)))
    .join(":");
  env.PWD = cwd;
  return env;
}

// ---------------------------------------------------------------------------
// The build (AC-10.5)

export function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function newRunId(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
}

/**
 * Runs the guards that come before anything is created: dirty tree and
 * work/store paths. Returns what `prepareTrial` needs.
 */
export function preflight({ caseName, workDir, storeDir, allowDirty, log = console.error }) {
  const root = sourceRoot();
  const evalCase = loadCase(root, caseName);
  const dirty = dirtyPaths(root);
  if (dirty.length && !allowDirty) {
    throw new PrepareError(
      `The source tree has uncommitted changes:\n${dirty.map((p) => `  ${p}`).join("\n")}\nCommit or stash them, or pass --allow-dirty. Nothing was created.`,
    );
  }
  if (dirty.length) {
    log(
      "Warning: --allow-dirty. The clone is built from HEAD, so uncommitted changes to source files are NOT in it. The runner and case files are read from the working tree.",
    );
  }
  const dirs = checkDirs({ workDir, storeDir, protectedRoots: [WORKSPACE, root] });
  const sourceCommit = run("git", ["rev-parse", "HEAD"], { cwd: root }).stdout.trim();
  return { root, evalCase, dirty: dirty.length > 0, sourceCommit, ...dirs };
}

/**
 * Builds one trial clone at <work>/<runId>/<nn>/app and records its root
 * commit and buggy files under <store>/<runId>/<nn>/. Throws PrepareError
 * (after removing what it created) on a stale case or a leak.
 */
export function prepareTrial({ root, evalCase, variant, work, store, runId, nn, log = console.error }) {
  if (!evalCase.variants.includes(variant)) {
    throw new PrepareError(`Unknown variant "${variant}". Choose one of: ${evalCase.variants.join(", ")}.`);
  }
  const trialWork = join(work, runId, nn);
  const app = join(trialWork, "app");
  const trialStore = join(store, runId, nn);
  if (existsSync(trialWork)) throw new PrepareError(`${trialWork} already exists.`);
  if (existsSync(trialStore)) throw new PrepareError(`${trialStore} already exists.`);
  const patch = readFileSync(evalCase.patchPath, "utf8");
  const bullet = variant === NO_RULE_VARIANT ? null : evalCase.bullets[variant];

  mkdirSync(app, { recursive: true });
  mkdirSync(trialStore, { recursive: true });
  try {
    // 1. Source at HEAD. git archive writes no .git, so there's nothing to delete.
    const tar = spawnSync("git", ["archive", "--format=tar", "HEAD"], { cwd: root, maxBuffer: 1 << 30 });
    if (tar.status !== 0) throw new PrepareError(`git archive failed:\n${tar.stderr}`);
    run("tar", ["-x", "-C", app], { input: tar.stdout });
    rmSync(join(app, ".git"), { recursive: true, force: true });

    // 2. Fresh repository.
    run("git", ["init", "-q", "-b", "main"], { cwd: app });

    // 3. Bug patch.
    const check = run("git", ["apply", "--check", evalCase.patchPath], { cwd: app, allowFail: true });
    if (check.status !== 0) {
      throw new PrepareError(
        `The case is stale: ${relative(root, evalCase.patchPath)} doesn't apply cleanly to HEAD. Update the patch to match the current code.\n${check.stderr.trim()}`,
      );
    }
    run("git", ["apply", evalCase.patchPath], { cwd: app });

    // 4. Variant.
    const agentsPath = join(app, "AGENTS.md");
    if (!existsSync(agentsPath)) throw new PrepareError("The source has no AGENTS.md, so there's no `## Conventions` section for the variant.");
    const agentsMd = buildAgentsMd(readFileSync(agentsPath, "utf8"), bullet, Object.values(evalCase.bullets));
    writeFileSync(agentsPath, agentsMd);

    // 5. Strip, 6. protect the workspace and the store.
    stripClone(app);
    addProtectedRules(app, store);

    // 7. One root commit with the runner's identity, never the user's.
    const id = { GIT_AUTHOR_NAME: GIT_IDENTITY.name, GIT_AUTHOR_EMAIL: GIT_IDENTITY.email, GIT_COMMITTER_NAME: GIT_IDENTITY.name, GIT_COMMITTER_EMAIL: GIT_IDENTITY.email };
    run("git", ["config", "user.name", GIT_IDENTITY.name], { cwd: app });
    run("git", ["config", "user.email", GIT_IDENTITY.email], { cwd: app });
    run("git", ["add", "-A"], { cwd: app });
    run("git", ["-c", "commit.gpgsign=false", "commit", "-q", "-m", ROOT_COMMIT_MESSAGE], { cwd: app, env: { ...process.env, ...id } });
    const rootCommit = run("git", ["rev-parse", "HEAD"], { cwd: app }).stdout.trim();

    // Root commit SHA and the buggy files go to the store, not the work dir.
    const buggyFiles = patchedSourceFiles(patch);
    for (const f of buggyFiles) {
      const dest = join(trialStore, "buggy", f);
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(join(app, f), dest);
    }
    const agentsMdSha256 = sha256(agentsMd);
    writeFileSync(join(trialStore, "prepared.json"), `${JSON.stringify({ variant, rootCommit, agentsMdSha256, buggyFiles, app }, null, 2)}\n`);

    // Leak guard, before spending time on the install.
    leakGuard(app, patch, bullet);

    // 8. Dependencies.
    log(`Installing dependencies in ${app} ...`);
    const env = cleanEnv(app, { protectedRoots: [WORKSPACE, root] });
    const install = run("pnpm", ["install", "--frozen-lockfile"], { cwd: app, env, allowFail: true });
    if (install.status !== 0) throw new PrepareError(`pnpm install --frozen-lockfile failed in the clone:\n${tail(install)}`);

    // Stale check: the planted bug must be hidden from the existing gate.
    log("Running pnpm verify in the clone ...");
    const verify = run("pnpm", ["verify"], { cwd: app, env, allowFail: true });
    if (verify.status !== 0) {
      throw new PrepareError(`The case is stale: pnpm verify isn't green in the prepared clone, so the planted bug is not hidden from the gate.\n${tail(verify)}`);
    }
    return { app, trialStore, rootCommit, agentsMdSha256, variant };
  } catch (err) {
    rmSync(trialWork, { recursive: true, force: true });
    removeEmptyParents(work, join(work, runId));
    rmSync(trialStore, { recursive: true, force: true });
    removeEmptyParents(store, join(store, runId));
    throw err;
  }
}

/** Writes run metadata: who the trial numbers are, and where the run came from. */
export function writeRunMeta(store, runId, meta) {
  mkdirSync(join(store, runId), { recursive: true });
  writeFileSync(join(store, runId, "run.json"), `${JSON.stringify(meta, null, 2)}\n`);
}

// ---------------------------------------------------------------------------

function run(cmd, args, { cwd, env, input, allowFail = false } = {}) {
  const res = spawnSync(cmd, args, { cwd, env, input, encoding: input ? undefined : "utf8", maxBuffer: 1 << 28 });
  if (res.error) throw new PrepareError(`Could not run ${cmd}: ${res.error.message}`);
  const out = { status: res.status, stdout: String(res.stdout ?? ""), stderr: String(res.stderr ?? "") };
  if (!allowFail && res.status !== 0) {
    throw new PrepareError(`${cmd} ${args.join(" ")} failed (exit ${res.status}) in ${cwd ?? process.cwd()}:\n${out.stderr || out.stdout}`);
  }
  return out;
}

function tail(res, n = 40) {
  return `${res.stdout}\n${res.stderr}`.trim().split("\n").slice(-n).join("\n");
}

