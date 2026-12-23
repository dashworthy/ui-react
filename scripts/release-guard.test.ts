import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    chooseDistTag,
    compareVersions,
    createRepositoryGit,
    guardPublish,
    guardRelease,
    packRelease,
    planLatestMove,
    readPublished,
    readRegistryLatest,
    recheckLatest,
    recheckPackedRelease,
    refusePlainPublish,
    ReleaseRefusal,
} from './release-guard.mjs';
import type { Env, GitReader, GitRunner, NpmRunner } from './release-guard.mjs';
import { manifestEntry, packedManifest, tarball } from './tarball-fixture';

// A clean checkout of the commit tagged v0.2.0, which origin/0.x contains.
function fakeGit(overrides: Partial<GitReader> = {}): GitReader {
    return {
        status: () => '',
        tagsAtHead: () => ['v0.2.0'],
        fetch: vi.fn(),
        headIsOnFirstParent: () => true,
        ...overrides,
    };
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

describe('guardPublish, run by prepublishOnly on a machine', () => {
    function publish({
        version = '0.2.0',
        git = fakeGit(),
        env = {},
        readLatest = () => '0.1.0',
    }: {
        version?: string;
        git?: GitReader;
        env?: Env;
        readLatest?: () => string | null;
    } = {}): string {
        return guardPublish({ version, git, env, readLatest });
    }

    it('allows a clean commit on 0.x, tagged v and the version, above the registry\'s latest', () => {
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
        ['another version\'s tag', ['v0.1.0']],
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
        const refusal = refusalOf(() =>
            publish({ version: '0.2.0-next.1', git: fakeGit({ tagsAtHead: () => ['v0.2.0-next.1'] }), env }),
        );

        expect(refusal.message).toContain('--tag next');
        expectOneSentence(refusal.message);
    });

    it('allows a pre-release version with --tag next, and reads no registry for it', () => {
        const readLatest = vi.fn(() => '0.1.0');

        expect(
            publish({
                version: '0.2.0-next.1',
                git: fakeGit({ tagsAtHead: () => ['v0.2.0-next.1'] }),
                env: { npm_config_tag: 'next' },
                readLatest,
            }),
        ).toBe('next');
        expect(readLatest).not.toHaveBeenCalled();
    });

    it.each([
        ['equal to', '0.2.0'],
        ['below', '0.3.0'],
        ['a release below', '1.0.0'],
    ])('refuses latest for a version %s the registry\'s latest', (_, latest) => {
        const refusal = refusalOf(() => publish({ readLatest: () => latest }));

        expect(refusal.message).toContain('--tag release-0');
        expect(refusal.message).toContain(latest);
        expectOneSentence(refusal.message);
    });

    it('allows latest for the first publish, when the registry has no latest', () => {
        expect(publish({ readLatest: () => null })).toBe('latest');
    });

    it('allows a version below the registry\'s latest with --tag release-0', () => {
        expect(publish({ env: { npm_config_tag: 'release-0' }, readLatest: () => '0.3.0' })).toBe('release-0');
    });

    it('refuses a version that is not a semantic version', () => {
        const refusal = refusalOf(() => publish({ version: '0.2', git: fakeGit({ tagsAtHead: () => ['v0.2'] }) }));

        expect(refusal.message).toContain('0.2');
        expectOneSentence(refusal.message);
    });
});

describe('guardRelease, run by the publish workflow', () => {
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
            env: { RELEASE_TAG: `v${version}`, RELEASE_PRERELEASE: 'false', RELEASE_CURRENT_LATEST: '0.1.0', ...env },
        });
    }

    it('publishes a version above the registry\'s latest under latest', () => {
        expect(release()).toBe('latest');
    });

    it('publishes the first version under latest', () => {
        expect(release({ env: { RELEASE_CURRENT_LATEST: 'none' } })).toBe('latest');
    });

    it('publishes a version with a pre-release part under next', () => {
        expect(release({ version: '0.2.0-next.1', git: fakeGit({ tagsAtHead: () => ['v0.2.0-next.1'] }) })).toBe(
            'next',
        );
    });

    it('publishes a release marked as a pre-release on GitHub under next, though its version has no -', () => {
        expect(release({ env: { RELEASE_PRERELEASE: 'true' } })).toBe('next');
    });

    it.each([
        ['equal to', '0.2.0'],
        ['below', '0.10.0'],
    ])('publishes a version %s the registry\'s latest under release-0, so latest never moves back', (_, latest) => {
        expect(release({ env: { RELEASE_CURRENT_LATEST: latest } })).toBe('release-0');
    });

    it('refuses a release whose tag is not v and package.json\'s version', () => {
        const refusal = refusalOf(() => release({ env: { RELEASE_TAG: 'v0.2.1' } }));

        expect(refusal.message).toContain('v0.2.0');
        expectOneSentence(refusal.message);
    });

    it('refuses a working tree that the install or the tests changed', () => {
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

    it('refuses when it is not told the registry\'s latest version', () => {
        const refusal = refusalOf(() => release({ env: { RELEASE_CURRENT_LATEST: '' } }));

        expect(refusal.message).toContain('RELEASE_CURRENT_LATEST');
        expectOneSentence(refusal.message);
    });
});

