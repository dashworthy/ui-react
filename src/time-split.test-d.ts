import type { RunMoment, TimeSlice, TimeSliceKind, TimeSplitProps } from './time-split';

// tsc (npm run typecheck) fails here if the time-split entry stops exporting a type the view takes.
export type TimeSplitPublicTypes = [RunMoment, TimeSlice, TimeSliceKind, TimeSplitProps];
