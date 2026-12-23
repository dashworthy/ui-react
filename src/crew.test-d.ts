import type {
    RunAnswer,
    RunContext,
    RunCrewProps,
    RunHandoff,
    RunHandoffItem,
    RunHandoffItemKind,
    RunMoment,
    RunNode,
    RunPart,
    RunStatus,
    RunStep,
    RunSteer,
} from './crew';

// tsc (npm run typecheck) fails here if the crew entry stops exporting a type the view takes.
export type RunCrewPublicTypes = [
    RunAnswer,
    RunContext,
    RunCrewProps,
    RunHandoff,
    RunHandoffItem,
    RunHandoffItemKind,
    RunMoment,
    RunNode,
    RunPart,
    RunStatus,
    RunStep,
    RunSteer,
];
