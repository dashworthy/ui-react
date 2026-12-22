import type {
    HandoffRelayProps,
    HandoffRelaySelection,
    RunAnswer,
    RunHandoff,
    RunHandoffItem,
    RunHandoffItemKind,
    RunMoment,
    RunPart,
    RunRelay,
    RunStatus,
    RunStep,
    RunSteer,
} from './handoff';

// tsc (npm run typecheck) fails here if the handoff entry stops exporting a type the view takes.
export type HandoffPublicTypes = [
    HandoffRelayProps,
    HandoffRelaySelection,
    RunAnswer,
    RunHandoff,
    RunHandoffItem,
    RunHandoffItemKind,
    RunMoment,
    RunPart,
    RunRelay,
    RunStatus,
    RunStep,
    RunSteer,
];
