# UX ideation methods for a one-user app

Researched 2026-11-28 for #46. Sources: Nielsen Norman Group, Christensen Institute, jobstobedone.org (Bob Moesta), Product Talk (Teresa Torres), Stripe and Google DevRel write-ups on friction logs, and public agent-skill repos on GitHub.

## Answer

- **Goal**: generate new UX ideas, not audit what exists. The audit side is covered (`android-ux-practices.md`, the `android-ux-audit` workflow, `/impeccable critique`).
- **Best fit here**: methods that read what the owner already did, not methods that ask the owner for more. The owner's D1 rows and Sentry breadcrumbs, replays and feedback are a ready-made diary study.
- **Top three**: a friction log over a week of the owner's own data, job stories, and "how might we" questions. Together they go from evidence to problem to idea.
- **Poor fit**: Kano surveys, switch interviews with many people and competitive usability testing all assume many users or a budget. Each has a one-person variant below.
- **Installed skills**: none generates ideas from usage data. `/impeccable critique` and `delight` come closest, but they start from a screen, not from what happened.
- **Public skills exist** for JTBD and opportunity solution trees, but they target product managers with stakeholders. None reads an app's own telemetry.
- **Recommendation**: add one small project skill, `friction-review`, that writes a friction log from a week of data and files issues. See the end.

## Methods

Each row: what it is, how one owner plus an agent would run it here, and the primary source.

### Diary study, from the data already logged

