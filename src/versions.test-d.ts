import type { ReasonDialogLabels, ReasonDialogProps, ReasonSend } from './index';
import type { PointerMove, VersionActionContext, VersionHistoryLabels, VersionHistoryProps, VersionItem, VersionMoment } from './versions';

// tsc (npm run typecheck) fails here if the versions entry, or the main entry for the reason dialog it opens, stops
// exporting one of its public types.
export type VersionsPublicTypes = [PointerMove, VersionActionContext, VersionHistoryLabels, VersionHistoryProps, VersionItem, VersionMoment];
export type ReasonDialogPublicTypes = [ReasonDialogLabels, ReasonDialogProps, ReasonSend];
