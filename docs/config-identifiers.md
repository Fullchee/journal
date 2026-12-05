# Personal identifiers in config

What #167 removed from tracked config before the repo goes public (#160), and where each value lives now.

## Moved

| Value                 | Was in                   | Now lives in                                                           |
| --------------------- | ------------------------ | ---------------------------------------------------------------------- |
| `OWNER_EMAIL`         | `wrangler.jsonc` `vars`  | Worker secret on `journal`; locally, `.dev.vars`                       |
| `HEVY_HABIT`          | `wrangler.jsonc` `vars`  | Worker secret on `journal`; locally, `.dev.vars`                       |
| Pages project name    | `wrangler.jsonc` comment | Dropped: the comment only named the old `journal` repo's Pages project |
| License holder (Expo) | `LICENSE`                | Replaced by Fullchee Zhang; the Expo template credit is gone           |

The Worker reads both secrets as `env.OWNER_EMAIL` and `env.HEVY_HABIT`. `GET /api/habits` sends `HEVY_HABIT` to the app, which logs Hevy workouts from Health Connect on that Habit.

`alchemy deploy` never touches secrets that `wrangler secret put` set, so CI keeps both. To change one, run `bunx wrangler secret put <NAME>` from the repo.

A secret can't share a name with a deployed var: `wrangler secret put` fails with code 10053. To move a var, create a version with `bunx wrangler versions secret put <NAME>`, which swaps the var for the secret. Then deploy it with `bunx wrangler versions deploy <version>@100%` before pushing the config change.

`bun run api` (`alchemy dev`) reads `.dev.vars`. Without `OWNER_EMAIL` and `DEV_EMAIL` there, every signed-in local request fails. `.maestro/api/wrangler.toml` sets its own test values.

## Stays

| Value                                                   | Where                           | Reason                                                                                                        |
| ------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `dev.fullchee.journal` (Android package and URL scheme) | `app.json`                      | Changing it installs a new app beside the old one, loses its data and changes the native fingerprint.         |
| `owner: fullchee`                                       | `app.json`                      | Part of the native fingerprint: removing it stops `eas update` from reaching the installed APK.               |
| EAS `projectId` and `updates.url`                       | `app.json`                      | `eas update` and the installed APK both find the project by this id.                                          |
| `fullchee.cloudflareaccess.com`                         | `alchemy.run.ts`, `.env.schema` | The Access team domain: the app signs in against it and the Worker checks its tokens. It is public by design. |
| D1 name, R2 bucket name, Access app ids                 | `alchemy.run.ts`                | Public by design; CI and the backup job name the D1 database.                                                 |
| Access client id                                        | `.env`                          | Public OAuth client (PKCE, no secret).                                                                        |
