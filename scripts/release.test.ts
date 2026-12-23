import { describe, expect, it, vi } from 'vitest';
import type { Env, GitReader, NpmRunner } from './release-guard.mjs';
import { ReleaseRefusal } from './release-guard.mjs';
import { releaseFromMachine } from './release.mjs';
import type { NpmCommand } from './release.mjs';

const TARBALL = '/tmp/release/dashworthy-ui-react-0.2.0.tgz';

function setup({
    version = '0.2.0',
    env = { NODE_AUTH_TOKEN: 'write', HOME: '/home/me' },
    status = () => '',
    latest = ['0.1.0'],
    exits = {},
}: {
    version?: string;
    env?: Env;
    status?: () => string;
    latest?: string[];
    exits?: Record<string, number>;
} = {}) {
    const calls: Array<{ command: string; env: Env }> = [];
    const git: GitReader = {
        status: vi.fn(status),
        tagsAtHead: () => [`v${version}`],
        fetch: vi.fn(),
        headIsOnFirstParent: () => true,
    };
    const answers = [...latest];
    const readNpm = vi.fn<NpmRunner>((args, childEnv) => {
        calls.push({ command: `read ${args.slice(0, 3).join(' ')}`, env: childEnv });

        return { status: 0, stdout: `${answers.length > 1 ? answers.shift() : answers[0]}\n`, stderr: '' };
    });
    const execNpm = vi.fn<NpmCommand>((args, childEnv) => {
        calls.push({ command: args.join(' '), env: childEnv });

        return exits[args[0]] ?? 0;
    });
    const pack = vi.fn((childEnv: Env) => {
        calls.push({ command: 'pack', env: childEnv });

        return TARBALL;
    });

    const run = () =>
        releaseFromMachine({ name: '@dashworthy/ui-react', version, env, git, readNpm, execNpm, pack, log: vi.fn() });

    return { run, calls, execNpm, pack };
}

function refusalOf(run: () => unknown): ReleaseRefusal {
    try {
        run();
    } catch (error) {
        expect(error).toBeInstanceOf(ReleaseRefusal);

        return error as ReleaseRefusal;
    }

    throw new Error('The release went ahead.');
}

describe('releaseFromMachine, run by npm run release', () => {
    it('installs, tests and packs without the token, then publishes the packed copy with it', () => {
        const { run, calls } = setup();

        expect(run()).toEqual({ tarball: TARBALL, distTag: 'latest' });
        expect(calls.map((call) => call.command)).toEqual([
            'read view @dashworthy/ui-react dist-tags.latest',
            'ci',
            'test',
            'pack',
            'read view @dashworthy/ui-react dist-tags.latest',
            `publish ${TARBALL} --ignore-scripts --tag latest --@dashworthy:registry=https://npm.pkg.github.com`,
        ]);

        for (const call of calls.filter((item) => ['ci', 'test', 'pack'].includes(item.command))) {
            expect(call.env, call.command).not.toHaveProperty('NODE_AUTH_TOKEN');
            expect(call.env.HOME).toBe('/home/me');
        }

        expect(calls.at(-1)!.env.NODE_AUTH_TOKEN).toBe('write');
    });

    it('reads the registry with NODE_AUTH_TOKEN, not a PACKAGES_READ_TOKEN left in the shell', () => {
        const { run, calls } = setup({ env: { NODE_AUTH_TOKEN: 'write', PACKAGES_READ_TOKEN: 'read' } });

        run();

        for (const call of calls.filter((item) => item.command.startsWith('read '))) {
            expect(call.env.NODE_AUTH_TOKEN).toBe('write');
        }

        for (const call of calls.filter((item) => ['ci', 'test', 'pack'].includes(item.command))) {
            expect(call.env, call.command).not.toHaveProperty('PACKAGES_READ_TOKEN');
        }
    });

    it('publishes a pre-release under next with npm run release --tag next', () => {
        const { run, execNpm } = setup({
            version: '0.2.0-next.1',
            env: { NODE_AUTH_TOKEN: 'write', npm_config_tag: 'next' },
        });

        expect(run().distTag).toBe('next');
        expect(execNpm.mock.calls.at(-1)![0]).toEqual(expect.arrayContaining(['--tag', 'next']));
    });

    it('refuses without NODE_AUTH_TOKEN, before it runs anything', () => {
        const { run, calls } = setup({ env: { PACKAGES_READ_TOKEN: 'read' } });
        const refusal = refusalOf(run);

        expect(refusal.message).toContain('NODE_AUTH_TOKEN');
        expect(calls).toEqual([]);
    });

    it('refuses what the guard refuses, before npm ci', () => {
        const { run, execNpm, pack } = setup({ status: () => ' M README.md\n' });

        refusalOf(run);

        expect(execNpm).not.toHaveBeenCalled();
        expect(pack).not.toHaveBeenCalled();
    });

    it.each(['ci', 'test'])('stops when npm %s fails, and publishes nothing', (command) => {
        const { run, execNpm, pack } = setup({ exits: { [command]: 1 } });

        expect(refusalOf(run).message).toContain(`npm ${command}`);
        expect(pack).not.toHaveBeenCalled();
        expect(execNpm.mock.calls.some(([args]) => args[0] === 'publish')).toBe(false);
    });

    it('stops when npm ci or npm test changed the working tree', () => {
        const states = ['', ' M package-lock.json\n'];
        const { run, pack } = setup({ status: () => states.shift() ?? '' });

        expect(refusalOf(run).message).toMatch(/working tree/);
        expect(pack).not.toHaveBeenCalled();
    });

    it("reads latest again just before it publishes, and refuses when it moved to the version or above", () => {
        const { run, execNpm } = setup({ latest: ['0.1.0', '0.3.0'] });

        expect(refusalOf(run).message).toContain('0.3.0');
        expect(execNpm.mock.calls.some(([args]) => args[0] === 'publish')).toBe(false);
    });

    it('reports a publish that npm refused', () => {
        const { run } = setup({ exits: { publish: 1 } });

        expect(refusalOf(run).message).toContain('npm publish');
    });
});
