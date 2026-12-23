import type {
    RunAnswer,
    RunContext,
    RunFleetProps,
    RunHandoff,
    RunMoment,
    RunNode,
    RunPart,
    RunStatus,
    RunStep,
    RunSteer,
} from './fleet';

// tsc (npm run typecheck) fails here if the fleet entry stops exporting a type the view takes.
export type RunFleetPublicTypes = [RunAnswer, RunContext, RunFleetProps, RunHandoff, RunMoment, RunNode, RunPart, RunStatus, RunStep, RunSteer];
