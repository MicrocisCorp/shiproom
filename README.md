<p align="center">
  <img src=".github/readme/shiproom-banner.svg" width="100%" alt="Shiproom — Ship with Confidence">
</p>

<p align="center">
  <a href="https://github.com/MicrocisCorp/shiproom-staging/graphs/contributors"><img src="https://img.shields.io/badge/contributors-1-48a315?style=plastic" alt="1 contributor as of December 8, 2026"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/individual%20PRs-welcome-388e50?style=plastic" alt="Individual pull requests welcome"></a>
  <a href="#run-the-demo"><img src="https://img.shields.io/badge/demo-4%20projects-147ba0?style=plastic" alt="4 scripted demo projects"></a>
  <a href="https://github.com/MicrocisCorp/shiproom-staging/commits/main/"><img src="https://img.shields.io/badge/commit%20activity-view%20history-306eb5?style=plastic" alt="View live commit activity"></a>
  <a href="https://github.com/MicrocisCorp/shiproom-staging/issues?q=is%3Aissue%20is%3Aclosed"><img src="https://img.shields.io/badge/issues-0%20closed-aa7b12?style=plastic" alt="0 closed issues as of December 8, 2026"></a>
</p>

<p align="center">
  <a href="#run-the-demo"><strong>Docs</strong></a> ·
  <a href="CONTRIBUTING.md"><strong>Community</strong></a> ·
  <a href="#roadmap"><strong>Roadmap</strong></a> ·
  <a href="#why-shiproom"><strong>Why Shiproom?</strong></a> ·
  <a href="https://github.com/MicrocisCorp/shiproom-staging/commits/main/"><strong>Changelog</strong></a> ·
  <a href="https://github.com/MicrocisCorp/shiproom-staging/issues/new"><strong>Bug reports</strong></a>
</p>

## Why Shiproom?

Open a project, choose a provider, and tell your Project Lead what you want to build. Shiproom uses your existing provider account and brings the conversation, proposed work, and decisions into one desktop app.

[![A scripted Shiproom review showing the checks that passed and the one change still blocking a merge.](.github/readme/demo-review.png)](#run-the-demo)

## Run the demo

Use Node.js 22 or later and pnpm 11.0.8. From the repository root, run:

```sh
pnpm install --frozen-lockfile
pnpm demo
```

Choose one of the four scripted projects to explore how a team works. Open **Changes** to follow a review, **Decisions** to compare options, or **Team** to inspect a role’s checklist.

## Use your own provider

Run `pnpm real`, open a local project, and select an installed, authenticated provider to work with the live Project Lead. Microcis maintains the production team coordinator privately.

## Roadmap

The standalone Project Lead and four scripted demo projects are available in this checkout. The next milestone is the public source release, after the licence and contributor assignment review. Suggestions for the desktop app, providers, and role packs are welcome through the [contribution guide](CONTRIBUTING.md).

## Contribute

Individual contributors can fork this repository and submit changes to the desktop app, provider adapters, documentation, tests, or role packs. To improve a reviewer, start with its rules and checklist in [packages/role-packs](packages/role-packs). Include an example of the behaviour your change improves. [Contribution guide](CONTRIBUTING.md)

The [source-available licence](LICENSE.md) grants permission for personal noncommercial study and individual contributions. Commercial or organisational use, including internal trials, and redistribution beyond the contributor grant and GitHub’s platform rights require prior explicit written permission from Microcis LLC. [Request permission](COMMERCIAL-LICENSE.md)

Repository counts are a December 8, 2026 snapshot. Select a badge for the current GitHub figures.
