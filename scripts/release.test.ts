import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import npa from 'npm-package-arg';
import { describe, expect, it, vi } from 'vitest';
import type { Env, GitReader, NpmRunner, Registry } from './release-guard.mjs';
import { ReleaseRefusal } from './release-guard.mjs';
import { BUILD_IMAGE, parseReleaseArguments, releaseFromMachine } from './release.mjs';
import type { DockerCommand } from './release.mjs';
import { manifestEntry, packedManifest, tarball } from './tarball-fixture';

const manifest = { name: '@dashworthy/ui-react', version: '0.2.0', private: true, publishConfig: { registry: 'https://npm.pkg.github.com' } };

interface Call {
    tool: 'git' | 'docker' | 'npm';
    args: string[];
    env: Env;
    tarball?: Buffer;
}

function setup({
    version = '0.2.0',
    env = { NODE_AUTH_TOKEN: 'write', HOME: '/home/me', PATH: '/bin' },
    firstPublish = false,
    status = () => '',
    states = [{ distTags: { latest: '0.1.0' }, versions: ['0.1.0'] }] as Array<Registry | 404>,
    dockerAvailable = true,
    buildExit = 0,
    built = tarball(manifestEntry({ ...manifest, version })),
    publishExit = 0,
}: {
    version?: string;
    env?: Env;
    firstPublish?: boolean;
    status?: () => string;
    states?: Array<Registry | 404>;
    dockerAvailable?: boolean;
    buildExit?: number;
    built?: Buffer;
    publishExit?: number;
} = {}) {
    const calls: Call[] = [];
    const git: GitReader = {
        status: vi.fn(status),
        tagsAtHead: () => [`v${version}`],
        fetch: vi.fn(),
        headIsOnFirstParent: () => true,
        archive: vi.fn((file: string) => {
            calls.push({ tool: 'git', args: ['archive', file], env: {} });
            writeFileSync(file, 'a tar of HEAD');
        }),
    };
    // The stub container: it finds its output folder among the mounts and packs into it.
    const docker = vi.fn<DockerCommand>((args, childEnv) => {
        calls.push({ tool: 'docker', args, env: childEnv });

        if (args[0] === 'version') {
            return dockerAvailable ? 0 : 1;
        }

        const out = args.find((arg) => arg.endsWith(',target=/out'))!.match(/source=([^,]+)/)![1];

        if (buildExit === 0) {
            writeFileSync(join(out, `dashworthy-ui-react-${version}.tgz`), built);
        }

        return buildExit;
    });
    const answers = [...states];
    const npm = vi.fn<NpmRunner>((args, childEnv) => {
        const file = args[0] === 'publish' ? args[1] : undefined;

        calls.push({ tool: 'npm', args, env: childEnv, tarball: file && existsSync(file) ? readFileSync(file) : undefined });

        if (args[0] === 'view') {
            const state = answers.length > 1 ? answers.shift()! : answers[0];

            return state === 404
                ? { status: 1, stdout: '', stderr: 'npm error code E404\n' }
                : { status: 0, stdout: JSON.stringify({ 'dist-tags': state.distTags, versions: state.versions }), stderr: '' };
        }

        return { status: publishExit, stdout: '', stderr: publishExit === 0 ? '' : 'npm error code E409\n' };
    });

    const run = () =>
        releaseFromMachine({
            packageJson: `${JSON.stringify({ ...manifest, version }, null, 2)}\n`,
            env,
            firstPublish,
            git,
            docker,
            npm,
            user: '501:20',
            log: vi.fn(),
        });

    return { run, calls, docker, npm, git };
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

function containerRun(calls: Call[]): string[] {
    return calls.find((call) => call.tool === 'docker' && call.args[0] === 'run')!.args;
}

function published(calls: Call[]): Call | undefined {
    return calls.find((call) => call.tool === 'npm' && call.args[0] === 'publish');
}

describe('releaseFromMachine, run by npm run release', () => {
    it('reads the registry, archives HEAD, builds in a container, reads the registry again and publishes', () => {
        const { run, calls } = setup();

        expect(run()).toEqual({ distTag: 'latest' });
        expect(calls.map((call) => `${call.tool} ${call.args[0]}`)).toEqual(['docker version', 'npm view', 'git archive', 'docker run', 'npm view', 'npm publish']);
    });

    it('runs npm ci, npm test and npm pack in a throwaway container from a node image pinned by its digest', () => {
        const { run, calls } = setup();

        run();

        const args = containerRun(calls);
        const script = args.at(-1)!;

        expect(BUILD_IMAGE).toMatch(/^node:[\w.-]+@sha256:[0-9a-f]{64}$/);
        expect(args).toContain(BUILD_IMAGE);
        expect(args).toContain('--rm');
        expect(script).toMatch(/npm ci\b.*npm test\b.*npm pack\b/s);
    });

    it('gives the container no token, no host home folder, and only the source folder, read-only, and an output folder', () => {
        const { run, calls } = setup({ env: { NODE_AUTH_TOKEN: 'write-token-value', PACKAGES_READ_TOKEN: 'read-token-value', HOME: homedir(), PATH: '/bin' } });

        run();

        const args = containerRun(calls);
        const mounts = args.filter((_, i) => args[i - 1] === '--mount');
        const docker = calls.filter((call) => call.tool === 'docker');

        expect(mounts).toHaveLength(2);
        expect(mounts[0]).toMatch(/^type=bind,source=[^,]+,target=\/source,readonly$/);
        expect(mounts[1]).toMatch(/^type=bind,source=[^,]+,target=\/out$/);
        expect(args.filter((arg) => /^(-v|--volume|--env-file|-e)$/.test(arg))).toEqual([]);
        expect(args.join(' ')).not.toMatch(/TOKEN|write-token-value|read-token-value/);
        expect(mounts.every((mount) => !mount.includes(`source=${homedir()},`))).toBe(true);

        for (const call of docker) {
            expect(call.env).not.toHaveProperty('NODE_AUTH_TOKEN');
            expect(call.env).not.toHaveProperty('PACKAGES_READ_TOKEN');
        }
    });

    it('archives HEAD into the folder it mounts as the source, before the container runs', () => {
        const { run, calls } = setup();

        run();

        const archived = calls.find((call) => call.tool === 'git')!.args[1];
        const source = containerRun(calls)
            .find((arg) => arg.endsWith(',target=/source,readonly'))!
            .match(/source=([^,]+)/)![1];

        expect(archived).toBe(join(source, 'source.tar'));
    });

    it("publishes the container's tarball, rebuilt with \"private\" lifted, at an absolute path npm reads as a file", () => {
        const { run, calls } = setup();

        run();

        const publish = published(calls)!;

        expect(isAbsolute(publish.args[1])).toBe(true);
        expect(npa(publish.args[1]).type).toBe('file');
        expect(packedManifest(publish.tarball!)).toEqual({ name: '@dashworthy/ui-react', version: '0.2.0', publishConfig: { registry: 'https://npm.pkg.github.com' } });
        expect(publish.args).toEqual(expect.arrayContaining(['--ignore-scripts', '--tag', 'latest', '--userconfig', '--globalconfig']));
        expect(publish.env.NODE_AUTH_TOKEN).toBe('write');
    });

    it('refuses a tarball whose package.json the build changed, and publishes nothing', () => {
        const { run, calls } = setup({ built: tarball(manifestEntry({ ...manifest, publishConfig: { '@dashworthy:registry': 'https://registry.npmjs.org' } })) });

        refusalOf(run);

        expect(published(calls)).toBeUndefined();
    });

    it('refuses with a clear message when Docker is not running, before it reads the registry or archives', () => {
        const { run, calls } = setup({ dockerAvailable: false });

        expect(refusalOf(run).message).toMatch(/Docker/);
        expect(calls.map((call) => `${call.tool} ${call.args[0]}`)).toEqual(['docker version']);
    });

    it('refuses without NODE_AUTH_TOKEN, before it runs anything', () => {
        const { run, calls } = setup({ env: { PACKAGES_READ_TOKEN: 'read' } });

        expect(refusalOf(run).message).toContain('NODE_AUTH_TOKEN');
        expect(calls).toEqual([]);
    });

    it('refuses what the guard refuses, before the container runs', () => {
        const { run, calls } = setup({ status: () => ' M README.md\n' });

        refusalOf(run);

        expect(calls.some((call) => call.args[0] === 'run' || call.args[0] === 'archive')).toBe(false);
    });

    it('stops when the build in the container fails, and publishes nothing', () => {
        const { run, calls } = setup({ buildExit: 1 });

        expect(refusalOf(run).message).toMatch(/npm ci, npm test and npm pack/);
        expect(published(calls)).toBeUndefined();
    });

    it("reads the registry again just before it publishes, and refuses when the dist-tag it chose no longer holds", () => {
        const { run, calls } = setup({ states: [{ distTags: { latest: '0.1.0' }, versions: ['0.1.0'] }, { distTags: { latest: '0.3.0' }, versions: ['0.1.0', '0.3.0'] }] });

        expect(refusalOf(run).message).toContain('release-0.2');
        expect(published(calls)).toBeUndefined();
    });

    it('refuses a 404 from the registry unless it is the first publish', () => {
        expect(refusalOf(setup({ states: [404] }).run).message).toContain('--first-publish');
        expect(setup({ states: [404], firstPublish: true }).run()).toEqual({ distTag: 'latest' });
    });

    it('publishes a pre-release under next with npm run release --tag next', () => {
        const { run, calls } = setup({ version: '0.2.0-next.1', env: { NODE_AUTH_TOKEN: 'write', npm_config_tag: 'next' } });

        expect(run().distTag).toBe('next');
        expect(published(calls)!.args).toEqual(expect.arrayContaining(['--tag', 'next']));
    });

    it('reports a publish that npm refused', () => {
        expect(refusalOf(setup({ publishExit: 1 }).run).message).toContain('npm publish');
    });
});

describe('parseReleaseArguments', () => {
    it('reads --first-publish', () => {
        expect(parseReleaseArguments([])).toEqual({ firstPublish: false });
        expect(parseReleaseArguments(['--first-publish'])).toEqual({ firstPublish: true });
    });

    it('refuses any other argument', () => {
        expect(() => parseReleaseArguments(['--first'])).toThrow(ReleaseRefusal);
    });
});
