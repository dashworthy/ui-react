import type {
    RunActor,
    RunAnswer,
    RunGate,
    RunHandoff,
    RunMoment,
    RunNode,
    RunPart,
    RunStatus,
    RunSteer,
    RunTimelineProps,
    RunTimelineStep,
    SequenceParticipantKind,
} from './run-timeline';

// tsc (npm run typecheck) fails here if the run-timeline entry stops exporting a type the view takes.
export type RunTimelinePublicTypes = [
    RunActor,
    RunAnswer,
    RunGate,
    RunHandoff,
    RunMoment,
    RunNode,
    RunPart,
    RunStatus,
    RunSteer,
    RunTimelineProps,
    RunTimelineStep,
    SequenceParticipantKind,
];
