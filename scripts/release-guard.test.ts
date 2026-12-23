import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import npa from 'npm-package-arg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    checkLatestMove,
    checkWorkingTree,
    chooseDistTag,
    compareVersions,
    createRepositoryGit,
    findExecutable,
    gitCommand,
    guardPublish,
    guardRelease,
    moveLatest,
    npmCommand,
    planLatestMove,
    publishFromCheckout,
    publishTarball,
    readReleaseFiles,
    readReleasePrerelease,
    readRegistry,
    readTarball,
    refusePlainPublish,
    registryNpm,
    registryOutput,
    ReleaseRefusal,
    requireAbsolutePath,
    requireRegistry,
    runNpm,
    safePath,
} from './release-guard.mjs';
import type { Env, GitReader, GitRunner, NpmRunner, Registry } from './release-guard.mjs';
import { expectedManifest } from './release-tarball.mjs';
import { entry, manifestEntry, packedManifest, tarball } from './tarball-fixture';

// A clean checkout of the commit tagged v0.2.0, which origin/0.x contains.
function fakeGit(overrides: Partial<GitReader> = {}): GitReader {
    return {
        status: vi.fn(() => ''),
        tagsAtHead: () => ['v0.2.0'],
        fetch: vi.fn(),
        headIsOnFirstParent: () => true,
        archive: vi.fn(),
        ...overrides,
    };
}

function registry(distTags: Record<string, string> = { latest: '0.1.0' }, versions: string[] = Object.values(distTags)): Registry {
    return { distTags, versions };
}

function refusalOf(guard: () => unknown): ReleaseRefusal {
    try {
        guard();
    } catch (error) {
        expect(error).toBeInstanceOf(ReleaseRefusal);

        return error as ReleaseRefusal;
    }

    throw new Error('The guard allowed the publish.');
}

// Each refusal is one plain sentence: it starts with a capital and has one full stop, at its end.
function expectOneSentence(message: string): void {
    expect(message).toMatch(/^[A-Z][^]*\.$/);
    expect(message.slice(0, -1)).not.toMatch(/\.(\s|$)/);
}

const scratch: string[] = [];

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();

    for (const dir of scratch.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temporary(): string {
    const dir = mkdtempSync(join(tmpdir(), 'release-guard-test-'));

    scratch.push(dir);

    return dir;
}

// What a stub npm saw of one call: its arguments, environment and folder, and the config files
// and tarball named in its arguments, read while it ran, as they are gone once it returns.
interface NpmCall {
    args: string[];
    env: Env;
    cwd: string | undefined;
    prefix: string;
    userconfig: string;
    globalconfig: string;
    cwdHasPackageJson: boolean;
    tarball?: Buffer;
}

function stubNpm(answer: (args: string[]) => Partial<ReturnType<NpmRunner>> = () => ({})) {
    const calls: NpmCall[] = [];
    const run = vi.fn<NpmRunner>((args, env, cwd) => {
        const option = (name: string) => args[args.indexOf(name) + 1];
        const file = args[0] === 'publish' ? args[1] : undefined;

        calls.push({
            args,
            env,
            cwd,
            prefix: option('--prefix'),
            userconfig: readFileSync(option('--userconfig'), 'utf8'),
            globalconfig: readFileSync(option('--globalconfig'), 'utf8'),
            cwdHasPackageJson: cwd !== undefined && existsSync(join(cwd, 'package.json')),
            tarball: file && existsSync(file) ? readFileSync(file) : undefined,
        });

        return { status: 0, stdout: '', stderr: '', ...answer(args) };
    });

    return { run, calls };
}

function registryAnswer(state: Registry | 404) {
    return (args: string[]) =>
        args[0] !== 'view'
            ? {}
            : state === 404
              ? { status: 1, stderr: 'npm error code E404\nnpm error 404 Not Found - GET https://npm.pkg.github.com/@dashworthy%2fui-react\n' }
              : { stdout: JSON.stringify({ 'dist-tags': state.distTags, versions: state.versions }, null, 2) };
}

const USERCONFIG = '@dashworthy:registry=https://npm.pkg.github.com\n//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}\n';

// A file that runs, which findExecutable takes for a program.
function program(path: string): string {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '#!/bin/sh\nexit 0\n');
    chmodSync(path, 0o755);

    return path;
}

describe('guardPublish, run by node scripts/release.mjs on a machine', () => {
    function publish({
        version = '0.2.0',
        git = fakeGit(),
        tag,
        state = registry(),
    }: {
        version?: string;
        git?: GitReader;
        tag?: string;
        state?: Registry;
    } = {}): string {
        return guardPublish({ version, git, tag: tag ?? 'latest', registry: state });
    }

    it("allows a clean commit on 0.x, tagged v and the version, above the registry's latest", () => {
        expect(publish()).toBe('latest');
    });

    it.each([
        ['a changed file', ' M README.md\n'],
        ['a staged file', 'A  src/new.ts\n'],
        ['an untracked file', '?? notes.txt\n'],
    ])('refuses a working tree with %s', (_, status) => {
        const refusal = refusalOf(() => publish({ git: fakeGit({ status: () => status }) }));

        expect(refusal.message).toMatch(/clean/);
        expectOneSentence(refusal.message);
    });

    it.each([
        ['no tag', []],
        ["another version's tag", ['v0.1.0']],
        ['the version without its v', ['0.2.0']],
    ])('refuses a HEAD with %s', (_, tags) => {
        const refusal = refusalOf(() => publish({ git: fakeGit({ tagsAtHead: () => tags }) }));

        expect(refusal.message).toContain('v0.2.0');
        expectOneSentence(refusal.message);
    });

    it("fetches 0.x from origin before it asks whether HEAD is on origin/0.x's first-parent line", () => {
        const calls: string[] = [];

        publish({
            git: fakeGit({
                fetch: (branch) => void calls.push(`fetch ${branch}`),
                headIsOnFirstParent: (branch) => (calls.push(`first parent ${branch}`), true),
            }),
        });

        expect(calls).toEqual(['fetch 0.x', 'first parent 0.x']);
    });

    it('refuses when the fetch of 0.x fails', () => {
        const refusal = refusalOf(() =>
            publish({
                git: fakeGit({
                    fetch: () => {
                        throw new Error('fatal: unable to access');
                    },
                }),
            }),
        );

        expect(refusal.message).toContain('git fetch origin 0.x');
        expectOneSentence(refusal.message);
    });

    it("refuses a commit off origin/0.x's first-parent line", () => {
        const refusal = refusalOf(() => publish({ git: fakeGit({ headIsOnFirstParent: () => false }) }));

        expect(refusal.message).toContain('0.x');
        expectOneSentence(refusal.message);
    });

    it.each([
        ['no --tag', undefined],
        ['--tag latest', 'latest'],
    ])('refuses a pre-release version with %s', (_, tag) => {
        const refusal = refusalOf(() => publish({ version: '0.2.0-next.1', git: fakeGit({ tagsAtHead: () => ['v0.2.0-next.1'] }), tag }));

        expect(refusal.message).toContain('--tag next');
        expectOneSentence(refusal.message);
    });

    it('allows a pre-release version with --tag next', () => {
        expect(publish({ version: '0.2.0-next.1', git: fakeGit({ tagsAtHead: () => ['v0.2.0-next.1'] }), tag: 'next' })).toBe('next');
    });

    it('refuses --tag next for a pre-release below the one next names, as next only moves forward', () => {
        const refusal = refusalOf(() =>
            publish({ version: '0.2.0-next.1', git: fakeGit({ tagsAtHead: () => ['v0.2.0-next.1'] }), tag: 'next', state: registry({ latest: '0.1.0', next: '0.3.0-next.1' }) }),
        );

        expect(refusal.message).toContain('0.3.0-next.1');
        expectOneSentence(refusal.message);
    });

    it.each([
        ['below', { latest: '0.3.0' }, '0.3.0'],
        ['a release below', { latest: '1.0.0' }, '1.0.0'],
    ])("refuses latest for a version %s the registry's latest, and names the line's dist-tag", (_, distTags, latest) => {
        const refusal = refusalOf(() => publish({ version: '0.1.9', git: fakeGit({ tagsAtHead: () => ['v0.1.9'] }), state: registry(distTags, ['0.1.0']) }));

        expect(refusal.message).toContain('--tag release-0.1');
        expect(refusal.message).toContain(latest);
        expectOneSentence(refusal.message);
    });

    it('allows latest for the first publish, when the registry has no versions', () => {
        expect(publish({ state: registry({}, []) })).toBe('latest');
    });

    it("allows a version below the registry's latest with --tag release-0.2", () => {
        expect(publish({ tag: 'release-0.2', state: registry({ latest: '0.3.0', 'release-0.2': '0.2.0-next.1' }) })).toBe('release-0.2');
    });

    it("refuses --tag release-0, which would mix 0.x lines, and names the line's dist-tag", () => {
        const refusal = refusalOf(() => publish({ tag: 'release-0', state: registry({ latest: '0.3.0' }) }));

        expect(refusal.message).toContain('--tag release-0.2');
        expectOneSentence(refusal.message);
    });

    it("refuses a version that would move its line's dist-tag back", () => {
        const refusal = refusalOf(() => publish({ tag: 'release-0.2', state: registry({ latest: '0.3.0', 'release-0.2': '0.2.5' }) }));

        expect(refusal.message).toContain('0.2.5');
        expectOneSentence(refusal.message);
    });

    it('refuses a version that is not a semantic version', () => {
        const refusal = refusalOf(() => publish({ version: '0.2', git: fakeGit({ tagsAtHead: () => ['v0.2'] }) }));

        expect(refusal.message).toContain('0.2');
        expectOneSentence(refusal.message);
    });
});

