# Contributing to Shiproom

Individuals contributing on their own time and for their own noncommercial purposes may submit code, documentation, tests, and role-pack pull requests. The [licence](LICENSE.md) grants written permission to make a GitHub fork, develop and test a change locally, and send it back to the official Microcis repository. There is no application or advance approval for this workflow.

## Set up and run Shiproom end to end

1. Install Git and Node.js 22.22 or newer in the 22.x line (the version used by CI). Install the pinned package manager with `npm install --global pnpm@11.0.8`. Check `node --version` and `pnpm --version`. On macOS, install the Xcode Command Line Tools with `xcode-select --install` if needed for the desktop development launcher. On Linux, run the desktop commands in a graphical session with Electron’s system libraries installed.
2. [Fork Shiproom](https://github.com/MicrocisCorp/shiproom/fork). Copy the HTTPS clone URL from **Code** on your fork. Replace YOUR-USERNAME below with your GitHub login.

   ```sh
   git clone https://github.com/YOUR-USERNAME/shiproom.git
   cd shiproom
   git remote add upstream https://github.com/MicrocisCorp/shiproom.git
   git switch -c my-first-change
   ```

3. From the repository root, install the locked dependencies and launch the desktop demo. Allow network access for the initial downloads, including Electron on first launch. The demo runs with scripted data and requires no provider account, API key, environment file, or private repository.

   ```sh
   pnpm install --frozen-lockfile
   pnpm demo
   ```

4. In the project sidebar, select **Atlas API migration**, then **Decisions**. Select **Move the deadline to Dec 6** and click **Go with “Move the deadline to Dec 6”**. Under **History**, find **Deadline for the v2 migration: Move the deadline to Dec 6**. Restarting the demo restores its sample data. Quit the app and press Ctrl+C in the terminal to stop its development server. If port 5317 is busy, stop the other Shiproom development server before relaunching.
5. Make your change and run the checks below. The first command checks package boundaries and types, runs the test suite, and builds Shiproom. The second builds and launches Electron with a temporary profile, exercises all four demo projects, verifies decision history and milestone approval, and closes the app. A passing run prints **Passed all four desktop demo projects.** On headless Linux with Xvfb installed, use `xvfb-run -a pnpm test:e2e`.

   ```sh
   pnpm check
   pnpm test:e2e
   ```

6. Review your changes with `git diff`. Stage the intended files, commit them, and run `git push -u origin my-first-change`. Open a PR from your branch to **MicrocisCorp/shiproom → main**. Include what changed, the commands you ran, and what you observed. [PR acknowledgments and review](#maintainer-review)

## Choose a first contribution

### Provider compatibility

Run `pnpm test:providers`. The two adapters run the same six checks in total against simulated CLIs. To support another adapter, register a driver with the [shared test suite](packages/providers/src/compatibility.ts) in that adapter's test file. Start an actual adapter session with a fake process host, supply a partial response, implement cancellation and a dropped connection, and simulate an account refresh after sign-out. Follow the [Codex driver](packages/providers/src/codex/codex.test.ts) or [Claude driver](packages/providers/src/claude/claude.test.ts). Use invented event payloads. Run the focused command again and check that your new adapter increases the passing count by three.

### Role packs

Run `pnpm preview:role ux "Review keyboard navigation in the decision picker"`. It validates the registered packs and prints the selected role’s instructions and checklist beside your sample task. Edit the [reference reviewer](packages/role-packs/src/ui-reviewer.ts), or copy it, give the new pack a unique ID, and add it to the [role library](packages/role-packs/src/library.ts). Keep each check observable. For example, show how a reviewer would tell whether focus returns to the trigger after a dialog closes. Preview your pack by ID, then run `pnpm exec vitest run packages/role-packs`. In your PR, include one example that satisfies the check and one that should prompt a finding.

### Demo decisions

Run `pnpm preview:scenario atlas a1` to see the existing migration scenario. Run `pnpm preview:scenario atlas a1 move` to play that choice and print the history entry. Each run starts fresh.

To contribute another Atlas decision, append an entry to the [scenario file](packages/engine-scripted/src/demo/scenarios/atlas.ts). Give it a unique ID, a kind, title, question, context, and at least two options. Each option needs an ID, label, detail, and trade-off. Set `recommended` to an option ID and state who raised the question, what it blocks, and how long it has been waiting. The numerical model is optional. Use fictional project data. The [public decision type](packages/protocol/src/project.ts) defines the fields.

Preview your decision with its new ID and each option ID. Run `pnpm exec vitest run packages/engine-scripted/src/demo/scenarios`. The tests exercise each choice and check its recorded consequence. Open **Atlas API migration → Decisions** in `pnpm demo` to see your work in the app.

### Desktop screens

Reproduce a keyboard, focus, layout, or accessibility issue in the demo. Make the change in [the screens package](packages/screens/src), repeat the same steps, and include the before and after behaviour in your PR.

All four areas work in the standalone checkout. The production coordinator is private. For substantial work, an issue describing the user problem and a proposed acceptance test gives maintainers a chance to confirm scope before you invest time.

## Compensation and ownership

Community contributions are voluntary and unpaid. Submitting a contribution, or having it reviewed, merged, shipped, or used commercially, does not entitle you to fees, royalties, expense reimbursement, equity, stock options, a share of revenue or profits, or any other compensation from Microcis LLC. A contribution does not give you any ownership interest in Microcis LLC.

Any paid engagement, bounty, or equity arrangement must be expressly agreed in a separate written agreement with an authorised representative of Microcis LLC before the work begins. These terms apply to voluntary community submissions and are subject to rights that cannot be waived under applicable law.

Read these terms and acknowledge them in the description of each PR you open. By checking the contributor boxes and submitting the PR from your GitHub account, you agree to these terms for your original contribution and revisions to that PR. This completes the contributor paperwork.

You assign to Microcis LLC the copyright you own in your original contribution. Where that assignment is ineffective, you grant Microcis a perpetual, worldwide, irrevocable, royalty-free, nonexclusive licence to use, reproduce, modify, distribute, sublicense and sell the contribution, including in proprietary products. These terms cover only the material you contribute to this PR. Identify third-party material and its licence, and submit only what you have authority to contribute.

## Maintainer review

The PR description must explain the change, record how it was verified, and acknowledge the contributor terms. Automated checks verify the form and run the build and tests. The contributor checks the boxes from their own account. Maintainers verify the acknowledgments before merging. If an open PR uses an older template, ask the author to read and acknowledge the current terms.

## Submit a pull request

1. Fork the repository and create a branch for one change. For a large change, an issue can help agree on the design first.
2. Make the change and run `pnpm check`. Include a regression test for a bug where practical.
3. Open a pull request against `main`. Describe the problem, your change, and how you tested it. For role packs, show a task or review decision your change improves. Keep secrets and private project data out of submissions.
4. Respond to review on the same branch. Keep the acknowledgments in your PR description when you revise it.

Submit only material you own or are authorised to contribute. If you are working for an employer or client, or contributing for a commercial or organisational purpose, obtain written permission from Microcis first and obtain any necessary rights-holder approval. Independent personal contribution does not grant permission to publish a package, distribute builds, or use the code in another product. [Request permission](COMMERCIAL-LICENSE.md)

Report security issues privately through the [security reporting instructions](SECURITY.md).
