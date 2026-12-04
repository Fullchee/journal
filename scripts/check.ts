// Runs the check steps that `scripts/check.config.ts` lists. Like CI's `if: !cancelled()`, a failed step doesn't stop the others.
// Shared with rex-mobile: this repo is its source, and `scripts/sync-shared-setup.sh` copies it. Each repo keeps its own config.
import { spawn } from "node:child_process";

import config from "./check.config.ts";

export interface CheckConfig {
  /** Groups run at once; a group's steps run in turn. */
  parallel: string[][];
  /** Run in turn once every group is done, such as a step that reads the coverage a test step writes. */
  after: string[];
}

interface StepResult {
  ok: boolean;
  output: string;
}

interface TimedResult extends StepResult {
  step: string;
  seconds: number;
}

/**
 * Runs every step and prints one line each, plus a failed step's output, in config order.
 * @returns the names of the failed steps.
 */
export const runChecks = async (
  { parallel, after }: CheckConfig,
  run: (step: string) => Promise<StepResult>,
  print: (line: string) => void,
): Promise<string[]> => {
  const runInTurn = async (steps: string[]): Promise<TimedResult[]> => {
    const results: TimedResult[] = [];

    for (const step of steps) {
      const start = performance.now();
      const result = await run(step);

      results.push({ step, ...result, seconds: Math.round((performance.now() - start) / 1000) });
    }

    return results;
  };

  const groups = await Promise.all(parallel.map(async (steps) => runInTurn(steps)));
  const results = [...groups.flat(), ...(await runInTurn(after))];

  for (const { step, ok, output, seconds } of results) {
    print(`${ok ? "ok  " : "FAIL"} ${step} (${seconds}s)`);

    if (!ok) print(output);
  }

  return results.flatMap(({ ok, step }) => (ok ? [] : [step]));
};

const bunRun = (step: string): Promise<StepResult> =>
  new Promise((resolve) => {
    // oxlint-disable-next-line sonarjs/no-os-command-from-path -- bun lives in different folders on macOS and the CI runner
    const child = spawn("bun", ["run", step]);
    let output = "";

    // A chunk can end inside a multi-byte character, so let the stream decode across chunks.
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      output += chunk;
    });
    child.on("close", (code) => {
      resolve({ ok: code === 0, output });
    });
  });

if (import.meta.main) {
  const failed = await runChecks(config, bunRun, (line: string) =>
    process.stdout.write(`${line}\n`),
  );

  if (failed.length > 0) throw new Error(`Failed: ${failed.join(", ")}`);
}
