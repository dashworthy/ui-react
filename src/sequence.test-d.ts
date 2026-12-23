import type {
    RunAnswer,
    RunMoment,
    RunSequence,
    RunStatus,
    RunSteer,
    SequenceDiagramProps,
    SequenceFrame,
    SequenceMessage,
    SequenceParticipant,
    SequenceParticipantKind,
} from './sequence';

// tsc (npm run typecheck) fails here if the sequence entry stops exporting a type the view takes.
export type SequencePublicTypes = [
    RunAnswer,
    RunMoment,
    RunSequence,
    RunStatus,
    RunSteer,
    SequenceDiagramProps,
    SequenceFrame,
    SequenceMessage,
    SequenceParticipant,
    SequenceParticipantKind,
];