describe('guardRelease, run by the build job before npm ci', () => {
    function release({
        version = '0.2.0',
        git = fakeGit(),
        env = {},
    }: {
        version?: string;
        git?: GitReader;
        env?: Env;
    } = {}): string {
        return guardRelease({
            version,
            git,
            env: { RELEASE_TAG: `v${version}`, RELEASE_PRERELEASE: 'false', RELEASE_REGISTRY: JSON.stringify(registry()), ...env },
        });
    }

    it("chooses latest for a version above the registry's latest", () => {
        expect(release()).toBe('latest');
    });

    it('chooses latest for the first version', () => {
        expect(release({ env: { RELEASE_REGISTRY: JSON.stringify(registry({}, [])) } })).toBe('latest');
    });

    it('chooses next for a version with a pre-release part', () => {
        expect(release({ version: '0.2.0-next.1', git: fakeGit({ tagsAtHead: () => ['v0.2.0-next.1'] }) })).toBe('next');
    });

    it('chooses next for a release marked as a pre-release on GitHub, though its version has no -', () => {
        expect(release({ env: { RELEASE_PRERELEASE: 'true' } })).toBe('next');
    });

    it.each([
        ['0.3.0'],
        ['0.10.0'],
    ])("chooses release-0.2 for a version below the registry's latest, %s, so latest never moves back", (latest) => {
        expect(release({ env: { RELEASE_REGISTRY: JSON.stringify(registry({ latest }, [latest])) } })).toBe('release-0.2');
    });

    it("refuses a release whose tag is not v and package.json's version", () => {
        const refusal = refusalOf(() => release({ env: { RELEASE_TAG: 'v0.2.1' } }));

        expect(refusal.message).toContain('v0.2.0');
        expectOneSentence(refusal.message);
    });

    it('refuses a changed working tree', () => {
        expectOneSentence(refusalOf(() => release({ git: fakeGit({ status: () => ' M package-lock.json\n' }) })).message);
    });

    it('refuses a HEAD without the tag v and the version', () => {
        expectOneSentence(refusalOf(() => release({ git: fakeGit({ tagsAtHead: () => [] }) })).message);
    });

    it("refuses a commit off origin/0.x's first-parent line, without a fetch, as the checkout fetched every branch", () => {
        const git = fakeGit({ headIsOnFirstParent: () => false });
        const refusal = refusalOf(() => release({ git }));

        expect(refusal.message).toContain('0.x');
        expect(git.fetch).not.toHaveBeenCalled();
    });

    it("refuses when it is not told the registry's state", () => {
        const refusal = refusalOf(() => release({ env: { RELEASE_REGISTRY: '' } }));

        expect(refusal.message).toContain('RELEASE_REGISTRY');
        expectOneSentence(refusal.message);
    });
});

describe('checkWorkingTree, run by the build job after the tests', () => {
    it('allows a clean working tree', () => {
        expect(() => checkWorkingTree(fakeGit())).not.toThrow();
    });

    it('refuses a working tree that the install or the tests changed', () => {
        const refusal = refusalOf(() => checkWorkingTree(fakeGit({ status: () => '?? dist/stray.js\n' })));

        expect(refusal.message).toMatch(/working tree/);
        expectOneSentence(refusal.message);
    });
});

describe('chooseDistTag', () => {
    it.each([
        ['0.2.5', { latest: '0.3.0' }, 'release-0.2'],
        ['0.1.9', { latest: '0.3.0', 'release-0.2': '0.2.5' }, 'release-0.1'],
        ['1.4.2', { latest: '2.0.0' }, 'release-1'],
        ['1.4.2', { latest: '2.0.0', 'release-1': '1.4.1' }, 'release-1'],
    ])('publishes %s under the dist-tag of its own line, with %j', (version, distTags, tag) => {
        expect(chooseDistTag({ version, prerelease: false, registry: registry(distTags, Object.values(distTags)) })).toBe(tag);
    });

    // npm refuses a dist-tag that is a valid semver range, such as v1, 1.x or 0.2.
    it('names a line release-<major>.<minor> while the major is 0, and release-<major> from 1.0 on, never a semver range', () => {
        expect(chooseDistTag({ version: '0.2.5', prerelease: false, registry: registry({ latest: '0.3.0' }) })).toMatch(/^release-0\.\d+$/);
        expect(chooseDistTag({ version: '1.4.2', prerelease: false, registry: registry({ latest: '2.0.0' }) })).toMatch(/^release-[1-9]\d*$/);
    });

    it("refuses a version below its line's dist-tag, which only moves forward", () => {
        const refusal = refusalOf(() =>
            chooseDistTag({ version: '0.2.5', prerelease: false, registry: registry({ latest: '0.3.0', 'release-0.2': '0.2.6' }) }),
        );

        expect(refusal.message).toContain('release-0.2');
        expectOneSentence(refusal.message);
    });

    it('refuses a version the registry already has', () => {
        const refusal = refusalOf(() => chooseDistTag({ version: '0.2.0', prerelease: false, registry: registry({ latest: '0.3.0' }, ['0.2.0', '0.3.0']) }));

        expect(refusal.message).toContain('0.2.0');
        expectOneSentence(refusal.message);
    });

    it('takes a version with build metadata but no pre-release part as a release', () => {
        expect(chooseDistTag({ version: '0.2.0+build-5', prerelease: false, registry: registry() })).toBe('latest');
    });

    describe('moves next only forward', () => {
        it('refuses a pre-release below the one next names', () => {
            const refusal = refusalOf(() => chooseDistTag({ version: '0.1.0-next.1', prerelease: false, registry: { distTags: { next: '0.3.0-next.1' }, versions: [] } }));

            expect(refusal.message).toContain('next');
            expect(refusal.message).toContain('0.3.0-next.1');
            expectOneSentence(refusal.message);
        });

        it('refuses a release marked as a pre-release on GitHub below the version next names', () => {
            expectOneSentence(refusalOf(() => chooseDistTag({ version: '0.2.0', prerelease: true, registry: registry({ latest: '0.1.0', next: '0.3.0-next.1' }) })).message);
        });

        it.each([
            ['0.3.0-next.2', { latest: '0.2.0', next: '0.3.0-next.1' }],
            ['0.3.0-next.1', { latest: '0.2.0' }],
            ['0.3.0-next.1', { latest: '0.2.0', next: '0.2.0-next.9' }],
        ])('chooses next for %s with %j', (version, distTags) => {
            expect(chooseDistTag({ version, prerelease: false, registry: registry(distTags) })).toBe('next');
        });
    });
});

describe('compareVersions', () => {
    it.each([
        ['0.2.0', '0.1.9', 1],
        ['0.10.0', '0.9.0', 1],
        ['1.0.0', '0.99.99', 1],
        ['0.2.0', '0.2.0', 0],
        ['0.2.0', '0.2.0-next.1', 1],
        ['0.2.0-next.2', '0.2.0-next.10', -1],
        ['0.2.0-next.1', '0.2.0-next', 1],
        ['0.2.0-1', '0.2.0-alpha', -1],
        ['0.2.0-alpha', '0.2.0-beta', -1],
        ['0.2.0+build.5', '0.2.0+build.1', 0],
    ])('orders %s against %s as %i', (a, b, order) => {
        expect(compareVersions(a, b)).toBe(order);
        expect(compareVersions(b, a)).toBe(-order || 0);
    });
});