- **What**: participants log entries over days or weeks, so researchers see habits, motivation and change over time. NN/g names three triggers: event-based, interval-based and signal-based (a prompt). ([NN/g: Defining diary studies](https://www.nngroup.com/articles/diary-studies/))
- **Here**: the app already is the diary. Each Check-in, Habit log and Reschedule is an event-based entry. The 12:30 Check-in prompt is a signal-based one.
- **Agent run**: read a week of rows through the `journal` skill and a week of Sentry breadcrumbs, replays and user feedback through `sentry-cli`. Look for gaps, repeats and slow paths.
- **Invented example**: "Habit 'Stretch' was rescheduled four days running, each time between 22:00 and 22:10."
- **Zero input**: yes. Do not add new prompts to collect diary entries.

### Friction log

- **What**: a written, as-you-go account of using a product, noting every confusion or roadblock, small ones included. Google DevRel uses it; Aja Hammerly defines it as "a document that lists all the little stuff that makes the tool hard to use". ([Aja Hammerly: Friction logs](https://dev.to/thagomizer/friction-logs-3110))
- **Stripe's version** starts with a persona and goal, states the log's size, and marks good and bad moments. Every new hire learns it. ([Mike Bifulco for Stripe, on dev.to](https://dev.to/stripe/how-we-use-friction-logs-to-improve-products-at-stripe-i6p); the post now returns 404. Summary: [Pragmatic Engineer: Inside Stripe, part 2](https://newsletter.pragmaticengineer.com/p/stripe-part-2))
- **Key rule**: report the experience, not the fix. A fix in the log stops people from brainstorming other options.
- **Here**: the agent writes the log in the owner's voice from replays and breadcrumbs, not from memory. Each entry cites a timestamp.
- **Invented example**: "09:14 opened Today. Scrolled past three done Habits to reach 'Water'. Tapped twice; first tap missed."

### Dogfooding

- **What**: the team uses its own product daily. The term traces to a 1988 Microsoft email from Paul Maritz, "Eating our own Dogfood". ([Wikipedia: Eating your own dog food](https://en.wikipedia.org/wiki/Eating_your_own_dog_food); no first-party copy of the email is public.)
- **Here**: the owner is the only user, so dogfooding already runs every day. The gap is capture, not use: what the owner notices is lost unless someone writes it down.
- **Agent run**: the friction log above is the capture step. Sentry user feedback is the one-tap path for anything the data cannot show.

### Jobs to be done: job stories and switch interviews

- **What**: people "hire" a product to make progress in a given circumstance. Clayton Christensen and Bob Moesta built the theory around the forces that push and pull people toward a choice. ([Christensen Institute: Jobs to be done](https://www.christenseninstitute.org/theory/jobs-to-be-done/))
- **Job story**: "When [situation], I want to [motivation], so I can [outcome]." It replaces the role in a user story with the situation. Alan Klement wrote it up in 2013 on JTBD.info. ([Klement: Replacing the user story with the job story](https://jtbd.info/replacing-the-user-story-with-the-job-story-af7cdee10c27); the page did not load during research, so the template comes from citing papers.)
- **Switch interview**: rebuild the timeline of one real switch, from the first thought to the purchase, and the forces at each step. ([jobstobedone.org: the timeline](https://jobstobedone.org/the-timeline/), [switch interview](https://jobstobedone.org/switch-interview/))
- **Here**: one switch interview fits. The owner switched from the old `journal` web app, and earlier from apps like HabitNow. One session, run with `/interview-me`, gives the forces once.
- **Agent run**: turn each friction-log cluster into one job story. Invented example: "When I'm in Storm at night, I want to clear tomorrow's Habits in one tap, so I can sleep without guilt."

### "How might we" questions

- **What**: reframe a problem as "How might we …?" before brainstorming, so people stop pitching pet solutions. Keep the solution out of the question and state the outcome. ([NN/g: Using "how might we" questions](https://www.nngroup.com/articles/how-might-we-questions/), [Stanford d.school](https://dschool.stanford.edu/tools/how-might-we-questions))
- **Here**: the agent writes two or three HMW questions per job story, then three ideas per question.
- **Invented example**: "How might we make an evening Reschedule feel like a plan, not a miss?"

### Opportunity solution tree

- **What**: a tree with a desired outcome at the root, opportunities (needs, pain points) below it, solutions below those and assumption tests at the base. Opportunities come from stories of real past behavior, not guesses. ([Teresa Torres, Product Talk: Opportunity solution trees](https://www.producttalk.org/opportunity-solution-trees/))
- **Here**: the outcome is already in `PRODUCT.md`: daily use even in Storm, and better reviews. Friction-log findings become opportunities.
- **Agent run**: keep the tree as the parent issue of a `/wayfinder` map, with one child issue per opportunity. Test the riskiest assumption with `/prototype` before building.

### Cognitive walkthrough

- **What**: an expert walks a task step by step and asks four questions: will the user try the right thing, notice the control, link it to the goal, and see progress. It tests learnability for a new user. Clayton Lewis and colleagues introduced it in 1990. ([NN/g: Cognitive walkthroughs](https://www.nngroup.com/articles/cognitive-walkthroughs/))
- **Here**: weak fit. The owner is an expert, not a new user. It helps one case: a new feature, or a flow done in Storm with little focus.
- **Agent run**: walk the flow on the web build with `screenshot-web` or `agent-browser`, playing "the owner in Storm".

### Competitive teardown

- **What**: compare your design with competitors, either by expert review or by having users do the same tasks in each. NN/g notes full tests are costly. ([NN/g: Competitive usability evaluations](https://www.nngroup.com/articles/competitive-usability-evaluations/))
- **Here**: the expert-review form fits. The repo already did this for habit apps (`habitnow.md`, `habit-tracker-best-practices.md`).
- **Agent run**: `/research` one competitor flow per question, and cite it in the issue it informs.

### Kano model

- **What**: Noriaki Kano's 1984 model sorts features by how their presence or absence changes satisfaction: must-be, one-dimensional, attractive, indifferent and reverse. It runs as a paired survey. ([University of Cambridge IfM: Kano model](https://www.ifm.eng.cam.ac.uk/research/dmg/tools-and-techniques/kano-model/))
- **Here**: weak fit. A survey of one person adds routine input and says little. Use the categories only as labels when ranking ideas.

## Agent skills

### Public skills

| Skill                                                                                                                                                                 | Covers                                            | Fit here                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------- |
| [deanpeters/Product-Manager-Skills](https://github.com/deanpeters/Product-Manager-Skills): `opportunity-solution-tree`, `jobs-to-be-done`, `usage-data-investigation` | OST, JTBD, usage data, discovery interviews       | Written for PMs with stakeholders; borrow the templates |
| [haabe/mycelium `friction-log`](https://github.com/haabe/mycelium)                                                                                                    | Friction log, "report experience, not fixes"      | Good rule set; tied to the Mycelium framework           |
| [educlopez/ui-craft `friction-log`](https://github.com/educlopez/ui-craft/tree/main/.claude/skills/friction-log)                                                      | Files papercuts as `friction` GitHub issues       | For developer papercuts, not product UX                 |
| [huntsyea/product-skills](https://github.com/huntsyea/product-skills)                                                                                                 | Continuous discovery, JTBD                        | Interview-based; assumes many customers                 |
| [anthropics/skills](https://github.com/anthropics/skills)                                                                                                             | No ideation or discovery skill (checked the list) | None                                                    |

None reads an app's own telemetry to find ideas. I read only the `SKILL.md` heads, not whole skills.

### Installed skills

Repo skills in `.claude/skills/`, global skills in `~/.claude/skills/`, and the `android-ux-audit` and `android-ux-fix` workflows in `.claude/workflows/`.

| Method                      | Covered by                                                                     | Coverage |
| --------------------------- | ------------------------------------------------------------------------------ | -------- |
| Diary study (own data)      | `journal` reads rows; `sentry-cli` reads events. Nothing analyses them for UX. | Partly   |
| Friction log                | None                                                                           | None     |
| Dogfooding                  | `agent-browser` (`skills get dogfood`) runs exploratory QA, not daily use      | Partly   |
| Job stories                 | None; `/interview-me` and `/grilling` ask questions but write no job stories   | None     |
| Switch interview            | `/interview-me` can run the session; no JTBD timeline or forces                | Partly   |
| How might we                | None                                                                           | None     |
| Opportunity solution tree   | `/wayfinder` maps decisions as issues; `/prototype` tests one assumption       | Partly   |
| Cognitive walkthrough       | `/impeccable critique` persona walk; `android-ux-audit` checklist              | Partly   |
| Competitive teardown        | `/research`                                                                    | Partly   |
| Kano                        | None                                                                           | None     |
| Delight and first-use ideas | `/impeccable delight`, `/impeccable onboard`, `find-animation-opportunities`   | Fully    |

## Recommendation

**Add one project skill, `friction-review`, that turns a week of the owner's own data into a few issues.** It asks the owner nothing.

1. **Read**: a week of D1 rows through the `journal` skill, plus Sentry breadcrumbs, replays and user feedback through `sentry-cli`.
2. **Log**: write a friction log in the owner's voice, each entry tied to a timestamp. Report experience, not fixes (Hammerly, Stripe).
3. **Frame**: group entries into at most three clusters. Write one job story and two HMW questions for each.
4. **File**: open one `needs-triage` issue per cluster, with the log excerpt, job story and HMW questions. Skip a cluster an open issue already covers.

- **Why this one**: it fills the three "None" rows that matter (friction log, job stories, HMW) and reuses `journal`, `sentry-cli` and `/triage`.
- **Zero routine input**: it reads data the app already keeps. The owner only triages the issues, which they already do.
- **Run it** on request or from a weekly Orca automation, like `compare-rex-mobile`. Skip a week with no new data.
- **Not now**: an OST skill, a Kano skill or a switch-interview skill. Use `/wayfinder` and `/interview-me` if one is ever needed.
