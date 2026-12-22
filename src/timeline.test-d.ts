import type { RunMoment, RunPart, RunStatus, TimelineProps, TimelineRow } from './timeline';

// tsc (npm run typecheck) fails here if the timeline entry stops exporting a type the view takes.
export type TimelinePublicTypes = [RunMoment, RunPart, RunStatus, TimelineProps, TimelineRow];
