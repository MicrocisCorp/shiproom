<img src="apps/desktop/public/shiproom.png" alt="Shiproom logo" width="88">

# Shiproom

**Ship with Confidence**

Shiproom is a desktop control room for coding agents. Open a project on your computer, choose a provider, and work with the Project Lead using your existing provider account. A scripted demo lets you explore review rounds, decisions, and role packs. Microcis maintains the production team coordinator privately.

**Desktop app** · **Coding agents** · **Agent Client Protocol** · **Source-available**

## Run locally

Install Node.js 22 or later and pnpm 11.0.8. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm demo
```

Run `pnpm real` to use an installed and authenticated provider, or `pnpm check` to run the architecture checks, type checks, tests, and build.

## Contribute

Individual contributors can fork this repository and submit changes to the desktop app, provider adapters, documentation, tests, or role packs. To improve a reviewer, start with its rules and checklist in [packages/role-packs](packages/role-packs). Include an example of the behaviour your change improves. [Contribution guide](CONTRIBUTING.md)

The [source-available licence](LICENSE.md) grants permission for personal noncommercial study and individual contributions. Commercial or organisational use, including internal trials, and redistribution beyond the contributor grant and GitHub’s platform rights require prior explicit written permission from Microcis LLC. [Request permission](COMMERCIAL-LICENSE.md)