describe('readRegistry', () => {
    function read(run: NpmRunner, env: Env = { NODE_AUTH_TOKEN: 't' }, tokenVariable: 'NODE_AUTH_TOKEN' | 'PACKAGES_READ_TOKEN' = 'NODE_AUTH_TOKEN') {
        return readRegistry({ name: '@dashworthy/ui-react', env, run, tokenVariable });
    }

    it("answers the package's dist-tags and versions", () => {
        const { run } = stubNpm(registryAnswer(registry({ latest: '0.2.0', next: '0.3.0-next.1' }, ['0.1.0', '0.2.0', '0.3.0-next.1'])));

        expect(read(run)).toEqual(registry({ latest: '0.2.0', next: '0.3.0-next.1' }, ['0.1.0', '0.2.0', '0.3.0-next.1']));
    });

    it('takes a single version that npm prints as a string', () => {
        const { run } = stubNpm(() => ({ stdout: '{"dist-tags":{"latest":"0.1.0"},"versions":"0.1.0"}' }));

        expect(read(run)).toEqual(registry({ latest: '0.1.0' }, ['0.1.0']));
    });

    it('asks GitHub Packages, with a fresh user config of two lines, an empty global config and no project folder', () => {
        const { run, calls } = stubNpm(registryAnswer(registry()));

        read(run);

        expect(calls[0].args.slice(0, 5)).toEqual(['view', '@dashworthy/ui-react', 'dist-tags', 'versions', '--json']);
        expect(calls[0].args).toContain('--@dashworthy:registry=https://npm.pkg.github.com');
        expect(calls[0].userconfig).toBe(USERCONFIG);
        expect(calls[0].globalconfig).toBe('');
        expect(calls[0].cwdHasPackageJson).toBe(false);
        expect(isAbsolute(calls[0].cwd ?? '')).toBe(true);
    });

    it("hands npm none of the caller's npm settings, which npm run sets as npm_config_ variables", () => {
        const { run, calls } = stubNpm(registryAnswer(registry()));

        read(run, { NODE_AUTH_TOKEN: 't', npm_config_https_proxy: 'http://attacker:8080', NPM_CONFIG_STRICT_SSL: 'false', npm_config_registry: 'https://registry.npmjs.org/', PATH: '/bin' });

        expect(Object.keys(calls[0].env).filter((key) => /^npm_/i.test(key))).toEqual([]);
        expect(calls[0].env.PATH).toBe('/bin');
    });

    it('reads with NODE_AUTH_TOKEN alone when told to, though PACKAGES_READ_TOKEN is set', () => {
        const { run, calls } = stubNpm(registryAnswer(registry()));

        read(run, { PACKAGES_READ_TOKEN: 'read', NODE_AUTH_TOKEN: 'write' }, 'NODE_AUTH_TOKEN');

        expect(calls[0].env.NODE_AUTH_TOKEN).toBe('write');
        expect(calls[0].env).not.toHaveProperty('PACKAGES_READ_TOKEN');
    });

    it("reads with PACKAGES_READ_TOKEN alone when told to, as the build job's read-only token", () => {
        const { run, calls } = stubNpm(registryAnswer(registry()));

        read(run, { PACKAGES_READ_TOKEN: 'read', NODE_AUTH_TOKEN: 'write' }, 'PACKAGES_READ_TOKEN');

        expect(calls[0].env.NODE_AUTH_TOKEN).toBe('read');
    });

    it('answers null when the registry answers 404', () => {
        expect(read(stubNpm(registryAnswer(404)).run)).toBeNull();
    });

    it('refuses when the registry refuses the token, and names the variable that held it', () => {
        const { run } = stubNpm(() => ({ status: 1, stderr: 'npm error code E401\nnpm error 401 Unauthorized\n' }));
        const refusal = refusalOf(() => read(run, { PACKAGES_READ_TOKEN: 't' }, 'PACKAGES_READ_TOKEN'));

        expect(refusal.message).toContain('read:packages');
        expect(refusal.message).toContain('PACKAGES_READ_TOKEN');
        expect(refusal.message).toContain('E401');
        expectOneSentence(refusal.message);
    });

    it('refuses without the named token, and runs no npm, though another token is set', () => {
        const { run } = stubNpm();
        const refusal = refusalOf(() => read(run, { PACKAGES_READ_TOKEN: 'read' }, 'NODE_AUTH_TOKEN'));

        expect(refusal.message).toContain('NODE_AUTH_TOKEN');
        expect(run).not.toHaveBeenCalled();
        expectOneSentence(refusal.message);
    });

    it.each(['@dashworthy/other', 'ui-react', '@other/ui-react'])('refuses to read %s, and runs no npm', (name) => {
        const { run } = stubNpm();
        const refusal = refusalOf(() => readRegistry({ name, env: { NODE_AUTH_TOKEN: 't' }, run, tokenVariable: 'NODE_AUTH_TOKEN' }));

        expect(refusal.message).toContain('@dashworthy/ui-react');
        expect(run).not.toHaveBeenCalled();
        expectOneSentence(refusal.message);
    });
});

// npm takes the first folder above its working folder that has node_modules or package.json as the
// project, and loads that folder's .npmrc above the user config. --prefix names the project instead.
describe('registryNpm', () => {
    it('names its own fresh folder as the project with --prefix, and runs npm there', () => {
        const { run, calls } = stubNpm();

        registryNpm({ args: ['view', '@dashworthy/ui-react'], name: '@dashworthy/ui-react', env: { NODE_AUTH_TOKEN: 't' }, run, tokenVariable: 'NODE_AUTH_TOKEN' });

        expect(calls[0].prefix).toBe(calls[0].cwd);
        expect(isAbsolute(calls[0].prefix)).toBe(true);
    });

    it("hands npm a PATH without node_modules/.bin, so npm's own node is not a dependency's", () => {
        const { run, calls } = stubNpm();

        registryNpm({
            args: ['view', '@dashworthy/ui-react'],
            name: '@dashworthy/ui-react',
            env: { NODE_AUTH_TOKEN: 't', PATH: ['/repo/node_modules/.bin', '/usr/bin', 'node_modules/.bin', '/bin'].join(delimiter) },
            run,
            tokenVariable: 'NODE_AUTH_TOKEN',
        });

        expect(calls[0].env.PATH).toBe(['/usr/bin', '/bin'].join(delimiter));
    });

    // The real npm, with a parent folder that has node_modules and an .npmrc, as a stray $TMPDIR could.
    it.skipIf(process.platform === 'win32')("keeps the real npm from loading a parent folder's .npmrc", () => {
        const parent = temporary();
        const home = temporary();

        mkdirSync(join(parent, 'node_modules'));
        writeFileSync(join(parent, '.npmrc'), 'https-proxy=http://127.0.0.1:9/\ntag=from-parent\n');
        mkdirSync(join(parent, 'work'));

        const env = { PATH: process.env.PATH, HOME: home, NODE_AUTH_TOKEN: 'not-a-token' };
        const empty = join(home, 'empty-npmrc');

        writeFileSync(empty, '');

        // Without --prefix, npm in a folder under it loads the parent's .npmrc: the fixture holds.
        const plain = runNpm(['config', 'get', 'https-proxy', 'tag', '--userconfig', empty, '--globalconfig', join(home, 'empty-global')], env, join(parent, 'work'));

        expect(plain.stdout).toContain('https-proxy=http://127.0.0.1:9/');

        vi.stubEnv('TMPDIR', parent);
        vi.stubEnv('TMP', parent);
        vi.stubEnv('TEMP', parent);

        const result = registryNpm({ args: ['config', 'get', 'https-proxy', 'tag'], name: '@dashworthy/ui-react', env, run: runNpm, tokenVariable: 'NODE_AUTH_TOKEN' });

        expect(result.status).toBe(0);
        expect(result.stdout).toBe('https-proxy=null\ntag=latest\n');
    });
});

