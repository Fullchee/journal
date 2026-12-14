import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";
import { EVENING_REVIEW_CRON, HEVY_SYNC_CRON } from "./worker/lib/crons.ts";

const PROD = "prod";
const ACCOUNT_ID = "296a4e1f99974dd2c529d71ef1be56c3";
const HOSTNAME = "journal.fullchee.workers.dev";
const TEAM_DOMAIN = "fullchee.cloudflareaccess.com";

// The free plan allows 5 crons per account.
const CRONS = [HEVY_SYNC_CRON, EVENING_REVIEW_CRON];

// The Macs' service token reaches only these paths: screen time (#32) and the Pomodoro lock's daemon.
const MAC_PATHS = [
  "api/screen-time/mac",
  "api/pomodoro/mac",
  "api/pomodoro/now/mac",
  "api/pomodoro/day/mac",
  "api/pomodoro/sections/mac",
  "api/plan/busy/mac",
  "api/check-ins/mac",
];

const PUBLIC_PATHS = ["privacy", "terms"];

// worker/lib/env.ts types each one.
const SECRETS = [
  "OWNER_EMAIL",
  "DEV_EMAIL",
  "HEVY_HABIT",
  "TODOIST_TOKEN",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REFRESH_TOKEN",
  "NTFY_URL",
];

const publicUri = (path?: string) => ({
  type: "public" as const,
  uri: path === undefined ? HOSTNAME : `${HOSTNAME}/${path}`,
});

// Access guards only prod: `alchemy dev` signs requests in with DEV_EMAIL instead.
const accessApps = Effect.gen(function* () {
  const retain = Alchemy.RemovalPolicy.retain();

  // Access sends a one-time PIN to any email; worker/lib/auth.ts lets in only OWNER_EMAIL.
  const oneTimePin = yield* Cloudflare.Access.IdentityProvider("OneTimePin", {
    type: "onetimepin",
  }).pipe(retain);

  const owner = yield* Cloudflare.Access.Policy("OwnerPolicy", {
    name: "Owner",
    decision: "allow",
    include: [{ loginMethod: oneTimePin.identityProviderId }],
  }).pipe(retain);

  const everyone = yield* Cloudflare.Access.Policy("PublicPolicy", {
    name: "Public",
    decision: "bypass",
    include: ["everyone"],
  });

  // scripts/garmin's GitHub Action posts sleep data with this token.
  const garminToken = yield* Cloudflare.Access.ServiceToken("GarminToken", {
    name: "journal GitHub Action",
    duration: "forever",
  }).pipe(retain);

  const garmin = yield* Cloudflare.Access.Policy("GarminPolicy", {
    name: "garmin-sleep-github-action",
    decision: "non_identity",
    include: [{ serviceToken: garminToken.serviceTokenId }],
  });

  // scripts/setup-screen-time.sh copies this token into each Mac's Keychain.
  const macsToken = yield* Cloudflare.Access.ServiceToken("MacsToken", {
    name: "journal-screen-time-macs",
    duration: "forever",
  }).pipe(retain);

  const macs = yield* Cloudflare.Access.Policy("MacsPolicy", {
    name: "journal-screen-time-macs",
    decision: "non_identity",
    include: [{ serviceToken: macsToken.serviceTokenId }],
  });

  // The app's Managed OAuth signs the Android app in (docs/api-migration.md).
  const site = yield* Cloudflare.Access.Application("SiteApp", {
    applicationId: "8cc3435e-a8d1-4931-9985-e78644265d6e",
    type: "self_hosted",
    name: HOSTNAME,
    domain: HOSTNAME,
    destinations: [publicUri()],
    sessionDuration: "10000h",
    oauthConfiguration: {
      enabled: true,
      grant: { sessionDuration: "730h", accessTokenLifetime: "15m" },
      dynamicClientRegistration: {
        enabled: true,
        allowedUris: ["dev.fullchee.journal://oauth"],
        allowAnyOnLocalhost: false,
        allowAnyOnLoopback: false,
      },
    },
    policies: [
      { id: owner.policyId, precedence: 1 },
      { id: garmin.policyId, precedence: 2 },
    ],
  }).pipe(retain);

  // The workers.dev app that guarded the Worker first; tokens it issued still verify.
  const workersDev = yield* Cloudflare.Access.Application("WorkersDevApp", {
    applicationId: "69bc0f74-f10e-4206-a347-586b80884c4d",
    type: "self_hosted",
    name: "journal - Cloudflare Workers",
    // The journal Worker's script id; the Worker can't name it here, since its POLICY_AUD reads this app.
    destinations: [{ type: "worker", workerId: "1b336f1a0a554bfa8481a36f1cf7b6bc" }],
    sessionDuration: "24h",
    policies: [{ id: owner.policyId, precedence: 1 }],
  }).pipe(retain);

  yield* Cloudflare.Access.Application("PublicPagesApp", {
    applicationId: "dff8fc02-d599-4c71-9de4-a436583dffca",
    type: "self_hosted",
    name: "Public Privacy and Terms pages",
    domain: `${HOSTNAME}/${PUBLIC_PATHS[0]}`,
    destinations: PUBLIC_PATHS.map((path) => publicUri(path)),
    sessionDuration: "24h",
    policies: [{ id: everyone.policyId, precedence: 1 }],
  });

  // A more specific path wins, so the Macs' token reaches nothing else on the site.
  const macsApp = yield* Cloudflare.Access.Application("MacsApp", {
    type: "self_hosted",
    name: "Journal screen time (Macs)",
    domain: `${HOSTNAME}/${MAC_PATHS[0]}`,
    destinations: MAC_PATHS.map((path) => publicUri(path)),
    sessionDuration: "24h",
    policies: [{ id: macs.policyId, precedence: 1 }],
  });

  return Output.interpolate`${site.aud},${workersDev.aud},${macsApp.aud}`;
});

