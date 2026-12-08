<p align="center">
  <img src=".github/readme/shiproom-banner.svg" width="100%" alt="Shiproom — Ship with Confidence">
</p>

<p align="center">
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/individual_PRs-welcome-146a56?style=flat-square" alt="Individual pull requests welcome"></a>
  <a href="packages/role-packs"><img src="https://img.shields.io/badge/role_packs-explore-634b98?style=flat-square" alt="Explore role packs"></a>
  <a href="#run-the-demo"><img src="https://img.shields.io/badge/desktop-Electron-27658a?style=flat-square" alt="Electron desktop app"></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/licence-source--available-976120?style=flat-square" alt="Source-available licence"></a>
</p>

<p align="center">
  <a href="#run-the-demo"><strong>Run the demo</strong></a> ·
  <a href="#use-your-own-provider">Connect a provider</a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="https://github.com/MicrocisCorp/shiproom-staging/issues">Report a bug</a> ·
  <a href="SECURITY.md">Security</a>
</p>

## A desktop control room for coding agents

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

## Contribute

Individual contributors can fork this repository and submit changes to the desktop app, provider adapters, documentation, tests, or role packs. To improve a reviewer, start with its rules and checklist in [packages/role-packs](packages/role-packs). Include an example of the behaviour your change improves. [Contribution guide](CONTRIBUTING.md)

The [source-available licence](LICENSE.md) grants permission for personal noncommercial study and individual contributions. Commercial or organisational use, including internal trials, and redistribution beyond the contributor grant and GitHub’s platform rights require prior explicit written permission from Microcis LLC. [Request permission](COMMERCIAL-LICENSE.md)
