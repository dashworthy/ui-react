import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import npa from 'npm-package-arg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    checkWorkingTree,
    chooseDistTag,
    compareVersions,
    createRepositoryGit,
    gitCommand,
    guardPublish,
    guardRelease,
    moveLatest,
    npmCommand,
    planLatestMove,
    publishFromCheckout,
    publishTarball,
    readRegistry,
    refusePlainPublish,
    ReleaseRefusal,
    requireAbsolutePath,
    requireRegistry,
} from './release-guard.mjs';
import type { Env, GitReader, GitRunner, NpmRunner, Registry } from './release-guard.mjs';
import { expectedManifest } from './release-tarball.mjs';
import { manifestEntry, packedManifest, tarball } from './tarball-fixture';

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

describe('guardPublish, run by npm run release on a machine', () => {
    function publish({
        version = '0.2.0',
        git = fakeGit(),
        env = {},
        state = registry(),
    }: {
        version?: string;
        git?: GitReader;
        env?: Env;
        state?: Registry;
    } = {}): string {
        return guardPublish({ version, git, env, registry: state });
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
        ['no --tag', {}],
        ['--tag latest', { npm_config_tag: 'latest' }],
    ])('refuses a pre-release version with %s', (_, env) => {
        const refusal = refusalOf(() => publish({ version: '0.2.0-next.1', git: fakeGit({ tagsAtHead: () => ['v0.2.0-next.1'] }), env }));

        expect(refusal.message).toContain('--tag next');
        expectOneSentence(refusal.message);
    });

    it('allows a pre-release version with --tag next', () => {
        expect(publish({ version: '0.2.0-next.1', git: fakeGit({ tagsAtHead: () => ['v0.2.0-next.1'] }), env: { npm_config_tag: 'next' } })).toBe('next');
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
        expect(publish({ env: { npm_config_tag: 'release-0.2' }, state: registry({ latest: '0.3.0', 'release-0.2': '0.2.0-next.1' }) })).toBe(
            'release-0.2',
        );
    });

    it("refuses --tag release-0, which would mix 0.x lines, and names the line's dist-tag", () => {
        const refusal = refusalOf(() => publish({ env: { npm_config_tag: 'release-0' }, state: registry({ latest: '0.3.0' }) }));

        expect(refusal.message).toContain('--tag release-0.2');
        expectOneSentence(refusal.message);
    });

    it("refuses a version that would move its line's dist-tag back", () => {
        const refusal = refusalOf(() =>
            publish({ env: { npm_config_tag: 'release-0.2' }, state: registry({ latest: '0.3.0', 'release-0.2': '0.2.5' }) }),
        );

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
});

describe('requireRegistry', () => {
    it('passes on what the registry has', () => {
        expect(requireRegistry({ name: '@dashworthy/ui-react', registry: registry(), firstPublish: false, tokenVariable: 'NODE_AUTH_TOKEN' })).toEqual(registry());
    });

    // A token without access, an organization setting or a fault can all answer 404.
    it('refuses a 404 unless the run says it is the first publish, and says how to say so', () => {
        const refusal = refusalOf(() => requireRegistry({ name: '@dashworthy/ui-react', registry: null, firstPublish: false, tokenVariable: 'NODE_AUTH_TOKEN' }));

        expect(refusal.message).toContain('RELEASE_FIRST_PUBLISH');
        expect(refusal.message).toContain('--first-publish');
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

    function publish(run: NpmRunner, env: Env = { NODE_AUTH_TOKEN: 'write' }) {
        publishTarball({ name: '@dashworthy/ui-react', version: '0.2.0', tarball: bytes, distTag: 'latest', env, run, log: vi.fn() });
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

    const built = (): [string, Buffer] => ['dashworthy-ui-react-0.2.0.tgz', tarball(manifestEntry(git0))];

    function publish({
        directory = folderWith(built()),
        env = {},
        git = fakeGit(),
        state = registry() as Registry | 404,
    }: { directory?: string; env?: Env; git?: GitReader; state?: Registry | 404 } = {}) {
        const npm = stubNpm(registryAnswer(state));
        const distTag = publishFromCheckout({
            directory,
            packageJson,
            env: { RELEASE_TAG: 'v0.2.0', RELEASE_PRERELEASE: 'false', NODE_AUTH_TOKEN: 'write', ...env },
            git,
            run: npm.run,
            log: vi.fn(),
        });

        return { distTag, calls: npm.calls, published: npm.calls.find((call) => call.args[0] === 'publish') };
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

    it('publishes a release marked as a pre-release under next', () => {
        expect(publish({ env: { RELEASE_PRERELEASE: 'true' } }).distTag).toBe('next');
    });

    it('refuses a tarball whose package.json is not the one from git, and publishes nothing', () => {
        const hostile = tarball(manifestEntry({ ...git0, publishConfig: { registry: 'https://npm.pkg.github.com', 'https-proxy': 'http://attacker:8080' } }));
        const npm = stubNpm(registryAnswer(registry()));

        refusalOf(() =>
            publishFromCheckout({
                directory: folderWith(['dashworthy-ui-react-0.2.0.tgz', hostile]),
                packageJson,
                env: { RELEASE_TAG: 'v0.2.0', RELEASE_PRERELEASE: 'false', NODE_AUTH_TOKEN: 'write' },
                git: fakeGit(),
                run: npm.run,
                log: vi.fn(),
            }),
        );

        expect(npm.calls.some((call) => call.args[0] === 'publish')).toBe(false);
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

describe('moveLatest, the move-latest job, under the publish lock', () => {
    const packageJson = `${JSON.stringify({ name: '@dashworthy/ui-react', version: '0.2.0', private: true }, null, 2)}\n`;

    function move(state: Registry | 404, git = fakeGit()) {
        const npm = stubNpm(registryAnswer(state));
        const warn = vi.fn();
        const plan = moveLatest({ packageJson, env: { RELEASE_TAG: 'v0.2.0', NODE_AUTH_TOKEN: 'write' }, git, run: npm.run, log: vi.fn(), warn });

        return { plan, warn, calls: npm.calls };
    }

    it('moves latest with npm dist-tag add, with the same fresh npm config as a publish', () => {
        const { calls } = move(registry({ latest: '0.1.0', next: '0.2.0' }));
        const add = calls.find((call) => call.args[0] === 'dist-tag')!;

        expect(add.args.slice(0, 4)).toEqual(['dist-tag', 'add', '@dashworthy/ui-react@0.2.0', 'latest']);
        expect(add.userconfig).toBe(USERCONFIG);
        expect(add.globalconfig).toBe('');
        expect(add.env.NODE_AUTH_TOKEN).toBe('write');
    });

    // Its own published run may still be building it, or may have been cancelled.
    it('warns, as an Actions warning, when the version is not published', () => {
        const { warn, calls } = move(registry({ latest: '0.1.0' }));

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('not published'));
        expect(calls.some((call) => call.args[0] === 'dist-tag')).toBe(false);
    });

    it('checks the tag on HEAD and the first-parent line before it reads the registry', () => {
        expect(refusalOf(() => move(registry(), fakeGit({ headIsOnFirstParent: () => false }))).message).toContain('0.x');
    });
});

describe('refusePlainPublish, run by prepublishOnly', () => {
    it('refuses a plain npm publish and points at npm run release', () => {
        const refusal = refusalOf(() => refusePlainPublish());

        expect(refusal.message).toContain('npm run release');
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