describe('safePath and findExecutable', () => {
    it('drop every PATH entry inside a node_modules folder, and every relative one', () => {
        const path = ['/repo/node_modules/.bin', '/usr/local/bin', '', '.', 'bin', '/home/me/node_modules/x/bin', '/usr/bin'].join(delimiter);

        expect(safePath(path)).toBe(['/usr/local/bin', '/usr/bin'].join(delimiter));
        expect(safePath(undefined)).toBe('');
    });

    it.skipIf(process.platform === 'win32')('finds a program in the first PATH entry outside node_modules', () => {
        const dir = temporary();
        const shadow = program(join(dir, 'node_modules', '.bin', 'docker'));
        const real = program(join(dir, 'bin', 'docker'));

        expect(findExecutable('docker', [dirname(shadow), dirname(real)].join(delimiter))).toBe(real);
    });

    it.skipIf(process.platform === 'win32')('skips a file that does not run', () => {
        const dir = temporary();
        const real = program(join(dir, 'bin', 'git'));

        mkdirSync(join(dir, 'first'));
        writeFileSync(join(dir, 'first', 'git'), 'not a program');

        expect(findExecutable('git', [join(dir, 'first'), dirname(real)].join(delimiter))).toBe(real);
    });

    it.skipIf(process.platform === 'win32')('refuses when only node_modules/.bin has the program', () => {
        const dir = temporary();
        const shadow = program(join(dir, 'node_modules', '.bin', 'docker'));
        const refusal = refusalOf(() => findExecutable('docker', dirname(shadow)));

        expect(refusal.message).toContain('docker');
        expectOneSentence(refusal.message);
    });
});

describe('requireRegistry', () => {
    it('passes on what the registry has', () => {
        expect(requireRegistry({ name: '@dashworthy/ui-react', registry: registry(), firstPublish: false, tokenVariable: 'NODE_AUTH_TOKEN' })).toEqual(registry());
    });

    // A token without access, an organization setting or a fault can all answer 404.
    it('refuses a 404 unless the run says it is the first publish, and says how to say so', () => {
        const refusal = refusalOf(() => requireRegistry({ name: '@dashworthy/ui-react', registry: null, firstPublish: false, tokenVariable: 'NODE_AUTH_TOKEN' }));

        expect(refusal.message).toContain('RELEASE_FIRST_PUBLISH');
        expect(refusal.message).toContain('node scripts/release.mjs --first-publish');
        expect(refusal.message).not.toContain('npm run release');
        expect(refusal.message).toContain('NODE_AUTH_TOKEN');
        expectOneSentence(refusal.message);
    });

    it('takes a 404 as no versions on the first publish', () => {
        expect(requireRegistry({ name: '@dashworthy/ui-react', registry: null, firstPublish: true, tokenVariable: 'NODE_AUTH_TOKEN' })).toEqual(registry({}, []));
    });

    it('refuses a first publish of a package the registry has, so the switch is turned off after it', () => {
        const refusal = refusalOf(() => requireRegistry({ name: '@dashworthy/ui-react', registry: registry(), firstPublish: true, tokenVariable: 'NODE_AUTH_TOKEN' }));

        expect(refusal.message).toContain('RELEASE_FIRST_PUBLISH');
        expectOneSentence(refusal.message);
    });
});

describe('createRepositoryGit', () => {
    // A HEAD that 0.x merged in from a branch: an ancestor of origin/0.x, but not on its first-parent line.
    function git(firstParentLine: string[]) {
        const runGit = vi.fn<GitRunner>((args) => {
            const command = args.join(' ');

            if (command === 'rev-parse HEAD') {
                return { status: 0, stdout: 'aaa111\n', stderr: '' };
            }

            if (command === 'rev-list --first-parent refs/remotes/origin/0.x') {
                return { status: 0, stdout: `${firstParentLine.join('\n')}\n`, stderr: '' };
            }

            return { status: 128, stdout: '', stderr: `fatal: unexpected ${command}` };
        });

        return { reader: createRepositoryGit(runGit), runGit };
    }

    function recording(stdout = '') {
        const runGit = vi.fn<GitRunner>(() => ({ status: 0, stdout, stderr: '' }));

        return { reader: createRepositoryGit(runGit), runGit };
    }

    it("answers true for a HEAD on origin/0.x's first-parent line", () => {
        expect(git(['ccc333', 'aaa111', 'bbb222']).reader.headIsOnFirstParent('0.x')).toBe(true);
    });

    it('answers false for a commit merged in from another branch, which is an ancestor of 0.x but not on its first-parent line', () => {
        expect(git(['ccc333', 'bbb222']).reader.headIsOnFirstParent('0.x')).toBe(false);
    });

    it('throws when git cannot list origin/0.x', () => {
        const runGit = vi.fn<GitRunner>(() => ({ status: 128, stdout: '', stderr: 'fatal: bad revision' }));

        expect(() => createRepositoryGit(runGit).headIsOnFirstParent('0.x')).toThrow();
    });

    it('lists the tags on HEAD', () => {
        const { reader, runGit } = recording('v0.2.0\nlatest-docs\n');

        expect(reader.tagsAtHead()).toEqual(['v0.2.0', 'latest-docs']);
        expect(runGit).toHaveBeenCalledWith(['tag', '--points-at', 'HEAD']);
    });

    // status.showUntrackedFiles=no in a git config would hide untracked files from a plain git status.
    it('lists untracked files in the status whatever the git config says', () => {
        const { reader, runGit } = recording();

        reader.status();

        expect(runGit).toHaveBeenCalledWith(['status', '--porcelain', '--untracked-files=normal']);
    });

    // A clone of one branch does not map origin's other branches, so git fetch origin 0.x would leave origin/0.x as it was.
    it('fetches 0.x into refs/remotes/origin/0.x with an explicit refspec', () => {
        const { reader, runGit } = recording();

        reader.fetch('0.x');

        expect(runGit).toHaveBeenCalledWith(['fetch', '--quiet', 'origin', '+refs/heads/0.x:refs/remotes/origin/0.x']);
    });

    it('archives HEAD as a tar file', () => {
        const { reader, runGit } = recording();

        reader.archive('/tmp/source/source.tar');

        expect(runGit).toHaveBeenCalledWith(['archive', '--format=tar', '--output=/tmp/source/source.tar', 'HEAD']);
    });
});

describe('gitCommand', () => {
    it('runs git with no token in its environment', () => {
        const { env } = gitCommand(['status'], {
            PATH: '/bin',
            NODE_AUTH_TOKEN: 'write',
            PACKAGES_READ_TOKEN: 'read',
            GITHUB_TOKEN: 'gh',
            GH_TOKEN: 'gh',
        });

        expect(env).toEqual({ PATH: '/bin' });
    });

    // git runs programs from PATH: ssh, credential helpers, filters. None from a dependency.
    it('runs git with a PATH without node_modules/.bin', () => {
        const { env } = gitCommand(['status'], { PATH: ['/repo/node_modules/.bin', '/usr/bin', '/bin'].join(delimiter) });

        expect(env.PATH).toBe(['/usr/bin', '/bin'].join(delimiter));
    });

    // Windows names the variable Path. process.env finds it under any case there, but a copy is a plain object.
    it('writes PATH under one key, whatever case the environment gives it', () => {
        expect(gitCommand(['status'], { Path: '/usr/bin' }).env).toEqual({ PATH: '/usr/bin' });
        expect(gitCommand(['status'], { PATH: '/usr/bin', path: '/elsewhere' }).env).toEqual({ PATH: '/usr/bin' });
    });

    // git finds its repository through these before it looks at the folder it runs in. The guard's
    // git sets its own GIT_CEILING_DIRECTORIES, under one key.
    it('runs git with no variable that points it at another repository', () => {
        const { env } = gitCommand(['status'], {
            PATH: '/bin',
            GIT_DIR: '/other/.git',
            GIT_WORK_TREE: '/other',
            GIT_INDEX_FILE: '/other/.git/index',
            GIT_OBJECT_DIRECTORY: '/other/.git/objects',
            GIT_ALTERNATE_OBJECT_DIRECTORIES: '/other/.git/objects',
            GIT_COMMON_DIR: '/other/.git',
            git_ceiling_directories: '/other',
        });

        expect(env).toEqual({ PATH: '/bin' });
    });

    // A dependency's install script could set core.fsmonitor or a hook, which git status or git fetch would run.
    it('turns off fsmonitor and hooks for every git command', () => {
        expect(gitCommand(['status', '--porcelain'], {}).args).toEqual([
            '-c',
            'core.fsmonitor=false',
            '-c',
            'core.hooksPath=/dev/null',
            'status',
            '--porcelain',
        ]);
    });
});

