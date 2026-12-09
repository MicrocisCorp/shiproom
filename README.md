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
  <a href="#run-the-demo"><strong>Docs</strong></a> ·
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

## Run the demo

Get the [source ZIP](https://github.com/MicrocisCorp/shiproom/archive/refs/heads/main.zip) and extract it, or clone the repository with Git. Open a terminal inside the folder containing `pnpm-workspace.yaml`. For development, follow the [fork and setup guide](CONTRIBUTING.md#set-up-and-run-shiproom-end-to-end).

Use Node.js 22.22 or newer in the 22.x line and pnpm 11.0.8. From the repository root, run:

```sh
pnpm install --frozen-lockfile
pnpm demo
```

Choose one of the four scripted projects to explore how a team works. Open **Changes** to follow a review, **Decisions** to compare options, or **Team** to inspect a role’s checklist.

## Use your own provider

Run `pnpm real`, choose **File → Open Folder…** (⌘O on macOS or Ctrl+O on Windows and Linux), and select an installed, authenticated provider to work with the live Project Lead. Microcis maintains the production team coordinator privately.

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
