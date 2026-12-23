// @ts-check
// Refuses to publish @dashworthy/ui-react from anything but a clean commit that origin/0.x contains
// and that has the tag v and package.json's version, and chooses the dist-tag it goes out under:
// next for a pre-release, latest for a version above the registry's latest, and release-<major>
// for any other version, so latest never moves backwards.
//
//   node scripts/release-guard.mjs          prepublishOnly, for a publish from a machine: checks the
//                                           commit and npm's --tag (latest when none is given)
//   node scripts/release-guard.mjs latest   the publish workflow, with a token that can only read
//                                           packages: prints latest=<the registry's latest, or none>
//   node scripts/release-guard.mjs ci       the publish workflow, with no token: checks the release
//                                           and prints dist-tag=<the dist-tag to publish under>
//
// The checks take their git, environment and registry readers as arguments, so the tests need no
// real repository or registry. The script imports only Node's own modules, so it runs before npm ci.

import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const RELEASE_BRANCH = '0.x';
export const REGISTRY = 'https://npm.pkg.github.com';

/** @typedef {Record<string, string | undefined>} Env */

/**
 * @typedef {object} GitReader
 * @property {() => string} status `git status --porcelain`: empty when the working tree is clean
 * @property {() => string[]} tagsAtHead the tags on HEAD
 * @property {(branch: string) => void} fetch `git fetch origin <branch>`; throws when it fails
 * @property {(branch: string) => boolean} headIsIn whether origin/<branch> contains HEAD
 */

/** @typedef {(args: string[], env: Env) => { status: number | null, stdout: string, stderr: string }} NpmRunner */

/** A reason not to publish, worded as what to do about it. */
export class ReleaseRefusal extends Error {
    name = 'ReleaseRefusal';
}

const SEMVER =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/**
 * @param {string} version
 * @returns {{ core: number[], pre: string[] } | null}
 */
function parseVersion(version) {
    const match = SEMVER.exec(version);

    return match ? { core: match.slice(1, 4).map(Number), pre: match[4] ? match[4].split('.') : [] } : null;
}

/** @param {number} difference */
function sign(difference) {
    return difference < 0 ? -1 : difference > 0 ? 1 : 0;
}

/**
 * Semver precedence: -1 when a is lower than b, 1 when it is higher, 0 when they are equal.
 * Build metadata (+…) does not count.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareVersions(a, b) {
    const x = parseVersion(a);
    const y = parseVersion(b);

    if (!x || !y) {
        throw new TypeError(`Cannot compare ${a} with ${b}, as only semantic versions compare.`);
    }

    for (let i = 0; i < 3; i++) {
        if (x.core[i] !== y.core[i]) {
            return sign(x.core[i] - y.core[i]);
        }
    }

    // A version with a pre-release part is lower than the same version without one.
    if (x.pre.length === 0 || y.pre.length === 0) {
        return sign(y.pre.length - x.pre.length);
    }

    for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
        const [p, q] = [x.pre[i], y.pre[i]];
        const [pNumeric, qNumeric] = [/^\d+$/.test(p), /^\d+$/.test(q)];

        if (p === q) {
            continue;
        }

        if (pNumeric && qNumeric) {
            return sign(Number(p) - Number(q));
        }

        // A numeric identifier is lower than an alphanumeric one; alphanumeric ones compare in ASCII order.
        return pNumeric ? -1 : qNumeric ? 1 : p < q ? -1 : 1;
    }

    return sign(x.pre.length - y.pre.length);
}

/** @param {string} version */
function isPrerelease(version) {
    return version.includes('-');
}

/**
 * The dist-tag a release goes out under. A dist-tag must not be a valid semver range, so the
 * fallback is release-<major>, not v<major> or <major>.x.
 * @param {{ version: string, prerelease: boolean, latest: string | null }} release
 * @returns {string}
 */
export function chooseDistTag({ version, prerelease, latest }) {
    if (prerelease || isPrerelease(version)) {
        return 'next';
    }

    if (latest === null || compareVersions(version, latest) > 0) {
        return 'latest';
    }

    return `release-${version.split('.')[0]}`;
}

/** @param {string} version */
function requireVersion(version) {
    if (!parseVersion(version)) {
        throw new ReleaseRefusal(`Set package.json's version to a semantic version such as 0.2.0, not ${version}.`);
    }
}

/**
 * @param {{ version: string, git: GitReader, fetch: boolean }} options
 */
function checkCommit({ version, git, fetch }) {
    const tag = `v${version}`;

    if (git.status().trim() !== '') {
        throw new ReleaseRefusal('Commit, stash or remove every change and untracked file, then publish again from a clean working tree.');
    }

    if (!git.tagsAtHead().includes(tag)) {
        throw new ReleaseRefusal(`Check out the commit tagged ${tag}, package.json's version, and publish from there.`);
    }

    if (fetch) {
        try {
            git.fetch(RELEASE_BRANCH);
        } catch {
            throw new ReleaseRefusal(`Make git fetch origin ${RELEASE_BRANCH} work, then publish again, as the guard must see ${RELEASE_BRANCH} as it is now.`);
        }
    }

    if (!git.headIsIn(RELEASE_BRANCH)) {
        throw new ReleaseRefusal(`Merge this commit into ${RELEASE_BRANCH} and push it first, as only commits on origin/${RELEASE_BRANCH} are published.`);
    }
}

/**
 * Checks a publish from a machine, run by prepublishOnly, and answers the dist-tag it goes out under.
 * npm's --tag reaches the script as npm_config_tag, unset for the default, latest.
 * @param {{ version: string, git: GitReader, env: Env, readLatest: () => string | null }} options
 * @returns {string}
 */