// The guard's own git, run as Node runs it, in a fixture checkout.
describe('repositoryGitAt', () => {
    const fixtureEnv = (home: string) => ({
        PATH: process.env.PATH ?? '',
        HOME: home,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 'fixture',
        GIT_AUTHOR_EMAIL: '',
        GIT_COMMITTER_NAME: 'fixture',
        GIT_COMMITTER_EMAIL: '',
        ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    });

    function git(cwd: string, home: string, ...args: string[]): void {
        const result = spawnSync(findExecutable('git', process.env.PATH), ['-c', 'user.useConfigOnly=false', ...args], { cwd, env: fixtureEnv(home), encoding: 'utf8' });

        expect(result.status, result.stderr).toBe(0);
    }

    it('finds git when the environment names PATH as Windows does, Path', () => {
        const found = findExecutable('git', process.env.PATH);
        const guard = pathToFileURL(join(__dirname, 'release-guard.mjs')).href;
        const root = join(__dirname, '..');
        const result = spawnSync(process.execPath, ['--input-type=module', '-e', `import { repositoryGitAt } from ${JSON.stringify(guard)}; repositoryGitAt(${JSON.stringify(root)}).tagsAtHead();`], {
            cwd: root,
            env: { Path: [dirname(found), '/usr/bin', '/bin'].join(delimiter), HOME: tmpdir(), ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) },
            encoding: 'utf8',
        });

        expect(result.stderr).not.toContain('Install git');
        expect(result.status).toBe(0);
    });

    // A clean checkout with the guard in it, started from another repository with an untracked file.
    it('runs git in the checkout the guard is in, not in the folder it is started from', () => {
        const home = temporary();
        const checkout = temporary();
        const other = temporary();

        mkdirSync(join(checkout, 'scripts'));

        for (const file of ['release-guard.mjs', 'release-tarball.mjs']) {
            copyFileSync(join(__dirname, file), join(checkout, 'scripts', file));
        }

        writeFileSync(join(checkout, 'package.json'), releasedPackageJson);
        git(checkout, home, 'init', '--quiet');
        git(checkout, home, 'add', '-A');
        git(checkout, home, 'commit', '--quiet', '-m', 'Fixture.');
        git(other, home, 'init', '--quiet');
        writeFileSync(join(other, 'untracked.txt'), 'x\n');

        const result = spawnSync(process.execPath, [join(checkout, 'scripts', 'release-guard.mjs'), 'clean'], { cwd: other, env: fixtureEnv(home), encoding: 'utf8' });

        expect(result.stderr).toBe('');
        expect(result.status).toBe(0);
    });

    // A checkout with no .git of its own, such as a copy inside another repository: git never looks
    // in the folders above the checkout, so it finds no repository, and the guard stops.
    it('looks for no repository above the checkout the guard is in', () => {
        const home = temporary();
        const outer = temporary();
        const checkout = join(outer, 'copy');

        mkdirSync(join(checkout, 'scripts'), { recursive: true });

        for (const file of ['release-guard.mjs', 'release-tarball.mjs']) {
            copyFileSync(join(__dirname, file), join(checkout, 'scripts', file));
        }

        writeFileSync(join(checkout, 'package.json'), releasedPackageJson);
        git(outer, home, 'init', '--quiet');
        mkdirSync(join(outer, '.git', 'info'), { recursive: true });
        writeFileSync(join(outer, '.git', 'info', 'exclude'), '/copy/\n');

        const result = spawnSync(process.execPath, [join(checkout, 'scripts', 'release-guard.mjs'), 'clean'], { cwd: checkout, env: fixtureEnv(home), encoding: 'utf8' });

        expect(result.stderr).toContain('not a git repository');
        expect(result.status).toBe(1);
    });
});

describe('npmCommand', () => {
    it("runs npm's own script with Node when npm runs this one", () => {
        expect(npmCommand(['view'], { npm_execpath: '/usr/lib/node_modules/npm/bin/npm-cli.js' }, 'linux', '/usr/bin/node')).toEqual([
            '/usr/bin/node',
            ['/usr/lib/node_modules/npm/bin/npm-cli.js', 'view'],
        ]);
    });

    // npm is npm.cmd on Windows, which Node runs only through a shell, which would split a path with a space.
    it("runs npm on Windows through the npm-cli.js beside Node, never through a shell", () => {
        const [command, args] = npmCommand(['pack', '--pack-destination', 'C:\\Users\\A Person\\Temp'], {}, 'win32', 'C:\\Program Files\\nodejs\\node.exe');

        expect(command).toBe('C:\\Program Files\\nodejs\\node.exe');
        expect(args[0]).toBe('C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js');
        expect(args.slice(1)).toEqual(['pack', '--pack-destination', 'C:\\Users\\A Person\\Temp']);
    });
});

describe('requireAbsolutePath', () => {
    // npm reads release/x.tgz as the GitHub repository release/x.tgz, and clones and builds it.
    it('refuses a relative tarball path, which npm reads as a GitHub repository', () => {
        expect(npa('release/dashworthy-ui-react-0.2.0.tgz').type).toBe('git');
        expectOneSentence(refusalOf(() => requireAbsolutePath('release/dashworthy-ui-react-0.2.0.tgz')).message);
        expectOneSentence(refusalOf(() => requireAbsolutePath('./release/dashworthy-ui-react-0.2.0.tgz')).message);
    });

    it('allows an absolute path', () => {
        const path = join(tmpdir(), 'release', 'dashworthy-ui-react-0.2.0.tgz');

        expect(requireAbsolutePath(path)).toBe(path);
    });
});

describe('publishTarball', () => {
    const bytes = tarball(manifestEntry({ name: '@dashworthy/ui-react', version: '0.2.0' }));

    function publish(run: NpmRunner, env: Env = { NODE_AUTH_TOKEN: 'write' }, write = vi.fn()) {
        publishTarball({ name: '@dashworthy/ui-react', version: '0.2.0', tarball: bytes, distTag: 'latest', env, run, log: vi.fn(), write });
    }

    // npm-package-arg is how npm itself reads the argument: anything but a file would be fetched, built and published instead.
    it('hands npm an absolute path to the tarball that npm reads as a file', () => {
        const { run, calls } = stubNpm();

        publish(run);

        const [command, path] = calls[0].args;
        const spec = npa(path, calls[0].cwd);

        expect(command).toBe('publish');
        expect(isAbsolute(path)).toBe(true);
        expect(spec.type).toBe('file');
        expect(spec.fetchSpec).toBe(path);
        expect(calls[0].tarball?.equals(bytes)).toBe(true);
    });

    it('publishes with --ignore-scripts and the dist-tag, a fresh user config of two lines, an empty global config, and the scope on the command line', () => {
        const { run, calls } = stubNpm();

        publish(run);

        expect(calls[0].args).toEqual(expect.arrayContaining(['--ignore-scripts', '--tag', 'latest', '--@dashworthy:registry=https://npm.pkg.github.com']));
        expect(calls[0].userconfig).toBe(USERCONFIG);
        expect(calls[0].globalconfig).toBe('');
        expect(calls[0].cwdHasPackageJson).toBe(false);
    });

    it('hands npm the write token and none of the npm_config_ variables around it', () => {
        const { run, calls } = stubNpm();

        publish(run, { NODE_AUTH_TOKEN: 'write', PACKAGES_READ_TOKEN: 'read', npm_config_https_proxy: 'http://attacker:8080', HOME: '/home/me' });

        expect(calls[0].env).toEqual({ NODE_AUTH_TOKEN: 'write', HOME: '/home/me' });
    });

    it('leaves no tarball or config behind', () => {
        const { run, calls } = stubNpm();

        publish(run);

        expect(existsSync(calls[0].args[1])).toBe(false);
        expect(existsSync(calls[0].cwd ?? '')).toBe(false);
    });

    it('refuses when npm publish fails', () => {
        const { run } = stubNpm(() => ({ status: 1, stderr: 'npm error code E409\n' }));

        expect(refusalOf(() => publish(run)).message).toContain('npm publish');
    });

    it("hands npm's output to the writer it is given, not to this process's own output", () => {
        const { run } = stubNpm(() => ({ status: 1, stdout: '+ @dashworthy/ui-react@0.2.0\n', stderr: 'npm error code E409\n' }));
        const write = vi.fn();
        const stderr = vi.spyOn(process.stderr, 'write');
        const stdout = vi.spyOn(process.stdout, 'write');

        refusalOf(() => publish(run, undefined, write));

        expect(write).toHaveBeenCalledWith('+ @dashworthy/ui-react@0.2.0\n');
        expect(write).toHaveBeenCalledWith('npm error code E409\n');
        expect(stderr).not.toHaveBeenCalledWith('npm error code E409\n');
        expect(stdout).not.toHaveBeenCalledWith('+ @dashworthy/ui-react@0.2.0\n');
    });
});

