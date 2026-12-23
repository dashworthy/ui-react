import { describe, expect, it } from 'vitest';
import { flowProblems, resolveFlowPath, unknownPathProblems } from './problem-fixtures';

describe('the stories’ flow and resolver', () => {
    it('puts each of Mill’s refusals on the stage, route or field it is about', () => {
        expect(flowProblems.map((problem) => [problem.target?.id ?? null, problem.field ?? null])).toEqual([
            ['stage:plan', 'Type'],
            ['route:review:0', 'To'],
            ['stage:notify', null],
            ['stage:notify', 'Prompt'],
            ['field:name', null],
        ]);
    });

    it('knows no path outside the flow, and no stage or route it does not have', () => {
        expect(resolveFlowPath('meta.format')).toBeNull();
        expect(resolveFlowPath('stages.9.worker')).toBeNull();
        expect(resolveFlowPath('stages.0.routes.5.to')).toBeNull();
        expect(resolveFlowPath('stages.0.colour')).toEqual({ target: { id: 'stage:plan', kind: 'Stage', label: 'plan' }, field: 'colour' });
        expect(unknownPathProblems.map((problem) => problem.target?.id ?? null)).toEqual([null, null, 'route:review:0']);
    });

    it('reads no prototype key as a field’s name', () => {
        for (const key of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
            expect(resolveFlowPath(`stages.0.${key}`)?.field).toBe(key);
            expect(resolveFlowPath(`stages.1.routes.0.${key}`)?.field).toBe(key);
        }

        expect(resolveFlowPath('stages.0.prompt')?.field).toBe('Prompt');
    });
});
