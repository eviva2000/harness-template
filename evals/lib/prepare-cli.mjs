#!/usr/bin/env node
// pnpm eval:prepare <case> --variant <v> [--work-dir <dir>] [--store-dir <dir>] [--allow-dirty]
//
// Builds one trial clone the way `eval:run` does, runs every guard, prints
// the clone's path and exits. Never calls `claude`.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_STORE_DIR, DEFAULT_WORK_DIR } from "./config.mjs";
import { PrepareError, newRunId, preflight, prepareTrial, writeRunMeta } from "./prepare.mjs";

const USAGE = "Usage: pnpm eval:prepare <case> --variant <v> [--work-dir <dir>] [--store-dir <dir>] [--allow-dirty]";

try {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        variant: { type: "string" },
        "work-dir": { type: "string", default: DEFAULT_WORK_DIR },
        "store-dir": { type: "string", default: DEFAULT_STORE_DIR },
        "allow-dirty": { type: "boolean", default: false },
      },
    });
  } catch (err) {
    throw new PrepareError(`${err.message}\n${USAGE}`);
  }
  const { values, positionals } = parsed;
  if (positionals.length !== 1 || !values.variant) throw new PrepareError(USAGE);

  const pre = preflight({
    caseName: positionals[0],
    workDir: values["work-dir"],
    storeDir: values["store-dir"],
    allowDirty: values["allow-dirty"],
  });
  if (!pre.evalCase.variants.includes(values.variant)) {
    throw new PrepareError(`Unknown variant "${values.variant}". Choose one of: ${pre.evalCase.variants.join(", ")}.`);
  }

  // A fresh run ID that's free in both folders.
  const base = newRunId();
  let runId = base;
  for (let i = 2; existsSync(join(pre.work, runId)) || existsSync(join(pre.store, runId)); i++) runId = `${base}-${i}`;
  const nn = "01";

  const trial = prepareTrial({ ...pre, variant: values.variant, runId, nn });
  writeRunMeta(pre.store, runId, {
    runId,
    case: pre.evalCase.name,
    kind: "prepare",
    sourceCommit: pre.sourceCommit,
    dirty: pre.dirty,
    createdAt: new Date().toISOString(),
    workDir: pre.work,
    storeDir: pre.store,
    variants: { [nn]: values.variant },
    agentsMdSha256: { [values.variant]: trial.agentsMdSha256 },
  });

  console.error(`Prepared run ${runId}, trial ${nn}. Root commit and buggy files: ${trial.trialStore}`);
  console.log(trial.app);
} catch (err) {
  if (!(err instanceof PrepareError)) throw err;
  console.error(`eval:prepare: ${err.message}`);
  process.exit(1);
}
