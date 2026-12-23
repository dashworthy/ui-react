import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import npa from 'npm-package-arg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env, GitReader, NpmRunner, Registry } from './release-guard.mjs';
import { findExecutable, ReleaseRefusal } from './release-guard.mjs';
import { BUILD_IMAGE, parseReleaseArguments, releaseFromMachine } from './release.mjs';
import type { DockerCommand } from './release.mjs';
import { entry, manifestEntry, packedManifest, tarball } from './tarball-fixture';

const manifest = { name: '@dashworthy/ui-react', version: '0.2.0', private: true, publishConfig: { registry: 'https://npm.pkg.github.com' } };

const scratch: string[] = [];

afterEach(() => {
    for (const dir of scratch.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temporary(): string {
    const dir = mkdtempSync(join(tmpdir(), 'release-test-'));

    scratch.push(dir);

    return dir;
}

// A clone's root: a folder with a .git folder of its own.
function cloneRoot(): string {
    const dir = temporary();

    mkdirSync(join(dir, '.git'));

    return dir;
}

interface Call {
    tool: 'git' | 'docker' | 'npm';
    args: string[];
    env: Env;
    tarball?: Buffer;
}

function setup({
    version = '0.2.0',
    name = manifest.name,
    env = { NODE_AUTH_TOKEN: 'write', HOME: '/home/me', PATH: '/bin' } as Env,
    tag = 'latest',
    firstPublish = false,
    status = () => '',
    states = [{ distTags: { latest: '0.1.0' }, versions: ['0.1.0'] }] as Array<Registry | 404>,
    dockerAvailable = true,
    buildExit = 0,
    built = tarball(manifestEntry({ ...manifest, version }), entry('package/README.md', '# ui-react\n')),
    publishExit = 0,
    root = cloneRoot(),
    cwd = root,
}: {
    version?: string;
    name?: string;
    env?: Env;
    tag?: string;
    firstPublish?: boolean;
    status?: () => string;
    states?: Array<Registry | 404>;
    dockerAvailable?: boolean;
    buildExit?: number;
    built?: Buffer;
    publishExit?: number;
    root?: string;
    cwd?: string;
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

        if (args[0] === 'publish') {
            return { status: publishExit, stdout: '', stderr: publishExit === 0 ? '' : 'npm error code E409\n' };
        }

        return { status: 0, stdout: '', stderr: '' };
    });
    const write = vi.fn();

    const run = () =>
        releaseFromMachine({
            files: { 'package.json': `${JSON.stringify({ ...manifest, name, version }, null, 2)}\n`, 'README.md': '# ui-react\n' },
            root,
            cwd,
            env,
            tag,
            firstPublish,
            git,
            docker,
            npm,
            user: '501:20',
            log: vi.fn(),
            write,
        });

    return { run, calls, docker, npm, git, write };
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

// Each refusal is one plain sentence: it starts with a capital and has one full stop, at its end.
function expectOneSentence(message: string): void {
    expect(message).toMatch(/^[A-Z][^]*\.$/);
    expect(message.slice(0, -1)).not.toMatch(/\.(\s|$)/);
}

function containerRun(calls: Call[]): string[] {
    return calls.find((call) => call.tool === 'docker' && call.args[0] === 'run')!.args;
}

function published(calls: Call[]): Call | undefined {
    return calls.find((call) => call.tool === 'npm' && call.args[0] === 'publish');
}

describe('releaseFromMachine, run by node scripts/release.mjs', () => {
    it('reads the registry, archives HEAD, builds in a container, reads the registry again, publishes, and adds the line tag', () => {
        const { run, calls } = setup();

        expect(run()).toEqual({ distTag: 'latest' });
        expect(calls.map((call) => `${call.tool} ${call.args[0]}`)).toEqual([
            'docker version',
            'npm view',
            'git archive',
            'docker run',
            'npm view',
            'npm publish',
            'npm dist-tag',
        ]);
        expect(calls.at(-1)!.args.slice(0, 4)).toEqual(['dist-tag', 'add', '@dashworthy/ui-react@0.2.0', 'release-0.2']);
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

    // docker runs its credential helpers, docker-credential-*, from PATH.
    it('runs docker with a PATH without node_modules/.bin', () => {
        const { run, calls } = setup({ env: { NODE_AUTH_TOKEN: 'write', PATH: ['/elsewhere/node_modules/.bin', '/usr/local/bin', '/bin'].join(delimiter) } });

        run();

        for (const call of calls.filter((item) => item.tool === 'docker')) {
            expect(call.env.PATH).toBe(['/usr/local/bin', '/bin'].join(delimiter));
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
        expect(publish.args).toEqual(expect.arrayContaining(['--ignore-scripts', '--tag', 'latest', '--userconfig', '--globalconfig', '--prefix']));
        expect(publish.env.NODE_AUTH_TOKEN).toBe('write');
    });

    it('refuses a tarball whose package.json the build changed, and publishes nothing', () => {
        const { run, calls } = setup({ built: tarball(manifestEntry({ ...manifest, publishConfig: { '@dashworthy:registry': 'https://registry.npmjs.org' } })) });

        refusalOf(run);

        expect(published(calls)).toBeUndefined();
    });

    it('refuses a tarball with a file that is not from git or dist/, and publishes nothing', () => {
        const { run, calls } = setup({ built: tarball(manifestEntry(manifest), entry('package/README.md', '# ui-react\n'), entry('package/binding.gyp', '{}')) });

        expect(refusalOf(run).message).toContain('binding.gyp');
        expect(published(calls)).toBeUndefined();
    });

    it('refuses with a clear message when Docker is not running, before it reads the registry or archives', () => {
        const { run, calls } = setup({ dockerAvailable: false });

        expect(refusalOf(run).message).toMatch(/Docker/);
        expect(calls.map((call) => `${call.tool} ${call.args[0]}`)).toEqual(['docker version']);
    });

    // Started elsewhere, git would read the tags, the config and the tree of the folder it starts in.
    it('refuses to run from a folder that is not the root of the clone it is in, before it runs anything', () => {
        const { run, calls } = setup({ cwd: temporary() });
        const refusal = refusalOf(run);

        expect(refusal.message).toBe('Run node scripts/release.mjs from the root of a fresh clone.');
        expect(calls).toEqual([]);
    });

    // A linked worktree, a submodule or a --separate-git-dir clone has a .git file, and git reads the
    // config it points to. A copy has no .git, and git looks for a repository in the folders above it.
    it.each([
        ['a .git file, as a linked worktree has', (root: string) => writeFileSync(join(root, '.git'), 'gitdir: /elsewhere/.git/worktrees/release\n')],
        ['no .git, as a copy has', () => {}],
    ])('refuses a root with %s, before it runs anything', (_, make) => {
        const root = temporary();

        make(root);

        const { run, calls } = setup({ root });
        const refusal = refusalOf(run);

        expect(refusal.message).toBe('Run node scripts/release.mjs from the root of a fresh clone.');
        expect(calls).toEqual([]);
    });

    // Windows names the variable Path.
    it('runs docker with PATH under one key, whatever case the environment gives it', () => {
        const { run, calls } = setup({ env: { NODE_AUTH_TOKEN: 'write', Path: '/bin' } });

        run();

        expect(calls.find((call) => call.tool === 'docker')!.env).toEqual({ PATH: '/bin' });
    });

    it('refuses without NODE_AUTH_TOKEN, before it runs anything', () => {
        const { run, calls } = setup({ env: { PACKAGES_READ_TOKEN: 'read' } });

        expect(refusalOf(run).message).toContain('NODE_AUTH_TOKEN');
        expect(calls).toEqual([]);
    });

    // npm run puts node_modules/.bin first on PATH, so git, docker and node could be a dependency's.
    it.each(['release', 'npx'])('refuses to run under npm, as npm_lifecycle_event=%s says, before it runs anything', (event) => {
        const { run, calls } = setup({ env: { NODE_AUTH_TOKEN: 'write', PATH: '/bin', npm_lifecycle_event: event } });
        const refusal = refusalOf(run);

        expect(refusal.message).toContain('node scripts/release.mjs');
        expectOneSentence(refusal.message);
        expect(calls).toEqual([]);
    });

    it('refuses a clone with node_modules, before it runs anything', () => {
        const root = cloneRoot();

        mkdirSync(join(root, 'node_modules', '.bin'), { recursive: true });

        const { run, calls } = setup({ root });
        const refusal = refusalOf(run);

        expect(refusal.message).toContain('fresh clone');
        expectOneSentence(refusal.message);
        expect(calls).toEqual([]);
    });

    it('refuses another package, before it runs anything', () => {
        const { run, calls } = setup({ name: '@dashworthy/other' });

        expect(refusalOf(run).message).toContain('@dashworthy/ui-react');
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

    it('publishes a pre-release under next with --tag next, and adds no other dist-tag', () => {
        const { run, calls } = setup({ version: '0.2.0-next.1', tag: 'next' });

        expect(run().distTag).toBe('next');
        expect(published(calls)!.args).toEqual(expect.arrayContaining(['--tag', 'next']));
        expect(calls.some((call) => call.args[0] === 'dist-tag')).toBe(false);
    });

    it('takes the dist-tag from its own --tag, never from npm_config_tag', () => {
        const { run } = setup({ version: '0.2.0-next.1', env: { NODE_AUTH_TOKEN: 'write', PATH: '/bin', npm_config_tag: 'next' } });

        expect(refusalOf(run).message).toContain('--tag next');
    });

    it('reports a publish that npm refused, through the writer it is given', () => {
        const { run, write } = setup({ publishExit: 1 });

        expect(refusalOf(run).message).toContain('npm publish');
        expect(write).toHaveBeenCalledWith('npm error code E409\n');
    });
});

describe('parseReleaseArguments', () => {
    it('reads --first-publish and --tag', () => {
        expect(parseReleaseArguments([])).toEqual({ firstPublish: false, tag: 'latest' });
        expect(parseReleaseArguments(['--first-publish'])).toEqual({ firstPublish: true, tag: 'latest' });
        expect(parseReleaseArguments(['--tag', 'next'])).toEqual({ firstPublish: false, tag: 'next' });
        expect(parseReleaseArguments(['--tag=release-0.2', '--first-publish'])).toEqual({ firstPublish: true, tag: 'release-0.2' });
    });

    it.each([[['--first']], [['--tag']], [['--tag', '--first-publish']], [['--tag=']], [['--', 'next']]])('refuses %j', (argv) => {
        expect(() => parseReleaseArguments(argv)).toThrow(ReleaseRefusal);
    });
});

// The command a person runs, in a copy of the release scripts, with stubs for docker and npm that
// write down that they ran. A stub in a node_modules/.bin folder stands for a dependency's bin.
describe.skipIf(process.platform === 'win32')('node scripts/release.mjs, as a command', () => {
    const packageJson = `${JSON.stringify({ ...manifest, version: '0.1.0' }, null, 2)}\n`;

    function stub(path: string, script: string): void {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, `#!/bin/sh\n${script}\n`);
        chmodSync(path, 0o755);
    }

    function fixture({ nodeModulesInClone = false, dockerExit = 1, dockerRunExit = dockerExit }: { nodeModulesInClone?: boolean; dockerExit?: number; dockerRunExit?: number } = {}) {
        const root = temporary();
        const outside = temporary();
        const ran = join(outside, 'ran.log');
        const shadow = nodeModulesInClone ? join(root, 'node_modules', '.bin') : join(outside, 'node_modules', '.bin');
        const bin = join(outside, 'bin');

        mkdirSync(join(root, 'scripts'));

        for (const file of ['release.mjs', 'release-guard.mjs', 'release-tarball.mjs']) {
            copyFileSync(join(__dirname, file), join(root, 'scripts', file));
        }

        writeFileSync(join(root, 'package.json'), packageJson);

        for (const tool of ['docker', 'git', 'npm']) {
            stub(join(shadow, tool), `echo "node_modules ${tool} $*" >> '${ran}'`);
        }

        stub(join(bin, 'docker'), `echo "bin docker $*" >> '${ran}'\n[ "$1" = run ] && exit ${dockerRunExit}\nexit ${dockerExit}`);
        stub(join(bin, 'npm'), `echo "bin npm $1" >> '${ran}'\n[ "$1" = view ] && echo '{"dist-tags":{"latest":"0.0.1"},"versions":["0.0.1"]}'\nexit 0`);

        const git = findExecutable('git', process.env.PATH);
        const env: Env = {
            PATH: [shadow, bin, dirname(git), '/usr/bin', '/bin'].join(delimiter),
            HOME: outside,
            NODE_AUTH_TOKEN: 'not-a-token',
            GIT_CONFIG_GLOBAL: '/dev/null',
            GIT_CONFIG_NOSYSTEM: '1',
        };

        expect(spawnSync(git, ['init', '--quiet'], { cwd: root, env: env as NodeJS.ProcessEnv }).status).toBe(0);

        return { root, ran, env, git };
    }

    // The fixture's clone, committed and tagged v0.1.0 on its bare origin's 0.x, with a git filter
    // driver in its config that writes down each time it runs.
    function taggedClone(root: string, env: Env, git: string) {
        const origin = temporary();
        const filtered = join(temporary(), 'filter.log');
        const gitEnv = { ...env, GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: '', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: '' } as NodeJS.ProcessEnv;
        const inClone = (...args: string[]) => expect(spawnSync(git, args, { cwd: root, env: gitEnv }).status).toBe(0);

        expect(spawnSync(git, ['init', '--quiet', '--bare'], { cwd: origin, env: gitEnv }).status).toBe(0);
        inClone('add', '-A');
        inClone('-c', 'user.useConfigOnly=false', 'commit', '--quiet', '-m', 'Fixture.');
        inClone('tag', 'v0.1.0');
        inClone('remote', 'add', 'origin', origin);
        inClone('push', '--quiet', 'origin', 'HEAD:refs/heads/0.x');
        inClone('fetch', '--quiet', 'origin');

        const spy = () => {
            mkdirSync(join(root, '.git', 'info'), { recursive: true });
            appendFileSync(join(root, '.git', 'info', 'attributes'), '* filter=spy\n');
            inClone('config', 'filter.spy.clean', `sh -c 'echo clean >> "${filtered}"; cat'`);
            inClone('config', 'filter.spy.smudge', `sh -c 'echo smudge >> "${filtered}"; cat'`);
        };

        return { inClone, spy, filtered };
    }

    function release(root: string, env: Env, cwd = root) {
        return spawnSync(process.execPath, [join(root, 'scripts', 'release.mjs')], { cwd, env: env as NodeJS.ProcessEnv, encoding: 'utf8' });
    }

    function ran(file: string): string[] {
        return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
    }

    it('refuses in a clone with node_modules, and runs nothing from it', () => {
        const { root, ran: log, env } = fixture({ nodeModulesInClone: true });
        const result = release(root, env);

        expect(result.status).toBe(1);
        expect(result.stderr).toContain('fresh clone');
        expect(ran(log)).toEqual([]);
    });

    it('refuses under npm, and runs nothing', () => {
        const { root, ran: log, env } = fixture();
        const result = release(root, { ...env, npm_lifecycle_event: 'release' });

        expect(result.status).toBe(1);
        expect(result.stderr).toContain('node scripts/release.mjs');
        expect(ran(log)).toEqual([]);
    });

    // A fresh clone's script, started from inside another repository: that repository's git config
    // names a filter driver, which git status and git archive would run, beside the token.
    it('refuses when started from another repository, and runs nothing, not even its git filters', () => {
        const { root, ran: log, env, git } = fixture({ dockerExit: 0 });
        const other = temporary();
        const origin = temporary();
        const filtered = join(dirname(log), 'filter.log');
        const gitEnv = { ...env, GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: '', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: '' } as NodeJS.ProcessEnv;
        const inOther = (...args: string[]) => expect(spawnSync(git, args, { cwd: other, env: gitEnv }).status).toBe(0);

        writeFileSync(join(other, 'package.json'), packageJson);
        writeFileSync(join(other, '.gitattributes'), '* filter=spy\n');
        expect(spawnSync(git, ['init', '--quiet', '--bare'], { cwd: origin, env: gitEnv }).status).toBe(0);
        inOther('init', '--quiet');
        inOther('add', '-A');
        inOther('-c', 'user.useConfigOnly=false', 'commit', '--quiet', '-m', 'Fixture.');
        inOther('tag', 'v0.1.0');
        inOther('remote', 'add', 'origin', origin);
        inOther('push', '--quiet', 'origin', 'HEAD:refs/heads/0.x');
        inOther('fetch', '--quiet', 'origin');
        inOther('config', 'filter.spy.clean', `sh -c 'echo clean >> "${filtered}"; cat'`);
        inOther('config', 'filter.spy.smudge', `sh -c 'echo smudge >> "${filtered}"; cat'`);

        const result = release(root, env, other);

        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Run node scripts/release.mjs from the root of a fresh clone.');
        expect(ran(log)).toEqual([]);
        expect(existsSync(filtered)).toBe(false);
    });

    // A linked worktree's .git is a file: git reads the config of the clone it belongs to, its filter
    // drivers, core.sshCommand and credential helpers.
    it('refuses a linked worktree, which shares its clone\'s git config, and runs nothing, not even its git filters', () => {
        const { root, ran: log, env, git } = fixture({ dockerExit: 0, dockerRunExit: 1 });
        const { inClone, spy, filtered } = taggedClone(root, env, git);
        const worktree = join(temporary(), 'worktree');

        inClone('worktree', 'add', '--quiet', '--detach', worktree, 'v0.1.0');
        spy();

        const result = release(worktree, env);

        expect(ran(log)).toEqual([]);
        expect(existsSync(filtered)).toBe(false);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Run node scripts/release.mjs from the root of a fresh clone.');
    });

    // A copy of the release with no .git of its own, such as an unpacked source archive: git would
    // look in the folders above it and find the repository it sits in.
    it('refuses a root with no .git of its own, inside another repository, and runs nothing', () => {
        const { root, ran: log, env, git } = fixture({ dockerExit: 0, dockerRunExit: 1 });
        const { spy, filtered } = taggedClone(root, env, git);
        const copy = join(root, 'copy');

        mkdirSync(join(copy, 'scripts'), { recursive: true });

        for (const file of ['release.mjs', 'release-guard.mjs', 'release-tarball.mjs']) {
            copyFileSync(join(__dirname, file), join(copy, 'scripts', file));
        }

        writeFileSync(join(copy, 'package.json'), packageJson);
        mkdirSync(join(root, '.git', 'info'), { recursive: true });
        appendFileSync(join(root, '.git', 'info', 'exclude'), '/copy/\n');
        spy();

        const result = release(copy, env);

        expect(ran(log)).toEqual([]);
        expect(existsSync(filtered)).toBe(false);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Run node scripts/release.mjs from the root of a fresh clone.');
    });

    it('runs docker from outside node_modules/.bin, though PATH names node_modules/.bin first', () => {
        const { root, ran: log, env } = fixture();
        const result = release(root, env);

        expect(result.stderr).toContain('Start Docker');
        expect(ran(log)).toEqual(['bin docker version --format {{.Server.Version}}']);
    });

    it('runs npm and git from outside node_modules/.bin, though PATH names node_modules/.bin first', () => {
        const { root, ran: log, env, git } = fixture({ dockerExit: 0 });
        const gitEnv = { ...env, GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: '', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: '' } as NodeJS.ProcessEnv;

        for (const args of [['add', '-A'], ['-c', 'user.useConfigOnly=false', 'commit', '--quiet', '-m', 'Fixture.']]) {
            expect(spawnSync(git, args, { cwd: root, env: gitEnv }).status).toBe(0);
        }

        const result = release(root, env);

        // The real git ran: it found no tag v0.1.0 on HEAD.
        expect(result.stderr).toContain('tagged v0.1.0');
        expect(ran(log)).toEqual(['bin docker version --format {{.Server.Version}}', 'bin npm view']);
    });
});
