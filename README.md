<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/wordmark-dark.svg">
    <img src=".github/readme/wordmark-light.svg" width="400" alt="Shiproom — Ship with Confidence">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/MicrocisCorp/shiproom/graphs/contributors"><img src=".github/readme/badge-contributors.svg" alt="contributors: 1"></a>
  <a href="https://github.com/MicrocisCorp/shiproom/forks"><img src=".github/readme/badge-forks.svg" alt="forks: 0"></a>
  <a href="https://github.com/MicrocisCorp/shiproom/stargazers"><img src=".github/readme/badge-stars.svg" alt="stars: 0"></a>
  <a href="CONTRIBUTING.md"><img src=".github/readme/badge-prs.svg" alt="PRs: welcome"></a>
  <a href="https://github.com/MicrocisCorp/shiproom/commits/main/"><img src=".github/readme/badge-commits.svg" alt="commits: 4 in 30 days"></a>
  <a href="https://github.com/MicrocisCorp/shiproom/issues?q=is%3Aissue%20is%3Aclosed"><img src=".github/readme/badge-issues.svg" alt="issues: 0 closed"></a>
</p>

<p align="center">
  <a href="#build-and-test-from-a-fresh-clone"><strong>Docs</strong></a> ·
  <a href="CONTRIBUTING.md"><strong>Community</strong></a> ·
  <a href="#roadmap"><strong>Roadmap</strong></a> ·
  <a href="#why-shiproom"><strong>Why Shiproom?</strong></a> ·
  <a href="https://github.com/MicrocisCorp/shiproom/commits/main/"><strong>Changelog</strong></a> ·
  <a href="https://github.com/MicrocisCorp/shiproom/issues/new"><strong>Bug reports</strong></a>
</p>

### Watch a decision from proposal to approval

In this 18-second scripted walkthrough, a reading app needs to work on a plane. Compare local storage options, see what offline playback costs in engineering time, and follow the approved choice into the project history.

