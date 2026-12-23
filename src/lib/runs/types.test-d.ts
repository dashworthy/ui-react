import { describe, expectTypeOf, it } from 'vitest';
import type {
    RunActor,
    RunAnswer,
    RunGate,
    RunHandoff,
    RunMoment,
    RunNode,
    RunPart,
    RunRelay,
    RunStatus,
    RunSteer,
    RunTimelineStep,
    SequenceParticipantKind,
    TimeSlice,
    TimeSliceKind,
} from './types';

describe('run types', () => {
    it('names the seven statuses every view shares', () => {
        expectTypeOf<RunStatus>().toEqualTypeOf<
            'not-started' | 'running' | 'needs-person' | 'waiting' | 'done' | 'failed' | 'stopped'
        >();
    });

    it('needs only an id, a name and a status for a part', () => {
        expectTypeOf({ id: 'a', name: 'Plan', status: 'done' as const }).toExtend<RunPart>();
        expectTypeOf<Pick<RunPart, 'id' | 'name' | 'status'>>().toEqualTypeOf<{
            id: string;
            name: string;
            status: RunStatus;
        }>();
    });

    it('nests nodes, each a part', () => {
        expectTypeOf<RunNode>().toExtend<RunPart>();
        expectTypeOf<NonNullable<RunNode['children']>[number]>().toEqualTypeOf<RunNode>();
    });

    it('names a handoff by the id of the part that gave it', () => {
        expectTypeOf<RunHandoff['from']>().toEqualTypeOf<string | null | undefined>();
    });

    it('says what a slice of time was spent on in time-split’s own kinds, not a status', () => {
        expectTypeOf<TimeSliceKind>().toEqualTypeOf<'needs-person' | 'waiting-on-run' | 'commands' | 'working'>();
        expectTypeOf<TimeSlice['kind']>().toEqualTypeOf<TimeSliceKind | undefined>();
    });

    it('lets a slice say since when it has been growing', () => {
        expectTypeOf<TimeSlice['growingSince']>().toEqualTypeOf<RunMoment | null | undefined>();
    });

    it('lets a relay say which run it is, so another run is drawn afresh', () => {
        expectTypeOf<RunRelay['id']>().toEqualTypeOf<string | null | undefined>();
    });

    it('steers with a stop, a retry or a message', () => {
        expectTypeOf<RunSteer['type']>().toEqualTypeOf<'stop' | 'retry' | 'message'>();
    });

    /*
     | One tree serves the run tree and the run timeline: a node is a step as
     | it is, and a step, with who ran it, its gate and its earlier attempts,
     | is still a node.
     */
    it('takes a run tree’s node as a timeline step, and a step as a node', () => {
        expectTypeOf<RunNode>().toExtend<RunTimelineStep>();
        expectTypeOf<RunTimelineStep>().toExtend<RunNode>();
        expectTypeOf<NonNullable<RunTimelineStep['children']>[number]>().toEqualTypeOf<RunTimelineStep>();
        expectTypeOf<NonNullable<RunTimelineStep['earlierAttempts']>[number]>().toEqualTypeOf<RunTimelineStep>();
    });

    it('says who ran a step in the kinds a sequence’s participants take', () => {
        expectTypeOf<RunActor['kind']>().toEqualTypeOf<SequenceParticipantKind | null | undefined>();
        expectTypeOf({ name: 'editor' }).toExtend<RunActor>();
    });

    it('answers a gate with the answer a person gives a part', () => {
        expectTypeOf<RunGate['answer']>().toEqualTypeOf<RunAnswer | null | undefined>();
        expectTypeOf<RunGate['at']>().toEqualTypeOf<RunMoment | null | undefined>();
        expectTypeOf({}).toExtend<RunGate>();
    });
});
