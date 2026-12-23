import type {
    RunAnswer,
    RunContext,
    RunHandoff,
    RunHandoffItem,
    RunHandoffItemKind,
    RunInboxLayout,
    RunInboxProps,
    RunMoment,
    RunNode,
    RunPart,
    RunStatus,
    RunStep,
    RunSteer,
} from './inbox';

// tsc (npm run typecheck) fails here if the inbox entry stops exporting a type the view takes.
export type RunInboxPublicTypes = [
    RunAnswer,
    RunContext,
    RunHandoff,
    RunHandoffItem,
    RunHandoffItemKind,
    RunInboxLayout,
    RunInboxProps,
    RunMoment,
    RunNode,
    RunPart,
    RunStatus,
    RunStep,
    RunSteer,
];