// `bun run api` passes `--env-file .dev.vars`; DEV_EMAIL signs local requests in.
const devSecrets = Effect.gen(function* () {
  const env: Record<string, Redacted.Redacted> = {};

  for (const name of SECRETS) {
    const value = yield* Config.option(Config.Redacted(name));

    if (Option.isSome(value)) env[name] = value.value;
  }

  return env;
});

export default Alchemy.Stack(
  "journal",
  { providers: Cloudflare.providers(), state: Cloudflare.state({ accountId: ACCOUNT_ID }) },
  Effect.gen(function* () {
    const isProd = (yield* Alchemy.Stage) === PROD;
    // Prod keeps the names wrangler created, so the first deploy adopts the live data.
    const liveName = (name: string) => (isProd ? { name } : {});
    const protect = Alchemy.RemovalPolicy.protect(isProd);

    const db = yield* Cloudflare.D1.Database("DB", {
      ...liveName("fullchee-dashboard"),
      migrations: "./worker/migrations",
    }).pipe(protect);

    const attachments = yield* Cloudflare.R2.Bucket("Attachments", {
      ...liveName("fullchee-dashboard-attachments"),
    }).pipe(protect);

    const worker = yield* Cloudflare.Worker("Worker", {
      ...liveName("journal"),
      main: "./worker/index.ts",
      compatibility: { date: "2026-11-01" },
      assets: {
        directory: "./dist",
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/api/*"],
      },
      crons: isProd ? CRONS : [],
      env: {
        DB: db,
        ATTACHMENTS: attachments,
        AI: Cloudflare.Workers.AI(),
        TEAM_DOMAIN,
        POLICY_AUD: isProd ? yield* accessApps : "no-access-in-dev",
        // Prod's secrets come from `wrangler secret put`, which Alchemy leaves alone.
        ...(!isProd && (yield* devSecrets)),
      },
    });

    return { url: worker.url };
  }),
);
