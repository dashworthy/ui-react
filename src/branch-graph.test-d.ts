import type {
    BranchGraphProps,
    RunContext,
    RunHandoff,
    RunHandoffItem,
    RunHandoffItemKind,
    RunMoment,
    RunNode,
    RunPart,
    RunStatus,
    RunStep,
} from './branch-graph';

// tsc (npm run typecheck) fails here if the branch-graph entry stops exporting a type the view takes.
export type BranchGraphPublicTypes = [
    BranchGraphProps,
    RunContext,
    RunHandoff,
    RunHandoffItem,
    RunHandoffItemKind,
    RunMoment,
    RunNode,
    RunPart,
    RunStatus,
    RunStep,
];
