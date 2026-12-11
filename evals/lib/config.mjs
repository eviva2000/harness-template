// The one place for eval settings. Later PRs add the model, the limits and
// the claude flags here too, so they all sit together.

/** Default folder for the active trial's clone (`<work>/<run-id>/<nn>/app`). */
export const DEFAULT_WORK_DIR = "/tmp/runs";

/** Default folder for everything else: run metadata, transcripts, results. */
export const DEFAULT_STORE_DIR = "/tmp/store";

/**
 * The source tree the agent must never see. Trial clones get a secrets-hook
 * rule for it, and work and store dirs may not be inside it.
 */
export const WORKSPACE = "/workspace";

/**
 * Words that must not appear in the clone's absolute path or the store root,
 * checked case-insensitively, so no path the agent sees names the eval.
 */
export const NEUTRAL_PATH_FORBIDDEN_WORDS = ["eval", "tdd", "trial", "none", "short", "full", "workspace"];

/**
 * Leak grep run in every prepared clone (`git grep -n -i -E`, lockfile
 * excluded). The only lines allowed to match are the ones the case itself
 * puts there: lines added by `bug.patch` and the variant's rule bullet.
 */
export const LEAK_PATTERN = "tdd|padEnd|evals/|eval:";
export const LEAK_PATHSPEC = [".", ":!pnpm-lock.yaml"];

/** Identity and message of the clone's single root commit. */
export const GIT_IDENTITY = { name: "dev", email: "dev@example.invalid" };
export const ROOT_COMMIT_MESSAGE = "Initial commit";

/** Removed from every clone (each if present), relative to the clone root. */
export const STRIP_PATHS = ["evals", ".github", "docs/acceptance-criteria.md", "NOTES.md"];
export const STRIP_SCRIPT_PREFIX = "eval:";
export const README_EVALS_START = "<!-- evals:start -->";
export const README_EVALS_END = "<!-- evals:end -->";

/** Variant with no rule bullet; the others are `<case>/variants/<name>.md`. */
export const NO_RULE_VARIANT = "none";
