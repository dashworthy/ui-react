import type {
    RunAnswer,
    RunHandoff,
    RunLane,
    RunLanesProps,
    RunMoment,
    RunPart,
    RunStatus,
} from './lanes';

// tsc (npm run typecheck) fails here if the lanes entry stops exporting a type the view takes.
export type RunLanesPublicTypes = [RunAnswer, RunHandoff, RunLane, RunLanesProps, RunMoment, RunPart, RunStatus];
