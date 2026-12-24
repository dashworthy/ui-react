import { describe, expect, it } from 'vitest';

import { allAnswered, fakeAdapter } from '../.storybook/fake-adapter';

describe("the stories' fake adapter", () => {
    it('settles allAnswered once every answer it was asked for is given, and what each answer settles has run', async () => {
        const adapter = fakeAdapter({ responses: { '/a': { status: 'ok', data: 1 }, '/b': { status: 'locked' } }, latency: 20 });
        const ran: string[] = [];

        void adapter.request({ method: 'post', url: '/a' }).then(() => ran.push('a'));
        // A host's request passes through a few steps before it sets state, as useVisualizationData's does.
        let chain: Promise<unknown> = adapter.request({ method: 'get', url: '/b' });

        for (let step = 0; step < 5; step += 1) {
            chain = chain.then((outcome) => outcome);
        }

        void chain.then(() => ran.push('b, five steps on'));

        await allAnswered();

        expect(ran.sort()).toEqual(['a', 'b, five steps on']);
    });

    it('counts no pending answer, which is never given', async () => {
        const adapter = fakeAdapter({ responses: { '/slow': 'pending' } });
        let given = false;

        void adapter.request({ method: 'get', url: '/slow' }).then(() => (given = true));

        await allAnswered();

        expect(given).toBe(false);
    });

    it('settles allAnswered at once when nothing was asked for', async () => {
        await expect(allAnswered()).resolves.toBeUndefined();
    });
});