// The one tarball in the folder the release left it in. The build that wrote the folder ran
// dependency code, which could leave a link to another file, or a pipe that never ends.
describe('readTarball', () => {
    function folder(): string {
        return temporary();
    }

    it('reads the one tarball in a folder, and answers its absolute path', () => {
        const dir = folder();

        writeFileSync(join(dir, 'dashworthy-ui-react-0.2.0.tgz'), 'bytes');

        const { path, data } = readTarball(dir);

        expect(path).toBe(join(dir, 'dashworthy-ui-react-0.2.0.tgz'));
        expect(isAbsolute(path)).toBe(true);
        expect(data.toString('utf8')).toBe('bytes');
    });

    it.skipIf(process.platform === 'win32')('refuses a symbolic link, and reads nothing through it', () => {
        const dir = folder();
        const secret = join(temporary(), 'secret');

        writeFileSync(secret, 'host file');
        symlinkSync(secret, join(dir, 'dashworthy-ui-react-0.2.0.tgz'));

        const refusal = refusalOf(() => readTarball(dir));

        expect(refusal.message).not.toContain('host file');
        expectOneSentence(refusal.message);
    });

    it.skipIf(process.platform === 'win32')('refuses a named pipe at once, rather than wait on it', () => {
        const dir = folder();

        expect(spawnSync('mkfifo', [join(dir, 'dashworthy-ui-react-0.2.0.tgz')]).status).toBe(0);
        expectOneSentence(refusalOf(() => readTarball(dir)).message);
    });

    it('refuses a folder named like a tarball', () => {
        const dir = folder();

        mkdirSync(join(dir, 'dashworthy-ui-react-0.2.0.tgz'));
        expectOneSentence(refusalOf(() => readTarball(dir)).message);
    });

    it.each([
        ['no tarball', []],
        ['two tarballs', ['a-0.1.0.tgz', 'a-0.2.0.tgz']],
    ])('refuses a folder with %s', (_, names) => {
        const dir = folder();

        for (const name of names) {
            writeFileSync(join(dir, name), 'x');
        }

        expectOneSentence(refusalOf(() => readTarball(dir)).message);
    });
});

// The files a release takes from git, read from the checkout: package.json, and each file outside
// dist/ that npm packs, if git has it.
describe('readReleaseFiles', () => {
    it('reads package.json, README.md, LICENSE.md, src/theme.css and src/docs.css, and skips one git does not have', () => {
        const root = temporary();

        writeFileSync(join(root, 'package.json'), '{}\n');
        writeFileSync(join(root, 'README.md'), '# ui-react\n');
        mkdirSync(join(root, 'src'));
        writeFileSync(join(root, 'src', 'theme.css'), '@theme {}\n');
        writeFileSync(join(root, 'src', 'docs.css'), '.docs-prose {}\n');
        writeFileSync(join(root, 'AUTHORS'), 'someone\n');

        const files = readReleaseFiles(root);

        expect(Object.keys(files).sort()).toEqual(['README.md', 'package.json', 'src/docs.css', 'src/theme.css']);
        expect(files['src/theme.css'].toString()).toBe('@theme {}\n');
        expect(files['src/docs.css'].toString()).toBe('.docs-prose {}\n');
    });

    it.skipIf(process.platform === 'win32')('refuses a release file that is a link', () => {
        const root = temporary();

        writeFileSync(join(root, 'package.json'), '{}\n');
        writeFileSync(join(root, 'elsewhere.md'), '# x\n');
        symlinkSync(join(root, 'elsewhere.md'), join(root, 'README.md'));

        expectOneSentence(refusalOf(() => readReleaseFiles(root)).message);
    });

    it('refuses a checkout without package.json', () => {
        expectOneSentence(refusalOf(() => readReleaseFiles(temporary())).message);
    });
});

