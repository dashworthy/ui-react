import { afterEach, describe, expect, it } from 'vitest';
import {
    FilterOperator,
    FilterSetOperator,
} from '@dashworthy/visualizations-react';
import type { FilterSetPayload } from '@dashworthy/visualizations-react';
import { dayRangeFromFilterSets, fillMissingDays, todayIn } from './chart-days';

const LABEL = 'label_Date';
const DATASETS = ['dataset_Invitations'];

function row(day: string, count: number): Record<string, unknown> {
    return { [LABEL]: day, dataset_Invitations: count };
}

function labelsOf(rows: Record<string, unknown>[]): unknown[] {
    return rows.map((entry) => entry[LABEL]);
}

function floatingSets(
    filters: { value: string; filter_operator: FilterOperator }[],
    field: string = 'floating_filter_Created At',
): FilterSetPayload[] {
    return [
        {
            filters: filters.map((filter) => ({ field, ...filter })),
            filter_set_operator: FilterSetOperator.And,
        },
    ];
}

/** A range of the floating date filter named `name`, from `from` to `to`. */
function namedRange(
    name: string,
    from: string,
    to: string,
): FilterSetPayload[] {
    return floatingSets(
        [
            {
                value: from,
                filter_operator: FilterOperator.GreaterThanOrEqualTo,
            },
            { value: to, filter_operator: FilterOperator.LessThanOrEqualTo },
        ],
        `floating_filter_${name}`,
    );
}

const machineTimeZone = process.env.TZ;

/*
 | Node reads process.env.TZ afresh whenever it is set, so a test can put the
 | machine in a zone of its own choosing rather than whatever the runner has.
 */
function setMachineTimeZone(zone: string | undefined): void {
    if (zone === undefined) {
        delete process.env.TZ;
    } else {
        process.env.TZ = zone;
    }
}

afterEach(() => setMachineTimeZone(machineTimeZone));

