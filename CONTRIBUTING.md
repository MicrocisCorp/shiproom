# Contributing to Shiproom

Individuals contributing on their own time and for their own noncommercial purposes may submit code, documentation, tests, and role-pack pull requests. The [licence](LICENSE.md) grants written permission to make a GitHub fork, develop and test a change locally, and send it back to the official Microcis repository. There is no application or advance approval for this workflow.

## Choose a first contribution

| Area | A useful first change | How to show it works |
| --- | --- | --- |
| [Role packs](packages/role-packs/src) | Improve one reviewer checklist item using a failure you have seen in practice. | Give an example that should pass and one that should trigger a review comment. |
| [Provider adapters](packages/providers/src) | Handle a provider event or account state that Shiproom currently displays incorrectly. | Add a sanitised fixture or regression test beside the adapter. |
| [Desktop screens](packages/screens/src) | Fix a keyboard, focus, resizing, or accessibility issue you can reproduce in the demo. | Give the steps in `pnpm demo` and show the before and after behaviour. |
| [Scripted projects](packages/engine-scripted/src) | Create a sample decision that makes a real engineering trade-off easier to understand. | Explain how to find it in the demo and what the user can decide. |

All four areas work in the standalone checkout. The production coordinator is private. For substantial work, an issue describing the user problem and a proposed acceptance test gives maintainers a chance to confirm scope before you invest time.

## Compensation and ownership

Community contributions are voluntary and unpaid. Submitting a contribution, or having it reviewed, merged, shipped, or used commercially, does not entitle you to fees, royalties, expense reimbursement, equity, stock options, a share of revenue or profits, or any other compensation from Microcis LLC. A contribution does not give you any ownership interest in Microcis LLC.

Any paid engagement, bounty, or equity arrangement must be expressly agreed in a separate written agreement with an authorised representative of Microcis LLC before the work begins. These terms apply to voluntary community submissions and are subject to rights that cannot be waived under applicable law.

You retain any copyright you own in your submission until you sign a separate assignment. Microcis requires that assignment before merging an outside contribution and may include assigned work in commercial releases. You may request the proposed agreement before starting work.

## Maintainer review

The PR description must explain the change, record how it was verified, and acknowledge the contributor terms. Automated checks verify the form and run the build and tests. For every outside contribution, the maintainer must confirm privately that the signed assignment covers the contributor and submission before approving or merging. A checked box does not transfer copyright. Do not attach contracts, signatures, or personal contact details to an issue or PR.

## Submit a pull request

1. Fork the repository and create a branch for one change. For a large change, an issue can help agree on the design first.
2. Make the change and run `pnpm check`. Include a regression test for a bug where practical.
3. Open a pull request against `main`. Describe the problem, your change, and how you tested it. For role packs, show a task or review decision your change improves. Keep secrets and private project data out of submissions.
4. Respond to review on the same branch. Microcis will provide the contributor assignment separately before acceptance. Keep signatures and personal contact details out of the public PR.

Submit only material you own or are authorised to contribute. If you are working for an employer or client, or contributing for a commercial or organisational purpose, obtain written permission from Microcis first and obtain any necessary rights-holder approval. Independent personal contribution does not grant permission to publish a package, distribute builds, or use the code in another product. [Request permission](COMMERCIAL-LICENSE.md)

Report security issues privately through the [security reporting instructions](SECURITY.md).
