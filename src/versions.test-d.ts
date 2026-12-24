import type { ReactNode } from 'react';
import { describe, expectTypeOf, it } from 'vitest';

import type { ReasonDialogLabels, ReasonDialogProps, ReasonSend } from './index';
import type {
    PointerMove,
    VersionActionContext,
    VersionCompareLabels,
    VersionCompareMode,
    VersionCompareOption,
    VersionCompareProps,
    VersionHistoryLabels,
    VersionHistoryProps,
    VersionItem,
    VersionMoment,
    VersionTimelineItem,
    VersionTimelineLabels,
    VersionTimelineProps,
} from './versions';

// tsc (npm run typecheck) fails here if the versions entry, or the main entry for the reason dialog it opens, stops
// exporting one of its public types.
export type VersionsPublicTypes = [PointerMove, VersionActionContext, VersionHistoryLabels, VersionHistoryProps, VersionItem, VersionMoment];
export type TimelineAndComparePublicTypes = [
    VersionTimelineItem,
    VersionTimelineLabels,
    VersionTimelineProps,
    VersionCompareLabels,
    VersionCompareMode,
    VersionCompareOption,
    VersionCompareProps,
];
export type ReasonDialogPublicTypes = [ReasonDialogLabels, ReasonDialogProps, ReasonSend];

type Words<T> = { [K in keyof T]: T[K] extends string ? K : never }[keyof T];

// tsc fails here if a label's parameters or result change: numbers come as numbers, names as nodes to place, and a word
// that ends up in an attribute is a string.
describe('the reason dialog and version history labels, by type', () => {
    it('take numbers as numbers', () => {
        expectTypeOf<ReasonDialogLabels['counter']>().toEqualTypeOf<(length: number, maxLength: number) => string>();
        expectTypeOf<ReasonDialogLabels['tooShort']>().toEqualTypeOf<(minLength: number, invisibleNote: string | null) => string>();
        expectTypeOf<ReasonDialogLabels['tooLong']>().toEqualTypeOf<(maxLength: number) => string>();
        expectTypeOf<Words<ReasonDialogLabels>>().toEqualTypeOf<'close' | 'invisibleNote' | 'failed' | 'working' | 'sent'>();

        for (const key of [
            'version',
            'compareVersion',
            'pickedOne',
            'viewVersion',
            'publishVersion',
            'rollBackTo',
            'becomesPublished',
            'cannotPublish',
            'cannotRollBack',
            'notNewer',
            'notOlder',
            'nowPublished',
        ] as const) {
            expectTypeOf<VersionHistoryLabels[typeof key]>().toEqualTypeOf<(number: number) => string>();
        }

        expectTypeOf<VersionHistoryLabels['runs']>().toEqualTypeOf<(count: number) => string>();
        expectTypeOf<VersionHistoryLabels['pickedTwo']>().toEqualTypeOf<(older: number, newer: number) => string>();
        expectTypeOf<VersionHistoryLabels['replacesPublished']>().toEqualTypeOf<(number: number, from: number) => string>();
        expectTypeOf<VersionHistoryLabels['publishedMove']>().toEqualTypeOf<(to: number, from: number | null) => string>();
        expectTypeOf<VersionHistoryLabels['rolledBackMove']>().toEqualTypeOf<(to: number, from: number | null) => string>();
        expectTypeOf<VersionHistoryLabels['relativeTime']>().toEqualTypeOf<(thenMs: number, nowMs: number) => string>();
        expectTypeOf<VersionHistoryLabels['dateTime']>().toEqualTypeOf<(ms: number, timeZone: string) => string>();
    });

    it('take names as nodes to place', () => {
        expectTypeOf<VersionHistoryLabels['savedBy']>().toEqualTypeOf<(author: ReactNode) => ReactNode>();
        expectTypeOf<VersionHistoryLabels['movedBy']>().toEqualTypeOf<(by: ReactNode) => ReactNode>();
        expectTypeOf<VersionHistoryLabels['reasonDialog']>().toEqualTypeOf<Partial<ReasonDialogLabels>>();
        expectTypeOf<Words<VersionHistoryLabels>>().toEqualTypeOf<
            | 'noVersions'
            | 'published'
            | 'draft'
            | 'compare'
            | 'pickTwo'
            | 'view'
            | 'publish'
            | 'rollBack'
            | 'noneNowPublished'
            | 'cancel'
            | 'reason'
            | 'loadMore'
            | 'loadFailed'
            | 'publishingHistory'
            | 'nonePublished'
        >();
    });
});

// tsc fails here if the timeline's or the compare's words change: counts come as numbers, versions and codes as their
// names, and labels stay optional, each word English when left out.
describe('the version timeline and version compare labels, by type', () => {
    it('take counts as numbers and names as text', () => {
        expectTypeOf<VersionTimelineLabels['changes']>().toEqualTypeOf<(added: number, removed: number) => string>();
        expectTypeOf<Words<VersionTimelineLabels>>().toEqualTypeOf<'from' | 'to' | 'loadMore' | 'loadFailed'>();
        expectTypeOf<VersionCompareLabels['changes']>().toEqualTypeOf<(added: number, removed: number) => string>();
        expectTypeOf<VersionCompareLabels['region']>().toEqualTypeOf<(from: string, to: string) => string>();
        expectTypeOf<VersionCompareLabels['hidden']>().toEqualTypeOf<(code: string) => string>();
        expectTypeOf<VersionCompareLabels['holdsHidden']>().toEqualTypeOf<(version: string) => string>();
        expectTypeOf<Words<VersionCompareLabels>>().toEqualTypeOf<
            | 'from'
            | 'to'
            | 'layout'
            | 'unified'
            | 'split'
            | 'sameVersion'
            | 'noChanges'
            | 'oldLine'
            | 'newLine'
            | 'change'
            | 'code'
            | 'old'
            | 'new'
            | 'added'
            | 'removed'
        >();
    });

    it('leave every word optional', () => {
        expectTypeOf<VersionTimelineProps['labels']>().toEqualTypeOf<Partial<VersionTimelineLabels> | undefined>();
        expectTypeOf<VersionCompareProps['labels']>().toEqualTypeOf<Partial<VersionCompareLabels> | undefined>();
        expectTypeOf<VersionCompareMode>().toEqualTypeOf<'unified' | 'split'>();
    });
});
