import { describe, expect, it, vi } from 'vitest';
import {
    chooseDistTag,
    compareVersions,
    guardPublish,
    guardRelease,
    readRegistryLatest,
    ReleaseRefusal,
} from './release-guard.mjs';
import type { Env, GitReader, NpmRunner } from './release-guard.mjs';

// A clean checkout of the commit tagged v0.2.0, which origin/0.x contains.
function fakeGit(overrides: Partial<GitReader> = {}): GitReader {
    return {
        status: () => '',
        tagsAtHead: () => ['v0.2.0'],
        fetch: vi.fn(),
        headIsIn: () => true,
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

    it('fetches 0.x from origin before it asks whether origin/0.x contains HEAD', () => {
        const calls: string[] = [];

        publish({
            git: fakeGit({
                fetch: (branch) => void calls.push(`fetch ${branch}`),
                headIsIn: (branch) => (calls.push(`contains ${branch}`), true),
            }),
        });

        expect(calls).toEqual(['fetch 0.x', 'contains 0.x']);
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

    it('refuses a commit that origin/0.x does not contain', () => {
        const refusal = refusalOf(() => publish({ git: fakeGit({ headIsIn: () => false }) }));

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

    it('refuses a commit that origin/0.x does not contain, without a fetch, as the checkout fetched every branch', () => {
        const git = fakeGit({ headIsIn: () => false });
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

    it('answers the version npm prints for the latest dist-tag', () => {
        expect(
            readRegistryLatest({ name: '@dashworthy/ui-react', env: { NODE_AUTH_TOKEN: 't' }, run: npm({ stdout: '0.1.0\n' }) }),
        ).toBe('0.1.0');
    });

    it('asks GitHub Packages for the scope, with the read token as NODE_AUTH_TOKEN', () => {
        const run = npm({ stdout: '0.1.0\n' });

        readRegistryLatest({ name: '@dashworthy/ui-react', env: { PACKAGES_READ_TOKEN: 'read', NODE_AUTH_TOKEN: 'write' }, run });

        const [args, env] = run.mock.calls[0];

        expect(args).toEqual(
            expect.arrayContaining(['view', '@dashworthy/ui-react', 'dist-tags.latest', '--@dashworthy:registry=https://npm.pkg.github.com']),
        );
        expect(env.NODE_AUTH_TOKEN).toBe('read');
    });

    it('answers null before the first publish, when the registry answers 404', () => {
        const run = npm({ status: 1, stderr: 'npm error code E404\nnpm error 404 Not Found - GET https://npm.pkg.github.com/@dashworthy%2fui-react\n' });

        expect(readRegistryLatest({ name: '@dashworthy/ui-react', env: { NODE_AUTH_TOKEN: 't' }, run })).toBeNull();
    });

    it('answers null when the package has no latest dist-tag', () => {
        expect(readRegistryLatest({ name: '@dashworthy/ui-react', env: { NODE_AUTH_TOKEN: 't' }, run: npm({}) })).toBeNull();
    });

    it('refuses when the registry refuses the token', () => {
        const run = npm({ status: 1, stderr: 'npm error code E401\nnpm error 401 Unauthorized - GET https://npm.pkg.github.com/@dashworthy%2fui-react\n' });
        const refusal = refusalOf(() => readRegistryLatest({ name: '@dashworthy/ui-react', env: { NODE_AUTH_TOKEN: 't' }, run }));

        expect(refusal.message).toContain('read:packages');
        expect(refusal.message).toContain('E401');
        expectOneSentence(refusal.message);
    });

    it('refuses without a token, and runs no npm', () => {
        const run = npm({});
        const refusal = refusalOf(() => readRegistryLatest({ name: '@dashworthy/ui-react', env: {}, run }));

        expect(refusal.message).toContain('NODE_AUTH_TOKEN');
        expect(run).not.toHaveBeenCalled();
        expectOneSentence(refusal.message);
    });
});
