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

    it('waits for an answer that an answer asks for at once', async () => {
        const adapter = fakeAdapter({ responses: { '/a': { status: 'ok', data: 1 }, '/b': { status: 'ok', data: 2 } }, latency: 20 });
        const ran: string[] = [];

        void adapter.request({ method: 'get', url: '/a' }).then(() => {
            void adapter.request({ method: 'get', url: '/b' }).then(() => ran.push('b'));
        });

        await allAnswered();

        expect(ran).toEqual(['b']);
    });

    it('waits for an answer that an answer asks for five steps on', async () => {
        const adapter = fakeAdapter({ responses: { '/a': { status: 'ok', data: 1 }, '/b': { status: 'ok', data: 2 } }, latency: 20 });
        const ran: string[] = [];
        let chain: Promise<unknown> = adapter.request({ method: 'get', url: '/a' });

        for (let step = 0; step < 5; step += 1) {
            chain = chain.then((outcome) => outcome);
        }

        void chain.then(() => adapter.request({ method: 'get', url: '/b' }).then(() => ran.push('b')));

        await allAnswered();

        expect(ran).toEqual(['b']);
    });

    /*
     | The stories test awaits allAnswered in an afterAll, so it must end: an
     | answer once given is no longer waited for. Raced against ten turns of
     | the event loop, not a time, it ends in the first.
     */
    it('ends once the answers are given, waiting for none of them again', async () => {
        const adapter = fakeAdapter({ responses: { '/a': { status: 'ok', data: 1 } }, latency: 1 });
        const turns = async (count: number) => {
            for (let turn = 0; turn < count; turn += 1) {
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
        };

        await adapter.request({ method: 'get', url: '/a' });

        await expect(Promise.race([allAnswered().then(() => 'ended'), turns(10).then(() => 'still waiting')])).resolves.toBe('ended');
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