[![Shiproom walkthrough comparing offline lesson storage, approving SQLite, and recording the decision](.github/readme/offline-lessons.gif)](https://raw.githubusercontent.com/MicrocisCorp/shiproom/main/.github/readme/offline-lessons.mp4)

[Watch the full-resolution video](https://raw.githubusercontent.com/MicrocisCorp/shiproom/main/.github/readme/offline-lessons.mp4)

## Why Shiproom?

Open a project, choose a provider, and tell your Project Lead what you want to build. Shiproom uses your existing provider account and brings the conversation, proposed work, and decisions into one desktop app.

## Build and test from a fresh clone

The public checkout builds a working Electron desktop app. You can exercise the screens with repeatable project data, test the desktop host against a local Git checkout, and run the standalone Project Lead with your own provider account.

Use Git and Node.js 22.22 or later in the 22.x line. Run these commands from a terminal. To submit a PR, clone your fork instead, as described in the [contributor setup guide](CONTRIBUTING.md#set-up-and-run-shiproom-end-to-end).

```sh
git clone https://github.com/MicrocisCorp/shiproom.git
cd shiproom
npm install --global pnpm@11.0.8
pnpm install --frozen-lockfile
pnpm check
pnpm test:e2e
```

`pnpm check` checks package boundaries and types, runs the unit tests, and builds the renderer and desktop host. `pnpm test:e2e` launches the built Electron app with a temporary profile. It opens all four scripted projects, makes a deadline decision and checks its history entry, then approves a milestone. Look for **Passed all four desktop demo projects.** Both commands work without provider credentials or private source. On headless Linux, run the Electron test with `xvfb-run -a pnpm test:e2e`.

### Run the demo

| What you changed | How to exercise it from the public checkout |
| --- | --- |
| A screen or decision flow | Run `pnpm demo`. Open **Atlas API migration → Decisions**, choose a deadline option, and check **History**. The app renders your local changes and the scripted project resets on restart. |
| Desktop sessions or folder handling | After `pnpm check` and `pnpm test:e2e`, run `pnpm --filter @shiproom/desktop exec electron scripts/check-session-host.cjs`. It creates a temporary Git repository and verifies session creation, an isolated checkout, and restart. For **File → Open Folder**, run the same command with `scripts/check-open-folder.cjs`. |
| A provider adapter or role pack | Run `pnpm test:providers` to exercise the adapters against simulated provider processes. Run `pnpm preview:role ux "Review keyboard navigation"` to inspect the instructions a role receives. |

### Use your own provider

Run `pnpm real`, choose **File → Open Folder…**, and select an installed, authenticated provider. Send the standalone Project Lead a task in a disposable project to exercise the live provider path. This is an optional manual check that uses your provider account.

### What needs the private engine?

Production multi-agent coordination, including assigning work across roles and running team reviews, requires the private `shiproom-engine` repository. Commercial billing, subscriptions, updates, and signed release packaging also require private components. The public demo lets you test how the desktop displays a team review using scripted events. A live review by multiple agents is a separate integration test.

If your change affects both editions, include the public test command and result in your PR. Describe the team workflow and expected outcome so a Microcis maintainer can verify it with the private engine.

## What can I contribute to?

```mermaid
flowchart TB
    subgraph publicRepo["Public · source-available under the Shiproom licence"]
        Desktop["Desktop app and screens"]
        Lead["Live Project Lead"]
        Demo["Scripted demo and sample projects"]
        Roles["Role packs and reviewer checklists"]
        Adapters["Provider adapters and host interfaces"]
        Desktop --> Lead
        Desktop --> Demo
        Roles --> Lead
        Lead --> Adapters
    end
    Adapters --> Providers["External provider CLIs · each vendor’s own terms"]
    subgraph privateRepo["Private · Microcis"]
        Coordinator["Production team coordinator"]
    end
    Product["Microcis commercial desktop build"] --> Coordinator
    Product --> Desktop
```

You can build and test the desktop app, Project Lead, and demo from this repository. The [source licence](LICENSE.md) permits individual contributions. Commercial use and redistribution beyond the contributor and GitHub platform grants require prior written permission. The production coordinator is maintained separately.

### Find your way around

| If you want to change… | Start here |
| --- | --- |
| Desktop startup, device integration, or windows | [Desktop app](apps/desktop) |
| What users see and do | [Screens](packages/screens/src) · [Shared design components](packages/design/src) |
| How a decision is represented or compared | [Protocol](packages/protocol/src) · [Trade-off models](packages/tradeoff/src) |
| How the Project Lead or offline demo behaves | [Standalone lead](packages/engine-solo/src) · [Scripted projects](packages/engine-scripted/src/demo) |
| How a provider or reviewer works | [Provider adapters](packages/providers/src) · [Role packs](packages/role-packs/src) |
| Package boundaries and dependency rules | [Architecture checks](tools/guard/rules.mjs) |

## Roadmap

The standalone Project Lead and four scripted demo projects are available in this checkout. Two community challenges explore how owners can answer decisions away from the keyboard: [phone-sized decision review](https://github.com/MicrocisCorp/shiproom/issues/8) and [a voice meeting with the Project Lead](https://github.com/MicrocisCorp/shiproom/issues/9).

## Contribute

**Let’s ship the future of software together.**

[Set up Shiproom and run your first end-to-end check](CONTRIBUTING.md#set-up-and-run-shiproom-end-to-end). Then try the [provider compatibility suite](CONTRIBUTING.md#provider-compatibility), [role-pack preview](CONTRIBUTING.md#role-packs), or [playable demo scenarios](CONTRIBUTING.md#demo-decisions).

[Pick a good first issue](https://github.com/MicrocisCorp/shiproom/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22). Each includes acceptance criteria and a way to test your change.

Individual contributors can [fork Shiproom](https://github.com/MicrocisCorp/shiproom/fork) and [open a pull request](https://github.com/MicrocisCorp/shiproom/compare) to submit changes to the desktop app, provider adapters, documentation, tests, or role packs. To improve a reviewer, start with its rules and checklist in [packages/role-packs](packages/role-packs). Include an example of the behaviour your change improves. Community contributions are voluntary and unpaid, including when Microcis ships the work commercially. [Where to start](CONTRIBUTING.md#choose-a-first-contribution) · [Compensation and ownership](CONTRIBUTING.md#compensation-and-ownership)

The [source-available licence](LICENSE.md) grants permission for personal noncommercial study and individual contributions. Commercial or organisational use of repository materials, including internal trials, and redistribution beyond the contributor grant and GitHub’s platform rights require prior explicit written permission from Microcis LLC. [Request permission](COMMERCIAL-LICENSE.md)

You can use the official app at work during a covered trial or subscription. Reusing Shiproom source in another project or redistributing Shiproom, even for free, requires separate written permission from Microcis, subject to the source licence’s existing grants. See the [trial and subscription terms](https://www.shiproom.si/getting-started.html#workplace-use).

Repository counts are a December 8, 2026 snapshot. Select a badge for the current GitHub figures.
