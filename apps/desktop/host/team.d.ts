// The team engine, when this checkout has it (closed/team, record 0002). vite.host.config.ts bundles it in
// when it is there and a stand-in that is null when it is not: a public checkout builds and runs the Project
// Lead alone.
declare module "virtual:shiproom-team" {
  import type { Git } from "@shiproom/host-port";
  import type { Conductor } from "@shiproom/team-port";
  export const createTeam: ((options: { readSpecification?: (folder: string, path: string) => Promise<import("@shiproom/protocol").SpecificationFile[]>; git: Git; worktrees: string; chooseRepository?(folder: string): Promise<string | null> }) => Conductor) | null;
}