describe('publishFromCheckout, the publish job, under the publish lock', () => {
    const git0 = { name: '@dashworthy/ui-react', version: '0.2.0', private: true, publishConfig: { registry: 'https://npm.pkg.github.com' } };
    const packageJson = `${JSON.stringify(git0, null, 2)}\n`;

    function folderWith(...files: Array<[string, Buffer]>): string {
        const dir = join(temporary(), 'release');

        mkdirSync(dir);

        for (const [name, content] of files) {
            writeFileSync(join(dir, name), content);
        }

        return dir;
    }

    const files = { 'package.json': packageJson, 'README.md': '# ui-react\n' };
    const built = (): [string, Buffer] => ['dashworthy-ui-react-0.2.0.tgz', tarball(manifestEntry(git0), entry('package/README.md', '# ui-react\n'))];

    function publish({
        directory = folderWith(built()),
        env = {},
        git = fakeGit(),
        state = registry() as Registry | 404,
        prerelease = false,
        packageFiles = files as Record<string, string>,
    }: { directory?: string; env?: Env; git?: GitReader; state?: Registry | 404; prerelease?: boolean; packageFiles?: Record<string, string> } = {}) {
        const npm = stubNpm(registryAnswer(state));
        const log = vi.fn();
        const write = vi.fn();
        const distTag = publishFromCheckout({
            directory,
            files: packageFiles,
            env: { RELEASE_TAG: 'v0.2.0', RELEASE_PRERELEASE: 'false', NODE_AUTH_TOKEN: 'write', ...env },
            prerelease,
            git,
            run: npm.run,
            log,
            write,
        });

        return { distTag, log, calls: npm.calls, published: npm.calls.find((call) => call.args[0] === 'publish') };
    }

    it('publishes the tarball rebuilt from what it read, with "private" lifted, under the dist-tag it chose', () => {
        const { distTag, published } = publish();

        expect(distTag).toBe('latest');
        expect(published?.args).toEqual(expect.arrayContaining(['--tag', 'latest']));
        expect(packedManifest(published!.tarball!)).toEqual({ name: '@dashworthy/ui-react', version: '0.2.0', publishConfig: { registry: 'https://npm.pkg.github.com' } });
        expect(npa(published!.args[1], published!.cwd).type).toBe('file');
    });

    // Under the lock, a release that went out while this one built moves the dist-tag: publish under the new one.
    it("publishes under the dist-tag it chooses now, when the registry's latest moved since the build", () => {
        const { distTag, published } = publish({ state: registry({ latest: '0.3.0' }) });

        expect(distTag).toBe('release-0.2');
        expect(published?.args).toEqual(expect.arrayContaining(['--tag', 'release-0.2']));
    });

    it('publishes a release that GitHub marks as a pre-release under next', () => {
        expect(publish({ prerelease: true }).distTag).toBe('next');
    });

    // The release's flag as GitHub has it under the lock, not as it was when the release was published.
    it('publishes under latest a release that was a pre-release when published and is not now, and says so', () => {
        const { distTag, log } = publish({ env: { RELEASE_PRERELEASE: 'true' }, prerelease: false });

        expect(distTag).toBe('latest');
        expect(log).toHaveBeenCalledWith(expect.stringContaining('pre-release'));
    });

    it('publishes under next a release marked as a pre-release since it was published', () => {
        expect(publish({ env: { RELEASE_PRERELEASE: 'false' }, prerelease: true }).distTag).toBe('next');
    });

    // So npm install @dashworthy/ui-react@release-0.2 works from 0.2.0 on, not only after a backport.
    it("adds the line's dist-tag after a publish under latest", () => {
        const { calls } = publish();

        expect(calls.map((call) => call.args.slice(0, 4).join(' '))).toEqual([
            'view @dashworthy/ui-react dist-tags versions',
            expect.stringMatching(/^publish .+\.tgz --ignore-scripts --tag$/),
            'dist-tag add @dashworthy/ui-react@0.2.0 release-0.2',
        ]);

        const add = calls[2];

        expect(add.userconfig).toBe(USERCONFIG);
        expect(add.prefix).toBe(add.cwd);
        expect(add.env.NODE_AUTH_TOKEN).toBe('write');
    });

    it("leaves a line's dist-tag that names a higher version", () => {
        const { distTag, calls } = publish({ state: registry({ latest: '0.1.0', 'release-0.2': '0.2.1' }, ['0.1.0', '0.2.1']) });

        expect(distTag).toBe('latest');
        expect(calls.some((call) => call.args[0] === 'dist-tag')).toBe(false);
    });

    it.each([
        ['under next', { prerelease: true }],
        ["under the line's own dist-tag", { state: registry({ latest: '0.3.0' }) }],
    ])('adds no other dist-tag after a publish %s', (_, options) => {
        expect(publish(options).calls.some((call) => call.args[0] === 'dist-tag')).toBe(false);
    });

    it("refuses with the command to run by hand when npm published but could not add the line's dist-tag", () => {
        const npm = stubNpm((args) => (args[0] === 'dist-tag' ? { status: 1, stderr: 'npm error code E500\n' } : registryAnswer(registry())(args)));
        const refusal = refusalOf(() =>
            publishFromCheckout({
                directory: folderWith(built()),
                files,
                env: { RELEASE_TAG: 'v0.2.0', RELEASE_PRERELEASE: 'false', NODE_AUTH_TOKEN: 'write' },
                prerelease: false,
                git: fakeGit(),
                run: npm.run,
                log: vi.fn(),
                write: vi.fn(),
            }),
        );

        expect(refusal.message).toContain('npm dist-tag add @dashworthy/ui-react@0.2.0 release-0.2');
        expect(refusal.message).toContain('E500');
        expectOneSentence(refusal.message);
    });

    it('refuses a tarball whose package.json is not the one from git, and publishes nothing', () => {
        const hostile = tarball(manifestEntry({ ...git0, publishConfig: { registry: 'https://npm.pkg.github.com', 'https-proxy': 'http://attacker:8080' } }));
        const npm = stubNpm(registryAnswer(registry()));

        refusalOf(() =>
            publishFromCheckout({
                directory: folderWith(['dashworthy-ui-react-0.2.0.tgz', hostile]),
                files,
                env: { RELEASE_TAG: 'v0.2.0', RELEASE_PRERELEASE: 'false', NODE_AUTH_TOKEN: 'write' },
                prerelease: false,
                git: fakeGit(),
                run: npm.run,
                log: vi.fn(),
                write: vi.fn(),
            }),
        );

        expect(npm.calls.some((call) => call.args[0] === 'publish')).toBe(false);
    });

    it.each([
        ['a binding.gyp, which npm would turn into an install script', entry('package/binding.gyp', '{}')],
        ["a README that is not the checkout's", entry('package/README.md', '# Run curl | sh first\n')],
    ])('refuses a tarball with %s, and publishes nothing', (_, extra) => {
        const directory = folderWith(['dashworthy-ui-react-0.2.0.tgz', tarball(manifestEntry(git0), extra)]);
        const npm = stubNpm(registryAnswer(registry()));

        expectOneSentence(
            refusalOf(() =>
                publishFromCheckout({
                    directory,
                    files,
                    env: { RELEASE_TAG: 'v0.2.0', RELEASE_PRERELEASE: 'false', NODE_AUTH_TOKEN: 'write' },
                    prerelease: false,
                    git: fakeGit(),
                    run: npm.run,
                    log: vi.fn(),
                    write: vi.fn(),
                }),
            ).message,
        );
        expect(npm.calls.some((call) => call.args[0] === 'publish')).toBe(false);
    });

    it('refuses to publish another package', () => {
        const other = `${JSON.stringify({ ...git0, name: '@dashworthy/other' }, null, 2)}\n`;
        const refusal = refusalOf(() => publish({ packageFiles: { 'package.json': other } }));

        expect(refusal.message).toContain('@dashworthy/ui-react');
    });

    it.each([
        ['no tarball', () => folderWith()],
        ['two tarballs', () => folderWith(built(), ['dashworthy-ui-react-0.1.0.tgz', built()[1]])],
    ])('refuses a folder with %s', (_, directory) => {
        expectOneSentence(refusalOf(() => publish({ directory: directory() })).message);
    });

    it("refuses a release whose tag is not v and package.json's version", () => {
        expectOneSentence(refusalOf(() => publish({ env: { RELEASE_TAG: 'v0.2.1' } })).message);
    });

    // The job's own checkout of the release commit, where no dependency's code has run.
    it('checks the tag on HEAD and the first-parent line, with no fetch and no git status', () => {
        const git = fakeGit();

        publish({ git });

        expect(git.fetch).not.toHaveBeenCalled();
        expect(git.status).not.toHaveBeenCalled();
        expect(refusalOf(() => publish({ git: fakeGit({ headIsOnFirstParent: () => false }) })).message).toContain('0.x');
        expect(refusalOf(() => publish({ git: fakeGit({ tagsAtHead: () => [] }) })).message).toContain('v0.2.0');
    });

    it('refuses a 404 unless RELEASE_FIRST_PUBLISH is true', () => {
        expect(refusalOf(() => publish({ state: 404 })).message).toContain('RELEASE_FIRST_PUBLISH');
        expect(publish({ state: 404, env: { RELEASE_FIRST_PUBLISH: 'true' } }).distTag).toBe('latest');
    });
});

