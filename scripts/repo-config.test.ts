// Guards config values a routine command rewrites, so the failure names the reason instead of a far-off symptom.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as z from "zod/mini";

const Versions = z.optional(z.record(z.string(), z.string()));

const ExpoInstall = z.object({ exclude: z.array(z.string()) });

const ExpoConfig = z.object({ install: ExpoInstall });

const PackageJson = z.looseObject({
  scripts: Versions,
  dependencies: Versions,
  devDependencies: Versions,
  expo: z.optional(ExpoConfig),
});

const Web = z.object({ output: z.string() });

const AppJson = z.object({ expo: z.object({ web: Web }) });

const readJson = <T>(path: string, schema: z.ZodMiniType<T>): T =>
  schema.parse(JSON.parse(readFileSync(path, "utf8")));

const PACKAGES = ["package.json"];

test("bun run script names namespace with a colon, never a hyphen", () => {
  for (const path of PACKAGES) {
    const names = Object.keys(readJson(path, PackageJson).scripts ?? {});

    for (const name of names) {
      assert.doesNotMatch(
        name,
        /-/,
        `${path}: rename "${name}" to use a colon namespace (e.g. "lint:css")`,
      );
    }
  }
});

test("the typescript package stays the TS 6 alias that typescript-eslint needs", () => {
  for (const path of PACKAGES) {
    const { devDependencies, dependencies } = readJson(path, PackageJson);
    const version = devDependencies?.["typescript"] ?? dependencies?.["typescript"];

    if (version !== undefined) {
      assert.match(
        version,
        /^npm:@typescript\/typescript6@/,
        `${path}: typescript-eslint needs TS 6's API; root @typescript/native supplies TS 7's tsc. Never bun add typescript@7.`,
      );
    }
  }
});

test("web output stays single-page", () => {
  assert.equal(
    readJson("app.json", AppJson).expo.web.output,
    "single",
    "with server output, hydration keeps the server's default theme colours and phone layout",
  );
});

test("expo install --fix leaves the TS 6 alias alone", () => {
  const exclude = readJson("package.json", PackageJson).expo?.install.exclude ?? [];

  assert.ok(
    exclude.includes("typescript"),
    "list typescript in package.json expo.install.exclude, or expo install --fix rewrites the TS 6 alias to TS 7",
  );
});

test("mise.toml alone pins Node and Bun", () => {
  const mise = readFileSync("mise.toml", "utf8");

  for (const tool of ["node", "bun"]) {
    assert.match(
      mise,
      new RegExp(`^${tool} = "\\d+\\.\\d+\\.\\d+"$`, "mu"),
      `pin ${tool} in mise.toml`,
    );
  }

  const keys = Object.keys(readJson("package.json", PackageJson));

  for (const key of ["engines", "packageManager"]) {
    assert.ok(
      !keys.includes(key),
      `drop package.json ${key}: mise.toml pins Node and Bun, and a second copy drifts`,
    );
  }
});

const ClaudeSettings = z.object({ enabledPlugins: z.record(z.string(), z.boolean()) });

const McpServers = z.object({ servers: z.record(z.string(), z.unknown()) });

const OpencodeJson = z.object({ mcp: McpServers });

// OpenCode can't load Claude plugins, so opencode.json repeats each plugin's MCP server.
const PLUGINS_WITHOUT_MCP = new Set(["worktrunk@worktrunk"]);

test("opencode.json has the MCP server of every Claude plugin", () => {
  const { enabledPlugins } = readJson(".claude/settings.json", ClaudeSettings);
  const servers = Object.keys(readJson("opencode.json", OpencodeJson).mcp.servers);

  for (const [id, on] of Object.entries(enabledPlugins)) {
    if (!on || PLUGINS_WITHOUT_MCP.has(id)) continue;
    const name = id.slice(0, id.indexOf("@"));
    assert.ok(
      servers.includes(name),
      `add the ${id} plugin's MCP server to opencode.json as "${name}", and its skills to setup.sh's OpenCode stage`,
    );
  }
});

test("every new worktree runs setup-worktree.sh from post-checkout", () => {
  const postCheckout = readFileSync("lefthook.yml", "utf8").split(/^post-checkout:$/m, 2)[1] ?? "";

  assert.match(
    postCheckout,
    /run: scripts\/setup-worktree\.sh/,
    "Orca and plain git worktree add skip wt's pre-start hook, so a worktree would miss mise.local.toml",
  );
});