describe('chooseDistTag', () => {
    it('names the fallback tag after the major version, never a semver range such as v1 or 1.x', () => {
        const tag = chooseDistTag({ version: '1.4.2', prerelease: false, latest: '2.0.0' });

        expect(tag).toBe('release-1');
        expect(tag).toMatch(/^[a-z]+-\d+$/);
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

describe('readRegistryLatest', () => {
    function npm(result: Partial<ReturnType<NpmRunner>>) {
        return vi.fn<NpmRunner>(() => ({ status: 0, stdout: '', stderr: '', ...result }));
    }

    function read(
        run: NpmRunner,
        env: Env = { NODE_AUTH_TOKEN: 't' },
        tokenVariable: 'NODE_AUTH_TOKEN' | 'PACKAGES_READ_TOKEN' = 'NODE_AUTH_TOKEN',
        warn = vi.fn(),
    ) {
        return readRegistryLatest({ name: '@dashworthy/ui-react', env, run, tokenVariable, warn });
    }

    it('answers the version npm prints for the latest dist-tag', () => {
        expect(read(npm({ stdout: '0.1.0\n' }))).toBe('0.1.0');
    });

    it('asks GitHub Packages for the scope', () => {
        const run = npm({ stdout: '0.1.0\n' });

        read(run);

        expect(run.mock.calls[0][0]).toEqual(
            expect.arrayContaining(['view', '@dashworthy/ui-react', 'dist-tags.latest', '--@dashworthy:registry=https://npm.pkg.github.com']),
        );
    });

    // On a machine, the guard reads with the token the publish uses, never with another one left in the shell.
    it('reads with NODE_AUTH_TOKEN alone when told to, though PACKAGES_READ_TOKEN is set', () => {
        const run = npm({ stdout: '0.1.0\n' });

        read(run, { PACKAGES_READ_TOKEN: 'read', NODE_AUTH_TOKEN: 'write' }, 'NODE_AUTH_TOKEN');

        expect(run.mock.calls[0][1].NODE_AUTH_TOKEN).toBe('write');
    });

    it("reads with PACKAGES_READ_TOKEN alone when told to, as the workflow's read-only token", () => {
        const run = npm({ stdout: '0.1.0\n' });

        read(run, { PACKAGES_READ_TOKEN: 'read', NODE_AUTH_TOKEN: 'write' }, 'PACKAGES_READ_TOKEN');

        expect(run.mock.calls[0][1].NODE_AUTH_TOKEN).toBe('read');
    });

    it('answers null before the first publish, when the registry answers 404, and says which token got the 404', () => {
        const warn = vi.fn();
        const run = npm({ status: 1, stderr: 'npm error code E404\nnpm error 404 Not Found - GET https://npm.pkg.github.com/@dashworthy%2fui-react\n' });

        expect(read(run, { NODE_AUTH_TOKEN: 't' }, 'NODE_AUTH_TOKEN', warn)).toBeNull();
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('NODE_AUTH_TOKEN'));
    });

    it('answers null when the package has no latest dist-tag', () => {
        expect(read(npm({}))).toBeNull();
    });

    it('refuses when the registry refuses the token, and names the variable that held it', () => {
        const run = npm({ status: 1, stderr: 'npm error code E401\nnpm error 401 Unauthorized - GET https://npm.pkg.github.com/@dashworthy%2fui-react\n' });
        const refusal = refusalOf(() => read(run, { PACKAGES_READ_TOKEN: 't' }, 'PACKAGES_READ_TOKEN'));

        expect(refusal.message).toContain('read:packages');
        expect(refusal.message).toContain('PACKAGES_READ_TOKEN');
        expect(refusal.message).toContain('E401');
        expectOneSentence(refusal.message);
    });

    it('refuses without the named token, and runs no npm, though another token is set', () => {
        const run = npm({});
        const refusal = refusalOf(() => read(run, { PACKAGES_READ_TOKEN: 'read' }, 'NODE_AUTH_TOKEN'));

        expect(refusal.message).toContain('NODE_AUTH_TOKEN');
        expect(run).not.toHaveBeenCalled();
        expectOneSentence(refusal.message);
    });
});

describe('readPublished', () => {
    function published(result: Partial<ReturnType<NpmRunner>>, warn = vi.fn()) {
        const run = vi.fn<NpmRunner>(() => ({ status: 0, stdout: '', stderr: '', ...result }));

        return readPublished({ name: '@dashworthy/ui-react', version: '0.2.0', env: { NODE_AUTH_TOKEN: 't' }, run, tokenVariable: 'NODE_AUTH_TOKEN', warn });
    }

    it('answers true when the registry has the version', () => {
        expect(published({ stdout: '0.2.0\n' })).toBe(true);
    });

    it('answers false when the package has no such version', () => {
        expect(published({})).toBe(false);
    });

    it('answers false on a 404, and says which token got it', () => {
        const warn = vi.fn();

        expect(published({ status: 1, stderr: 'npm error code E404\n' }, warn)).toBe(false);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('NODE_AUTH_TOKEN'));
    });

    it('refuses when the registry refuses the token', () => {
        expectOneSentence(refusalOf(() => published({ status: 1, stderr: 'npm error code E403\n' })).message);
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

            if (command.startsWith('merge-base --is-ancestor')) {
                return { status: 0, stdout: '', stderr: '' };
            }

            return { status: 128, stdout: '', stderr: `fatal: unexpected ${command}` };
        });

        return { reader: createRepositoryGit(runGit), runGit };
    }

    it("answers true for a HEAD on origin/0.x's first-parent line", () => {
        expect(git(['ccc333', 'aaa111', 'bbb222']).reader.headIsOnFirstParent('0.x')).toBe(true);
    });

    it("answers false for a commit merged in from another branch, which is an ancestor of 0.x but not on its first-parent line", () => {
        expect(git(['ccc333', 'bbb222']).reader.headIsOnFirstParent('0.x')).toBe(false);
    });

    it('throws when git cannot list origin/0.x', () => {
        const runGit = vi.fn<GitRunner>(() => ({ status: 128, stdout: '', stderr: 'fatal: bad revision' }));

        expect(() => createRepositoryGit(runGit).headIsOnFirstParent('0.x')).toThrow();
    });

    it('lists the tags on HEAD', () => {
        const runGit = vi.fn<GitRunner>(() => ({ status: 0, stdout: 'v0.2.0\nlatest-docs\n', stderr: '' }));

        expect(createRepositoryGit(runGit).tagsAtHead()).toEqual(['v0.2.0', 'latest-docs']);
        expect(runGit).toHaveBeenCalledWith(['tag', '--points-at', 'HEAD']);
    });
});

describe('recheckLatest, just before a publish from a machine', () => {
    it('allows latest while the version is still above the registry\'s latest', () => {
        expect(() => recheckLatest({ version: '0.2.0', distTag: 'latest', latest: '0.1.0' })).not.toThrow();
        expect(() => recheckLatest({ version: '0.2.0', distTag: 'latest', latest: null })).not.toThrow();
    });

    it('refuses latest when the registry\'s latest moved to the version or above since the guard read it', () => {
        const refusal = refusalOf(() => recheckLatest({ version: '0.2.0', distTag: 'latest', latest: '0.3.0' }));

        expect(refusal.message).toContain('0.3.0');
        expect(refusal.message).toContain('release-0');
        expectOneSentence(refusal.message);
    });

    it('does not mind latest for another dist-tag', () => {
        expect(() => recheckLatest({ version: '0.2.0', distTag: 'release-0', latest: '0.3.0' })).not.toThrow();
    });
});

describe('recheckPackedRelease, in the publish job, just before the publish', () => {
    const lifted = { name: '@dashworthy/ui-react', version: '0.2.0' };

    function recheck({ manifest = lifted as Record<string, unknown>, env = {} as Env, latest = '0.1.0' as string | null } = {}) {
        return recheckPackedRelease({
            manifest,
            env: { RELEASE_TAG: 'v0.2.0', RELEASE_PRERELEASE: 'false', DIST_TAG: 'latest', ...env },
            latest,
        });
    }

    it("answers the build's dist-tag while it is still the one the guard would choose", () => {
        expect(recheck()).toBe('latest');
        expect(recheck({ env: { DIST_TAG: 'next', RELEASE_PRERELEASE: 'true' } })).toBe('next');
        expect(recheck({ env: { DIST_TAG: 'release-0' }, latest: '0.3.0' })).toBe('release-0');
    });

    it('refuses latest when the registry\'s latest moved to the version or above since the build read it', () => {
        const refusal = refusalOf(() => recheck({ latest: '0.2.0' }));

        expect(refusal.message).toContain('0.2.0');
        expectOneSentence(refusal.message);
    });

    it('refuses a dist-tag from the build that the guard would not choose', () => {
        expectOneSentence(refusalOf(() => recheck({ env: { DIST_TAG: 'latest', RELEASE_PRERELEASE: 'true' } })).message);
    });

    it('refuses a packed copy that still says private', () => {
        const refusal = refusalOf(() => recheck({ manifest: { ...lifted, private: true } }));

        expect(refusal.message).toContain('private');
        expectOneSentence(refusal.message);
    });

    it('refuses a tarball of another package', () => {
        expectOneSentence(refusalOf(() => recheck({ manifest: { ...lifted, name: '@dashworthy/other' } })).message);
    });

    it("refuses a tarball whose version is not the release's tag", () => {
        expectOneSentence(refusalOf(() => recheck({ manifest: { ...lifted, version: '0.2.1' } })).message);
    });
});

describe('planLatestMove, when a pre-release becomes a release', () => {
    it('moves latest to a published version above the registry\'s latest', () => {
        expect(planLatestMove({ version: '0.2.0', published: true, latest: '0.1.0' }).move).toBe(true);
        expect(planLatestMove({ version: '0.2.0', published: true, latest: null }).move).toBe(true);
    });

    it.each([
        ['a version with a pre-release part', { version: '0.2.0-next.1', published: true, latest: '0.1.0' }],
        ['a version not published yet', { version: '0.2.0', published: false, latest: '0.1.0' }],
        ['a version equal to latest', { version: '0.2.0', published: true, latest: '0.2.0' }],
        ['a version below latest', { version: '0.2.0', published: true, latest: '0.3.0' }],
    ])('leaves latest alone for %s, and says why', (_, release) => {
        const plan = planLatestMove(release);

        expect(plan.move).toBe(false);
        expectOneSentence(plan.reason);
    });
});

describe('refusePlainPublish, run by prepublishOnly', () => {
    it('refuses a plain npm publish and points at npm run release', () => {
        const refusal = refusalOf(() => refusePlainPublish());

        expect(refusal.message).toContain('npm run release');
        expectOneSentence(refusal.message);
    });
});

describe('packRelease', () => {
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

    // npm pack writes the tarball with "private": true into --pack-destination.
    function fakePack(status = 0) {
        return vi.fn<NpmRunner>((args) => {
            const destination = args[args.indexOf('--pack-destination') + 1];

            if (status === 0) {
                writeFileSync(
                    join(destination, 'dashworthy-ui-react-0.2.0.tgz'),
                    tarball(manifestEntry({ name: '@dashworthy/ui-react', version: '0.2.0', private: true })),
                );
            }

            return { status, stdout: '', stderr: status === 0 ? '' : 'npm error code ELIFECYCLE\n' };
        });
    }

    it('packs with npm and writes a copy whose package.json has no "private"', () => {
        const destination = temporary();
        const run = fakePack();
        const path = packRelease({ destination, env: { HOME: '/home/me' }, run });

        expect(path).toBe(join(destination, 'dashworthy-ui-react-0.2.0.tgz'));
        expect(packedManifest(readFileSync(path))).toEqual({ name: '@dashworthy/ui-react', version: '0.2.0' });
        expect(run.mock.calls[0][0].slice(0, 2)).toEqual(['pack', '--ignore-scripts']);
        expect(run.mock.calls[0][1]).toEqual({ HOME: '/home/me' });
    });

    it("leaves npm's own tarball out of the destination", () => {
        const destination = temporary();
        const run = fakePack();

        packRelease({ destination, env: {}, run });

        const packDestination = run.mock.calls[0][0][run.mock.calls[0][0].indexOf('--pack-destination') + 1];

        expect(packDestination).not.toBe(destination);
        expect(existsSync(packDestination)).toBe(false);
    });

    it('refuses when npm pack fails', () => {
        expectOneSentence(refusalOf(() => packRelease({ destination: temporary(), env: {}, run: fakePack(1) })).message);
    });
});