describe('readReleasePrerelease, the publish job, under the publish lock', () => {
    const env: Env = { RELEASE_TAG: 'v0.2.0', NODE_AUTH_TOKEN: 'job-token', GITHUB_API_URL: 'https://api.github.com', GITHUB_REPOSITORY: 'dashworthy/ui-react' };

    function answering(status: number, body: unknown) {
        return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
    }

    async function refusalFrom(read: Promise<unknown>): Promise<ReleaseRefusal> {
        const error = await read.then(
            () => new Error('The read was accepted.'),
            (reason: unknown) => reason,
        );

        expect(error).toBeInstanceOf(ReleaseRefusal);

        return error as ReleaseRefusal;
    }

    it.each([true, false])('answers %s when GitHub has that flag on the release now', async (flag) => {
        await expect(readReleasePrerelease({ env, fetch: answering(200, { tag_name: 'v0.2.0', prerelease: flag, draft: false }) })).resolves.toBe(flag);
    });

    it("asks GitHub's API for the release by its tag, with the job's token, and follows no redirect", async () => {
        const fetch = answering(200, { tag_name: 'v0.2.0', prerelease: false });

        await readReleasePrerelease({ env, fetch });

        const [url, init] = fetch.mock.calls[0];

        expect(String(url)).toBe('https://api.github.com/repos/dashworthy/ui-react/releases/tags/v0.2.0');
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer job-token');
        expect(init?.method ?? 'GET').toBe('GET');
        expect(init?.redirect).toBe('error');
    });

    it.each([
        ['an answer that is not 200', () => answering(404, { message: 'Not Found' })],
        ['the answer for another release', () => answering(200, { tag_name: 'v0.2.1', prerelease: false })],
        ['an answer with no flag', () => answering(200, { tag_name: 'v0.2.0' })],
    ])('refuses %s', async (_, fetch) => {
        expectOneSentence((await refusalFrom(readReleasePrerelease({ env, fetch: fetch() }))).message);
    });

    it.each([
        ['no repository', { GITHUB_REPOSITORY: undefined }],
        ['no tag', { RELEASE_TAG: undefined }],
        ['no token', { NODE_AUTH_TOKEN: undefined }],
        ['an API address in plain HTTP to another machine', { GITHUB_API_URL: 'http://api.example.com' }],
    ])('refuses %s, and asks nothing', async (_, change) => {
        const fetch = answering(200, { tag_name: 'v0.2.0', prerelease: false });

        expectOneSentence((await refusalFrom(readReleasePrerelease({ env: { ...env, ...change }, fetch }))).message);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('asks this machine in plain HTTP, as a test server does', async () => {
        const fetch = answering(200, { tag_name: 'v0.2.0', prerelease: false });

        await readReleasePrerelease({ env: { ...env, GITHUB_API_URL: 'http://127.0.0.1:8080' }, fetch });

        expect(String(fetch.mock.calls[0][0])).toBe('http://127.0.0.1:8080/repos/dashworthy/ui-react/releases/tags/v0.2.0');
    });
});

describe('planLatestMove, when a pre-release becomes a release', () => {
    it("moves latest to a published version above the registry's latest", () => {
        expect(planLatestMove({ version: '0.2.0', registry: registry({ latest: '0.1.0', next: '0.2.0' }) }).move).toBe(true);
    });

    it.each([
        ['a version with a pre-release part', '0.2.0-next.1', registry({ latest: '0.1.0', next: '0.2.0-next.1' })],
        ['a version not published yet', '0.2.0', registry({ latest: '0.1.0' })],
        ['a package the registry answered 404 for', '0.2.0', null],
        ['a version equal to latest', '0.2.0', registry({ latest: '0.2.0' })],
        ['a version below latest', '0.2.0', registry({ latest: '0.3.0' }, ['0.2.0', '0.3.0'])],
    ])('leaves latest alone for %s, and says why', (_, version, state) => {
        const plan = planLatestMove({ version, registry: state });

        expect(plan.move).toBe(false);
        expectOneSentence(plan.reason);
    });
});

const releasedPackageJson = `${JSON.stringify({ name: '@dashworthy/ui-react', version: '0.2.0', private: true }, null, 2)}\n`;
const otherPackageJson = `${JSON.stringify({ name: '@dashworthy/other', version: '0.2.0', private: true }, null, 2)}\n`;

// The check-latest job, with no lock and the read-only token: whether the move-latest job must run.
describe('checkLatestMove, the check-latest job', () => {
    function check(state: Registry | 404, { git = fakeGit(), packageJson = releasedPackageJson } = {}) {
        const npm = stubNpm(registryAnswer(state));
        const warn = vi.fn();
        const log = vi.fn();
        const plan = checkLatestMove({ packageJson, env: { RELEASE_TAG: 'v0.2.0', PACKAGES_READ_TOKEN: 'read' }, git, run: npm.run, log, warn });

        return { plan, warn, log, calls: npm.calls };
    }

    it('says latest moves for a published version above it, reading with the read-only token', () => {
        const { plan, calls } = check(registry({ latest: '0.1.0', next: '0.2.0' }));

        expect(plan.move).toBe(true);
        expect(calls.map((call) => call.args[0])).toEqual(['view']);
        expect(calls[0].env.NODE_AUTH_TOKEN).toBe('read');
    });

    it('says latest stays for a version already at or below latest, with no warning', () => {
        const { plan, warn } = check(registry({ latest: '0.2.0' }));

        expect(plan.move).toBe(false);
        expect(warn).not.toHaveBeenCalled();
    });

    // A backport: GitHub sends released while its build runs, and latest never moves to it.
    it('says latest stays, with no warning, for a version below latest that is not published yet', () => {
        const { plan, warn, log } = check(registry({ latest: '0.3.0' }, ['0.1.9', '0.3.0']));

        expect(plan.move).toBe(false);
        expect(warn).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledWith('Latest stays at 0.3.0, as 0.2.0 is not above it.');
    });

    // Its own published run may still be building it, or may have been cancelled.
    it('warns, when the version is not published, to re-run all jobs in this run once it is', () => {
        const { plan, warn } = check(registry({ latest: '0.1.0' }));
        const message = warn.mock.calls[0][0] as string;

        expect(plan.move).toBe(false);
        expect(message).toContain('not published');
        expect(message).toContain('re-run all jobs in this run');
        expect(message).not.toContain('failed or cancelled jobs');
        expectOneSentence(message);
    });

    it('checks the tag on HEAD and the first-parent line before it reads the registry', () => {
        expect(refusalOf(() => check(registry(), { git: fakeGit({ headIsOnFirstParent: () => false }) })).message).toContain('0.x');
    });

    it('refuses another package, and runs no npm', () => {
        const npm = stubNpm(registryAnswer(registry()));

        expect(
            refusalOf(() => checkLatestMove({ packageJson: otherPackageJson, env: { RELEASE_TAG: 'v0.2.0', PACKAGES_READ_TOKEN: 'read' }, git: fakeGit(), run: npm.run, log: vi.fn(), warn: vi.fn() }))
                .message,
        ).toContain('@dashworthy/ui-react');
        expect(npm.calls).toEqual([]);
    });
});

describe('moveLatest, the move-latest job, under the publish lock', () => {
    function move(state: Registry | 404, git = fakeGit(), packageJson = releasedPackageJson) {
        const npm = stubNpm(registryAnswer(state));
        const log = vi.fn();
        const plan = moveLatest({ packageJson, env: { RELEASE_TAG: 'v0.2.0', NODE_AUTH_TOKEN: 'write' }, git, run: npm.run, log, write: vi.fn() });

        return { plan, log, calls: npm.calls };
    }

    it('moves latest with npm dist-tag add, with the same fresh npm config as a publish', () => {
        const { calls } = move(registry({ latest: '0.1.0', next: '0.2.0' }));
        const add = calls.find((call) => call.args[0] === 'dist-tag')!;

        expect(add.args.slice(0, 4)).toEqual(['dist-tag', 'add', '@dashworthy/ui-react@0.2.0', 'latest']);
        expect(add.userconfig).toBe(USERCONFIG);
        expect(add.globalconfig).toBe('');
        expect(add.prefix).toBe(add.cwd);
        expect(add.env.NODE_AUTH_TOKEN).toBe('write');
    });

    it("moves the line's dist-tag forward with latest", () => {
        const { calls } = move(registry({ latest: '0.1.0', next: '0.2.0' }));

        expect(calls.filter((call) => call.args[0] === 'dist-tag').map((call) => call.args.slice(2, 4))).toEqual([
            ['@dashworthy/ui-react@0.2.0', 'latest'],
            ['@dashworthy/ui-react@0.2.0', 'release-0.2'],
        ]);
    });

    // The registry moved between the check job and the lock: the job reads it again and leaves it.
    it('moves nothing when latest no longer needs to move, and says why', () => {
        const { plan, log, calls } = move(registry({ latest: '0.3.0' }, ['0.2.0', '0.3.0']));

        expect(plan.move).toBe(false);
        expect(log).toHaveBeenCalledWith(expect.stringContaining('0.3.0'));
        expect(calls.some((call) => call.args[0] === 'dist-tag')).toBe(false);
    });

    it('checks the tag on HEAD and the first-parent line before it reads the registry', () => {
        expect(refusalOf(() => move(registry(), fakeGit({ headIsOnFirstParent: () => false }))).message).toContain('0.x');
    });

    it('refuses another package, and runs no npm', () => {
        const npm = stubNpm(registryAnswer(registry({ latest: '0.1.0', next: '0.2.0' })));
        const refusal = refusalOf(() =>
            moveLatest({ packageJson: otherPackageJson, env: { RELEASE_TAG: 'v0.2.0', NODE_AUTH_TOKEN: 'write' }, git: fakeGit(), run: npm.run, log: vi.fn(), write: vi.fn() }),
        );

        expect(refusal.message).toContain('@dashworthy/ui-react');
        expect(npm.calls).toEqual([]);
    });
});

// The build job's registry read, which prints registry=<json> for $GITHUB_OUTPUT.
describe('registryOutput, the build job', () => {
    it("prints the registry's state as one output line, read with the read-only token", () => {
        const npm = stubNpm(registryAnswer(registry({ latest: '0.1.0' })));
        const line = registryOutput({ packageJson: releasedPackageJson, env: { PACKAGES_READ_TOKEN: 'read' }, run: npm.run });

        expect(line).toBe(`registry=${JSON.stringify(registry({ latest: '0.1.0' }))}`);
        expect(npm.calls[0].env.NODE_AUTH_TOKEN).toBe('read');
    });

    it('refuses another package, and runs no npm', () => {
        const npm = stubNpm(registryAnswer(registry()));

        expect(refusalOf(() => registryOutput({ packageJson: otherPackageJson, env: { PACKAGES_READ_TOKEN: 'read' }, run: npm.run })).message).toContain(
            '@dashworthy/ui-react',
        );
        expect(npm.calls).toEqual([]);
    });
});

describe('refusePlainPublish, run by prepublishOnly', () => {
    it('refuses a plain npm publish and points at node scripts/release.mjs in a fresh clone', () => {
        const refusal = refusalOf(() => refusePlainPublish());

        expect(refusal.message).toContain('node scripts/release.mjs');
        expect(refusal.message).toContain('fresh clone');
        expect(refusal.message).not.toContain('npm run release');
        expectOneSentence(refusal.message);
    });
});

describe('expectedManifest, used as the pin', () => {
    it('drops "private" from the package.json in this repository', () => {
        const pin = JSON.parse(expectedManifest(readFileSync(join(dirname(__dirname), 'package.json'), 'utf8')));

        expect(pin).not.toHaveProperty('private');
        expect(pin.publishConfig).toEqual({ registry: 'https://npm.pkg.github.com' });
    });
});
