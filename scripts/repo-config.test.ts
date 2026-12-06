// Guards config values a routine command rewrites, so the failure names the reason instead of a far-off symptom.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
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

const JestConfig = z.looseObject({
  rootDir: z.optional(z.string()),
  cacheDirectory: z.optional(z.string()),
});

const JestConfigModule = z.object({ default: JestConfig });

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

// The owner's global ~/.bunfig.toml and rex-mobile hold packages back 5 days; Renovate must not propose what bun refuses.
test("bunfig.toml and renovate.json5 share the 5-day package age gate", () => {
  const bunSeconds = /^minimumReleaseAge = (?<seconds>\d+)$/mu.exec(
    readFileSync("bunfig.toml", "utf8"),
  );

  const renovateDays = /minimumReleaseAge: "(?<days>\d+) days"/u.exec(
    readFileSync("renovate.json5", "utf8"),
  );

  assert.equal(
    Number(bunSeconds?.groups?.["seconds"]),
    5 * 86_400,
    "set bunfig.toml minimumReleaseAge to 432000",
  );
  assert.equal(
    Number(renovateDays?.groups?.["days"]),
    5,
    'set renovate.json5 minimumReleaseAge to "5 days"',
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

// .oxlintrc.json's suspicious and perf categories warn, and only --deny-warnings makes a warning fail.
test("every Oxlint run denies warnings", () => {
  const preCommit = readFileSync("lefthook.yml", "utf8").split(/^pre-push:$/m, 1)[0] ?? "";
  const lint = readJson("package.json", PackageJson).scripts?.["lint"] ?? "";

  assert.match(preCommit, /run: bunx oxlint --deny-warnings /, "lefthook pre-commit");
  assert.match(lint, /&& oxlint --deny-warnings &&/, "package.json lint");
});

// CI caches only `.cache/`, so a tool cache written elsewhere is lost on every run.
test("every tool cache lives under .cache/", async () => {
  const cacheRoot = path.resolve(".cache");

  const assertInCache = (where: string, location: string) => {
    assert.ok(
      path.resolve(location).startsWith(`${cacheRoot}${path.sep}`),
      `${where}: write the cache under .cache/, not ${location}`,
    );
  };

  for (const tsconfig of ["tsconfig.json", "worker/tsconfig.json", "tsconfig.node.json"]) {
    const file = /"tsBuildInfoFile": "(?<file>[^"]+)"/u.exec(readFileSync(tsconfig, "utf8"))
      ?.groups?.["file"];

    assert.ok(file !== undefined, `${tsconfig}: set compilerOptions.tsBuildInfoFile`);
    assertInCache(tsconfig, path.join(path.dirname(tsconfig), file));
  }

  for (const jestConfig of ["jest.config.ts", "jest.core.config.ts", "worker/jest.config.ts"]) {
    const { default: config } = JestConfigModule.parse(
      await import(pathToFileURL(path.resolve(jestConfig)).href),
    );

    const rootDir = path.resolve(path.dirname(jestConfig), config.rootDir ?? ".");

    assert.ok(config.cacheDirectory !== undefined, `${jestConfig}: set cacheDirectory`);
    assertInCache(
      jestConfig,
      config.cacheDirectory.replace("<rootDir>", () => rootDir),
    );
  }

  const lintCss = readJson("package.json", PackageJson).scripts?.["lint:css"] ?? "";
  const stylelintCache = /--cache-location (?<dir>\S+)/u.exec(lintCss)?.groups?.["dir"];
  assert.ok(stylelintCache !== undefined, "lint:css: pass --cache-location");
  assertInCache("lint:css", stylelintCache);
});

const secretNames = (source: string, pattern: RegExp) =>
  new Set(
    Array.from(source.matchAll(pattern), ([, name = ""]) => name).filter(
      (name) => name !== "TEAM_DOMAIN" && name !== "POLICY_AUD",
    ),
  );

// A secret missing from SECRETS never reaches `alchemy dev`, so local runs fail on it while prod works.
test("alchemy.run.ts lists every Worker secret that worker/lib/env.ts types", () => {
  const typed = secretNames(
    readFileSync("worker/lib/env.ts", "utf8"),
    /^ {2}([A-Z][A-Z_]+)\??: string;$/gm,
  );

  const block =
    /const SECRETS = \[([^\]]*)\]/.exec(readFileSync("alchemy.run.ts", "utf8"))?.[1] ?? "";

  assert.deepEqual(secretNames(block, /"([A-Z_]+)"/g), typed);
});