describe('fillMissingDays', () => {
    /*
     | A chart only gets the days that have rows, and its x axis is a
     | category axis: a skipped day vanished from the axis, so the spacing
     | between labels was uneven. Every missing day is filled with a 0.
     */
    it('fills every missing day between the first and last with 0', () => {
        const filled = fillMissingDays(
            [row('2026-10-01', 2), row('2026-10-04', 5)],
            LABEL,
            DATASETS,
            null,
        );

        expect(filled).toEqual([
            row('2026-10-01', 2),
            row('2026-10-02', 0),
            row('2026-10-03', 0),
            row('2026-10-04', 5),
        ]);
    });

    it('fills a 0 for every dataset of a missing day', () => {
        const filled = fillMissingDays(
            [
                { [LABEL]: '2026-10-01', a: 1, b: 2 },
                { [LABEL]: '2026-10-03', a: 3, b: 4 },
            ],
            LABEL,
            ['a', 'b'],
            null,
        );

        expect(filled[1]).toEqual({ [LABEL]: '2026-10-02', a: 0, b: 0 });
    });

    it('steps across month and year boundaries', () => {
        expect(
            labelsOf(
                fillMissingDays(
                    [row('2026-12-30', 1), row('2027-01-02', 1)],
                    LABEL,
                    DATASETS,
                    null,
                ),
            ),
        ).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);

        expect(
            labelsOf(
                fillMissingDays(
                    [row('2028-02-27', 1), row('2028-03-01', 1)],
                    LABEL,
                    DATASETS,
                    null,
                ),
            ),
        ).toEqual(['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01']);
    });

    /*
     | Local midnight plus 24 hours lands on 11 PM of the same day when the
     | clocks go back, and skips a day when they go forward. Stepping by
     | calendar day must neither repeat nor skip a day across either change.
     | The machine is put in a zone that has both changes on these dates, so
     | a regression shows on a runner in UTC too.
     */
    it('neither repeats nor skips a day across daylight saving changes', () => {
        setMachineTimeZone('America/New_York');

        const spring = labelsOf(
            fillMissingDays(
                [row('2026-03-07', 1), row('2026-03-10', 1)],
                LABEL,
                DATASETS,
                null,
            ),
        );
        const autumn = labelsOf(
            fillMissingDays(
                [row('2026-10-31', 1), row('2026-11-03', 1)],
                LABEL,
                DATASETS,
                null,
            ),
        );

        expect(spring).toEqual([
            '2026-03-07',
            '2026-03-08',
            '2026-03-09',
            '2026-03-10',
        ]);
        expect(autumn).toEqual([
            '2026-10-31',
            '2026-11-01',
            '2026-11-02',
            '2026-11-03',
        ]);
    });

    it.each([
        ['words', ['Free', 'Pro']],
        ['datetimes', ['2026-10-01 10:00:00', '2026-10-03 10:00:00']],
        ['ISO datetimes', ['2026-10-01T00:00:00Z', '2026-10-03T00:00:00Z']],
        ['a mix of dates and words', ['2026-10-01', 'Pro']],
        ['impossible dates', ['2026-02-27', '2026-02-30']],
        ['numbers', [1, 3]],
    ])('leaves %s alone', (_, labels) => {
        const rows = labels.map((label) => ({
            [LABEL]: label,
            dataset_Invitations: 1,
        }));

        expect(
            fillMissingDays(rows, LABEL, DATASETS, {
                from: '2026-09-01',
                to: '2026-10-31',
            }),
        ).toBe(rows);
    });

    it('leaves no rows as no rows', () => {
        expect(
            fillMissingDays([], LABEL, DATASETS, {
                from: '2026-10-01',
                to: '2026-10-03',
            }),
        ).toEqual([]);
    });

    /*
     | A widget filtered to a range shows the whole range, not just the span
     | between its first and last rows.
     */
    it('fills across the whole range it is given', () => {
        const filled = fillMissingDays(
            [row('2026-10-03', 4)],
            LABEL,
            DATASETS,
            { from: '2026-10-01', to: '2026-10-05' },
        );

        expect(filled).toEqual([
            row('2026-10-01', 0),
            row('2026-10-02', 0),
            row('2026-10-03', 4),
            row('2026-10-04', 0),
            row('2026-10-05', 0),
        ]);
    });

    it('fills from the first row to the end when the range has only an end', () => {
        expect(
            labelsOf(
                fillMissingDays([row('2026-10-02', 1)], LABEL, DATASETS, {
                    from: null,
                    to: '2026-10-04',
                }),
            ),
        ).toEqual(['2026-10-02', '2026-10-03', '2026-10-04']);
    });

    /*
     | A row can still fall just outside the range (rows fetched before
     | midnight, drawn after). It is kept as it is, in date order, and the
     | fill does not reach out to it.
     */
    it('keeps rows outside the range as they are, without filling out to them', () => {
        const filled = fillMissingDays(
            [row('2026-09-20', 6), row('2026-10-02', 1), row('2026-10-09', 3)],
            LABEL,
            DATASETS,
            { from: '2026-10-01', to: '2026-10-03' },
        );

        expect(filled).toEqual([
            row('2026-09-20', 6),
            row('2026-10-01', 0),
            row('2026-10-02', 1),
            row('2026-10-03', 0),
            row('2026-10-09', 3),
        ]);
    });

    it('does not mutate the rows it is given', () => {
        const rows = [row('2026-10-01', 1), row('2026-10-03', 1)];

        fillMissingDays(rows, LABEL, DATASETS, null);

        expect(rows).toHaveLength(2);
    });
});

