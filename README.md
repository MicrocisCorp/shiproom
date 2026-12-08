<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/wordmark-dark.svg">
    <img src=".github/readme/wordmark-light.svg" width="480" alt="Shiproom">
  </picture>
</p>
<p align="center"><strong>Ship with Confidence</strong></p>

<p align="center">
  <a href="https://github.com/MicrocisCorp/shiproom-staging/graphs/contributors"><img src=".github/readme/badge-contributors.svg" alt="contributors: 1"></a>
  <a href="https://github.com/MicrocisCorp/shiproom-staging/forks"><img src=".github/readme/badge-forks.svg" alt="forks: 0"></a>
  <a href="https://github.com/MicrocisCorp/shiproom-staging/stargazers"><img src=".github/readme/badge-stars.svg" alt="stars: 0"></a>
  <a href="CONTRIBUTING.md"><img src=".github/readme/badge-prs.svg" alt="PRs: welcome"></a>
  <a href="https://github.com/MicrocisCorp/shiproom-staging/commits/main/"><img src=".github/readme/badge-commits.svg" alt="commits: 4 in 30 days"></a>
  <a href="https://github.com/MicrocisCorp/shiproom-staging/issues?q=is%3Aissue%20is%3Aclosed"><img src=".github/readme/badge-issues.svg" alt="issues: 0 closed"></a>
</p>

<p align="center">
  <a href="#run-the-demo"><strong>Docs</strong></a> ·
  <a href="CONTRIBUTING.md"><strong>Community</strong></a> ·
  <a href="#roadmap"><strong>Roadmap</strong></a> ·
  <a href="#why-shiproom"><strong>Why Shiproom?</strong></a> ·
  <a href="https://github.com/MicrocisCorp/shiproom-staging/commits/main/"><strong>Changelog</strong></a> ·
  <a href="https://github.com/MicrocisCorp/shiproom-staging/issues/new"><strong>Bug reports</strong></a>
</p>

[![A scripted Shiproom review showing the checks that passed and the one change still blocking a merge.](.github/readme/demo-review.png)](#run-the-demo)

## Why Shiproom?

Open a project, choose a provider, and tell your Project Lead what you want to build. Shiproom uses your existing provider account and brings the conversation, proposed work, and decisions into one desktop app.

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