export function guardPublish({ version, git, env, readLatest }) {
    requireVersion(version);
    checkCommit({ version, git, fetch: true });

    const tag = env.npm_config_tag || 'latest';

    if (tag !== 'latest') {
        return tag;
    }

    if (isPrerelease(version)) {
        throw new ReleaseRefusal(`Publish the pre-release ${version} with --tag next, so latest stays on a release.`);
    }

    const latest = readLatest();
    const chosen = chooseDistTag({ version, prerelease: false, latest });

    if (chosen !== 'latest') {
        throw new ReleaseRefusal(`Publish ${version} with --tag ${chosen}, as the registry's latest is already ${latest}.`);
    }

    return tag;
}

/**
 * Checks a release in the publish workflow and answers the dist-tag it goes out under. The
 * workflow passes the release's tag, GitHub's pre-release flag and the registry's latest version
 * (or none), which a job that can only read packages looked up. The checkout fetched every branch,
 * and holds no credentials to fetch again, so origin/0.x is read as it is.
 * @param {{ version: string, git: GitReader, env: Env }} options
 * @returns {string}
 */
export function guardRelease({ version, git, env }) {
    requireVersion(version);

    if (env.RELEASE_TAG !== `v${version}`) {
        throw new ReleaseRefusal(
            `Publish the release with the tag v${version}, package.json's version${env.RELEASE_TAG ? `, not ${env.RELEASE_TAG}` : ''}.`,
        );
    }

    checkCommit({ version, git, fetch: false });

    const latest = env.RELEASE_CURRENT_LATEST;

    if (!latest || (latest !== 'none' && !parseVersion(latest))) {
        throw new ReleaseRefusal(`Pass the registry's latest version, or none, in RELEASE_CURRENT_LATEST, not ${latest || 'nothing'}.`);
    }

    return chooseDistTag({
        version,
        prerelease: env.RELEASE_PRERELEASE === 'true',
        latest: latest === 'none' ? null : latest,
    });
}

/**
 * The version the registry's latest dist-tag names, or null before the first publish. Reads with
 * PACKAGES_READ_TOKEN, else NODE_AUTH_TOKEN, which the repository's .npmrc sends to GitHub Packages.
 * @param {{ name: string, env: Env, run: NpmRunner }} options
 * @returns {string | null}
 */
export function readRegistryLatest({ name, env, run }) {
    const token = env.PACKAGES_READ_TOKEN || env.NODE_AUTH_TOKEN;

    if (!token) {
        throw new ReleaseRefusal("Set NODE_AUTH_TOKEN to a token with read:packages for this one command, so the guard can read the registry's latest version.");
    }

    const scope = name.split('/')[0];
    const result = run(['view', name, 'dist-tags.latest', `--${scope}:registry=${REGISTRY}`], { ...env, NODE_AUTH_TOKEN: token });

    if (result.status === 0) {
        return result.stdout.trim() || null;
    }

    if (/\bE404\b/.test(result.stderr)) {
        return null;
    }

    const reason = /\bcode (E\w+)/.exec(result.stderr)?.[1] ?? `exit ${result.status}`;

    throw new ReleaseRefusal(`Give npm a token with read:packages in NODE_AUTH_TOKEN, as the registry would not say its latest version (${reason}).`);
}

/** @param {string[]} args */
function git(args) {
    const result = spawnSync('git', args, { encoding: 'utf8' });

    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/** @param {string[]} args */
function gitOutput(args) {
    const result = git(args);

    if (result.status !== 0) {
        throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
    }

    return result.stdout;
}

/** @type {GitReader} */
export const repositoryGit = {
    status: () => gitOutput(['status', '--porcelain']),
    tagsAtHead: () =>
        gitOutput(['tag', '--points-at', 'HEAD'])
            .split('\n')
            .map((tag) => tag.trim())
            .filter(Boolean),
    fetch: (branch) => void gitOutput(['fetch', '--quiet', 'origin', branch]),
    headIsIn: (branch) => {
        const result = git(['merge-base', '--is-ancestor', 'HEAD', `refs/remotes/origin/${branch}`]);

        if (result.status === 0 || result.status === 1) {
            return result.status === 0;
        }

        throw new Error(`git merge-base failed: ${result.stderr.trim()}`);
    },
};

/** @type {NpmRunner} */
function runNpm(args, env) {
    // npm is npm.cmd on Windows, which Node runs only through a shell.
    const result = spawnSync('npm', args, { encoding: 'utf8', env, shell: process.platform === 'win32' });

    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? result.error?.message ?? '' };
}

/** @param {string | undefined} mode */
function main(mode) {
    const { name, version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const env = process.env;
    const readLatest = () => readRegistryLatest({ name, env, run: runNpm });

    if (mode === undefined) {
        const tag = guardPublish({ version, git: repositoryGit, env, readLatest });

        console.error(`release-guard: ${name}@${version} may be published under the ${tag} dist-tag.`);
    } else if (mode === 'latest') {
        const latest = readLatest() ?? 'none';

        console.log(`latest=${latest}`);
        console.error(`release-guard: the registry's latest ${name} is ${latest}.`);
    } else if (mode === 'ci') {
        const tag = guardRelease({ version, git: repositoryGit, env });

        console.log(`dist-tag=${tag}`);
        console.error(`release-guard: ${name}@${version} goes out under the ${tag} dist-tag.`);
    } else {
        throw new Error(`Run the guard with no argument, latest or ci, not ${mode}.`);
    }
}

// Run only as a command, not when a test imports the module. Node gives import.meta.url its real path.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        main(process.argv[2]);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        console.error(process.env.GITHUB_ACTIONS === 'true' ? `::error::${message}` : `release-guard: ${message}`);
        process.exitCode = 1;
    }
}