describe('dayRangeFromFilterSets', () => {
    const today = '2026-10-07';

    it('reads a fixed range as written', () => {
        expect(
            dayRangeFromFilterSets(
                floatingSets([
                    {
                        value: '2026-09-01',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                    {
                        value: '2026-09-30',
                        filter_operator: FilterOperator.LessThanOrEqualTo,
                    },
                ]),
                today,
                LABEL,
            ),
        ).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    });

    it('runs a range with only a start to today', () => {
        expect(
            dayRangeFromFilterSets(
                floatingSets([
                    {
                        value: '2026-09-01',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                ]),
                today,
                LABEL,
            ),
        ).toEqual({ from: '2026-09-01', to: today });
    });

    /*
     | The server resolves "-7 days" counting today as day 1, so the range
     | starts six days before today and ends today.
     */
    it('resolves a rolling range counting today as day 1', () => {
        expect(
            dayRangeFromFilterSets(
                floatingSets([
                    {
                        value: '-7 days',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                ]),
                today,
                LABEL,
            ),
        ).toEqual({ from: '2026-10-01', to: today });

        expect(
            dayRangeFromFilterSets(
                floatingSets([
                    {
                        value: '-30 days',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                ]),
                '2026-03-10',
                LABEL,
            ),
        ).toEqual({ from: '2026-02-09', to: '2026-03-10' });

        expect(
            dayRangeFromFilterSets(
                floatingSets([
                    {
                        value: '-1 day',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                ]),
                today,
                LABEL,
            ),
        ).toEqual({ from: today, to: today });
    });

    it('keeps the end of a range with only an end', () => {
        expect(
            dayRangeFromFilterSets(
                floatingSets([
                    {
                        value: '2026-09-30',
                        filter_operator: FilterOperator.LessThanOrEqualTo,
                    },
                ]),
                today,
                LABEL,
            ),
        ).toEqual({ from: null, to: '2026-09-30' });
    });

    it('has no range without a floating filter', () => {
        expect(dayRangeFromFilterSets([], today, LABEL)).toBeNull();
        expect(dayRangeFromFilterSets(null, today, LABEL)).toBeNull();
        expect(
            dayRangeFromFilterSets(
                [
                    {
                        filters: [
                            {
                                field: 'plan',
                                value: 'pro',
                                filter_operator: FilterOperator.Equals,
                            },
                        ],
                        filter_set_operator: FilterSetOperator.And,
                    },
                ],
                today,
                LABEL,
            ),
        ).toBeNull();
    });

    it('ignores a bound that is not a date', () => {
        expect(
            dayRangeFromFilterSets(
                floatingSets([
                    {
                        value: 'yesterday',
                        filter_operator: FilterOperator.GreaterThanOrEqualTo,
                    },
                ]),
                today,
                LABEL,
            ),
        ).toBeNull();
    });

    /*
     | A chart's days run along its own label field, so with several date
     | filters the one named like the label sets the span, whichever comes
     | first in the saved sets.
     */
    it('takes the span from the date filter named like the label', () => {
        expect(
            dayRangeFromFilterSets(
                [
                    ...namedRange('Created At', '2026-01-01', '2026-01-31'),
                    ...namedRange('Date', '2026-09-01', '2026-09-30'),
                ],
                today,
                LABEL,
            ),
        ).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    });

    /*
     | The schema names a filter, not the column it reads, so a filter named
     | unlike the label cannot be matched to it. One such filter is taken as
     | the label's, as every date chart today has one; with several, none is
     | guessed at and the days run from the first row to the last.
     */
    it('takes a lone date filter, but guesses at none of several named unlike the label', () => {
        expect(
            dayRangeFromFilterSets(
                namedRange('Created At', '2026-09-01', '2026-09-30'),
                today,
                LABEL,
            ),
        ).toEqual({ from: '2026-09-01', to: '2026-09-30' });

        expect(
            dayRangeFromFilterSets(
                [
                    ...namedRange('Created At', '2026-01-01', '2026-01-31'),
                    ...namedRange('Accepted At', '2026-09-01', '2026-09-30'),
                ],
                today,
                LABEL,
            ),
        ).toBeNull();
    });
});

describe('todayIn', () => {
    /*
     | 01:00 UTC on Oct 7 is still 21:00 on Oct 6 in New York and already
     | 10:00 on Oct 7 in Tokyo: the day is the zone's, not the machine's.
     */
    it('writes the calendar day in the given zone', () => {
        setMachineTimeZone('America/New_York');
        const now = new Date('2026-10-07T01:00:00Z');

        expect(todayIn('UTC', now)).toBe('2026-10-07');
        expect(todayIn('America/New_York', now)).toBe('2026-10-06');
        expect(todayIn('Asia/Tokyo', new Date('2026-10-06T16:00:00Z'))).toBe(
            '2026-10-07',
        );
    });

    it('pads single digit months and days', () => {
        expect(todayIn('UTC', new Date('2026-01-05T23:59:00Z'))).toBe(
            '2026-01-05',
        );
    });

    it('falls back to the machine zone without one', () => {
        const now = new Date('2026-10-06T16:00:00Z');

        setMachineTimeZone('Asia/Tokyo');
        expect(todayIn(undefined, now)).toBe('2026-10-07');

        setMachineTimeZone('America/New_York');
        expect(todayIn(undefined, now)).toBe('2026-10-06');
    });
});
