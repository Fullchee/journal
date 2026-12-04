import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";

import { runChecks } from "./check.ts";

const collect = () => {
  const printed: string[] = [];

  return {
    printed,
    print: (line: string) => {
      printed.push(line);
    },
  };
};

test("runChecks runs every step after a failure and prints only the failed output", async () => {
  const ran: string[] = [];
  const { printed, print } = collect();

  const run = async (step: string) => {
    ran.push(step);

    return await Promise.resolve({ ok: step !== "lint", output: `${step} output` });
  };

  const failed = await runChecks(
    { parallel: [["lint", "typecheck"]], after: ["fallow"] },
    run,
    print,
  );

  assert.deepEqual(ran, ["lint", "typecheck", "fallow"]);
  assert.deepEqual(failed, ["lint"]);
  assert.deepEqual(printed, [
    "FAIL lint (0s)",
    "lint output",
    "ok   typecheck (0s)",
    "ok   fallow (0s)",
  ]);
});

test("runChecks runs the groups at once", { timeout: 1000 }, async () => {
  const started = new EventTarget();
  const { print } = collect();

  // lint waits for test to start: run in turn, the groups would never finish.
  const run = async (step: string) => {
    if (step === "lint") await once(started, "test");
    else started.dispatchEvent(new Event("test"));

    return { ok: true, output: "" };
  };

  const failed = await runChecks({ parallel: [["lint"], ["test"]], after: [] }, run, print);

  assert.deepEqual(failed, []);
});

test("runChecks runs a group's steps in turn and the after steps once every group is done", async () => {
  const events: string[] = [];
  const { printed, print } = collect();

  const run = async (step: string) => {
    events.push(`start ${step}`);
    await new Promise((resolve) => setImmediate(resolve));
    events.push(`end ${step}`);

    return { ok: true, output: "" };
  };

  await runChecks({ parallel: [["lint", "typecheck"], ["test"]], after: ["fallow"] }, run, print);

  assert.ok(events.indexOf("end lint") < events.indexOf("start typecheck"));
  assert.equal(events.indexOf("start fallow"), events.length - 2);
  assert.deepEqual(printed, [
    "ok   lint (0s)",
    "ok   typecheck (0s)",
    "ok   test (0s)",
    "ok   fallow (0s)",
  ]);
});

const slowFailingLint = async (step: string) => {
  if (step === "lint") await new Promise((resolve) => setTimeout(resolve, 20));

  return { ok: step === "test", output: `${step} output` };
};

test("runChecks prints the steps in config order, not finish order", async () => {
  const { printed, print } = collect();

  await runChecks({ parallel: [["lint"], ["test"]], after: [] }, slowFailingLint, print);

  assert.deepEqual(printed, ["FAIL lint (0s)", "lint output", "ok   test (0s)"]);
});
