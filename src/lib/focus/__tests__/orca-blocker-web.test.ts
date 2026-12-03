import { defineOrcaBlockerTask, useOrcaBlockerToken } from "@/lib/focus/orca-blocker";

test("off Android, there is no blocker task and no token to hand over", () => {
  expect(() => {
    defineOrcaBlockerTask();
    useOrcaBlockerToken();
  }).not.toThrow();
});
