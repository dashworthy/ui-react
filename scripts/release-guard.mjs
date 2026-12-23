// @ts-check
// Refuses to publish @dashworthy/ui-react from anything but a clean commit on 0.x's first-parent
// line that has the tag v and package.json's version, and chooses the dist-tag it goes out under:
// next for a pre-release, latest for a version above the registry's latest, and release-<major>
// for any other version, so latest never moves backwards.
//
// package.json keeps "private": true, so a plain npm publish refuses. A release goes out as a
// tarball from npm pack whose packed package.json alone has no "private" (release-tarball.mjs),
// published with --ignore-scripts. npm runs no package script when it publishes a tarball.
//
//   node scripts/release-guard.mjs prepublish     prepublishOnly: refuses a plain npm publish
//   node scripts/release-guard.mjs latest         the build job, with a read-only token in
//                                                 PACKAGES_READ_TOKEN: prints latest=<version or none>
//   node scripts/release-guard.mjs ci             the build job, with no token: checks the release
//                                                 and prints dist-tag=<the dist-tag to publish under>
//   node scripts/release-guard.mjs pack <dir>     the build job, with no token: packs the release
//                                                 into <dir> with "private" lifted
//   node scripts/release-guard.mjs recheck <dir>  the publish job, with NODE_AUTH_TOKEN: reads latest
//                                                 again, checks the tarball in <dir>, prints its path
//   node scripts/release-guard.mjs move-latest    on a "released" event, with NODE_AUTH_TOKEN: moves
//                                                 latest to a pre-release that became a release
//
// npm run release (release.mjs) publishes from a machine with the same checks.
// The checks take their git, environment and registry readers as arguments, so the tests need no
// real repository or registry. This file and release-tarball.mjs import only Node's own modules, so
// they run before npm ci, and in the publish job, which has no checkout and no node_modules.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liftPrivate, readPackedManifest } from './release-tarball.mjs';

export const PACKAGE_NAME = '@dashworthy/ui-react';
export const RELEASE_BRANCH = '0.x';
export const REGISTRY = 'https://npm.pkg.github.com';

/** @typedef {Record<string, string | undefined>} Env */

/**
 * @typedef {object} GitReader
 * @property {() => string} status `git status --porcelain`: empty when the working tree is clean
 * @property {() => string[]} tagsAtHead the tags on HEAD
 * @property {(branch: string) => void} fetch `git fetch origin <branch>`; throws when it fails
 * @property {(branch: string) => boolean} headIsOnFirstParent whether HEAD is on origin/<branch>'s
 *   first-parent line: a commit made on the branch or a merge into it, not one from a merged branch
 */

/** @typedef {{ status: number | null, stdout: string, stderr: string }} CommandResult */
/** @typedef {(args: string[]) => CommandResult} GitRunner */
/** @typedef {(args: string[], env: Env) => CommandResult} NpmRunner */
/** @typedef {'NODE_AUTH_TOKEN' | 'PACKAGES_READ_TOKEN'} TokenVariable */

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

/** @param {string} version */
function fallbackTag(version) {
    return `release-${version.split('.')[0]}`;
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

    return fallbackTag(version);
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

    if (!git.headIsOnFirstParent(RELEASE_BRANCH)) {
        throw new ReleaseRefusal(
            `Release a commit on origin/${RELEASE_BRANCH}'s own line, such as the merge commit of the version's pull request, not a commit from a branch merged into it.`,
        );
    }
}

/** @returns {never} */
export function refusePlainPublish() {
    throw new ReleaseRefusal('Publish with npm run release, which checks, tests and packs the release, and keep "private": true in package.json.');
}

/**
 * Checks a publish from a machine and answers the dist-tag it goes out under. npm's --tag reaches
 * the script as npm_config_tag, unset for the default, latest.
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
 * Checks, just before a publish from a machine, that latest has not moved to the version or above
 * since the guard read it.
 * @param {{ version: string, distTag: string, latest: string | null }} release
 */
export function recheckLatest({ version, distTag, latest }) {
    if (distTag === 'latest' && latest !== null && compareVersions(version, latest) <= 0) {
        throw new ReleaseRefusal(
            `Publish ${version} with --tag ${fallbackTag(version)}, as the registry's latest moved to ${latest} while the release ran.`,
        );
    }
}

/**
 * Checks a release in the build job and answers the dist-tag it goes out under. The workflow
 * passes the release's tag, GitHub's pre-release flag and the registry's latest version (or none).
 * The checkout fetched every branch, and holds no credentials to fetch again, so origin/0.x is
 * read as it is.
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
 * Checks, in the publish job, the tarball the build job packed, against the release and the
 * registry's latest read just now, and answers the dist-tag to publish it under: the build's
 * DIST_TAG, refused if the guard would no longer choose it. The build job ran dependency code, so
 * the publish job trusts the release event and the registry, not the build's outputs.
 * @param {{ manifest: Record<string, unknown>, env: Env, latest: string | null }} options
 * @returns {string}
 */
export function recheckPackedRelease({ manifest, env, latest }) {
    const { name, version } = manifest;

    if (name !== PACKAGE_NAME || typeof version !== 'string') {
        throw new ReleaseRefusal(`Publish only a tarball of ${PACKAGE_NAME}, not ${String(name)}.`);
    }

    if ('private' in manifest) {
        throw new ReleaseRefusal('Pack the release with node scripts/release-guard.mjs pack, which lifts "private" in the packed copy.');
    }

    if (env.RELEASE_TAG !== `v${version}`) {
        throw new ReleaseRefusal(`Publish the tarball of ${env.RELEASE_TAG ?? 'the release'}, not of ${version}.`);
    }

    const chosen = chooseDistTag({ version, prerelease: env.RELEASE_PRERELEASE === 'true', latest });

    if (chosen !== env.DIST_TAG) {
        throw new ReleaseRefusal(
            `Run the workflow again, as ${version} now goes out under ${chosen}, not the build's ${env.DIST_TAG ?? 'nothing'}, with the registry's latest at ${latest ?? 'none'}.`,
        );
    }

    return chosen;
}

/**
 * Whether to move latest to a version when a pre-release becomes a release. A published version
 * above latest moves it; anything else leaves it, with the reason.
 * @param {{ version: string, published: boolean, latest: string | null }} release
 * @returns {{ move: boolean, reason: string }}
 */
export function planLatestMove({ version, published, latest }) {
    requireVersion(version);

    if (isPrerelease(version)) {
        return { move: false, reason: `Latest stays, as ${version} has a pre-release part.` };
    }

    if (!published) {
        return { move: false, reason: `Latest stays, as ${version} is not published yet, and its published run chooses its dist-tag.` };
    }

    if (latest !== null && compareVersions(version, latest) <= 0) {
        return { move: false, reason: `Latest stays at ${latest}, as ${version} is not above it.` };
    }

    return { move: true, reason: `Latest moves from ${latest ?? 'none'} to ${version}.` };
}

/**
 * Runs npm view against GitHub Packages with the token in one named variable, which the
 * repository's .npmrc (or the publish job's) sends as NODE_AUTH_TOKEN.
 * @param {{ args: string[], name: string, env: Env, run: NpmRunner, tokenVariable: TokenVariable }} options
 */
function viewRegistry({ args, name, env, run, tokenVariable }) {
    const token = env[tokenVariable];

    if (!token) {
        throw new ReleaseRefusal(`Set ${tokenVariable} to a token with read:packages for this one command, so the guard can read the registry.`);
    }

    const scope = name.split('/')[0];

    return run(['view', ...args, `--${scope}:registry=${REGISTRY}`], { ...env, NODE_AUTH_TOKEN: token });
}

/**
 * @param {CommandResult} result
 * @param {TokenVariable} tokenVariable
 */
function registryRefusal(result, tokenVariable) {
    const reason = /\bcode (E\w+)/.exec(result.stderr)?.[1] ?? `exit ${result.status}`;

    return new ReleaseRefusal(`Give npm a token with read:packages in ${tokenVariable}, as the registry would not answer the guard (${reason}).`);
}

/**
 * The version the registry's latest dist-tag names, or null before the first publish.
 * @param {{ name: string, env: Env, run: NpmRunner, tokenVariable: TokenVariable, warn: (message: string) => void }} options
 * @returns {string | null}
 */
export function readRegistryLatest({ name, env, run, tokenVariable, warn }) {
    const result = viewRegistry({ args: [name, 'dist-tags.latest'], name, env, run, tokenVariable });

    if (result.status === 0) {
        return result.stdout.trim() || null;
    }

    if (/\bE404\b/.test(result.stderr)) {
        warn(
            `The registry answered 404 for ${name} to the token in ${tokenVariable}, so the guard takes it as never published; if it is published, that token cannot see it.`,
        );

        return null;
    }

    throw registryRefusal(result, tokenVariable);
}

/**
 * Whether the registry has this version of the package.
 * @param {{ name: string, version: string, env: Env, run: NpmRunner, tokenVariable: TokenVariable, warn: (message: string) => void }} options
 * @returns {boolean}
 */
export function readPublished({ name, version, env, run, tokenVariable, warn }) {
    const result = viewRegistry({ args: [`${name}@${version}`, 'version'], name, env, run, tokenVariable });

    if (result.status === 0) {
        return result.stdout.trim() === version;
    }

    if (/\bE404\b/.test(result.stderr)) {
        warn(`The registry answered 404 for ${name} to the token in ${tokenVariable}, so the guard takes ${version} as not published.`);

        return false;
    }

    throw registryRefusal(result, tokenVariable);
}

/**
 * Packs the package with npm and writes, into destination, a copy of the tarball whose
 * package.json has no "private". npm pack runs the prepare script (a tsup build) even with
 * --ignore-scripts, so run it with no token. package.json on disk is never written.
 * @param {{ destination: string, env: Env, run: NpmRunner }} options
 * @returns {string} the path of the copy
 */
export function packRelease({ destination, env, run }) {
    const scratch = mkdtempSync(join(tmpdir(), 'ui-react-pack-'));

    try {
        const result = run(['pack', '--ignore-scripts', '--pack-destination', scratch], env);

        if (result.status !== 0) {
            const reason = /\bcode (E\w+)/.exec(result.stderr)?.[1] ?? `exit ${result.status}`;

            throw new ReleaseRefusal(`Make npm pack work (it failed with ${reason}), then release again.`);
        }

        const tarballs = readdirSync(scratch).filter((file) => file.endsWith('.tgz'));

        if (tarballs.length !== 1) {
            throw new Error(`npm pack wrote ${tarballs.length} tarballs, not one.`);
        }

        mkdirSync(destination, { recursive: true });

        const target = join(destination, tarballs[0]);

        writeFileSync(target, liftPrivate(readFileSync(join(scratch, tarballs[0]))));

        return target;
    } finally {
        rmSync(scratch, { recursive: true, force: true });
    }
}

/**
 * Reads git through runGit, which the tests replace.
 * @param {GitRunner} runGit
 * @returns {GitReader}
 */
export function createRepositoryGit(runGit) {
    /** @param {string[]} args */
    const output = (args) => {
        const result = runGit(args);

        if (result.status !== 0) {
            throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
        }

        return result.stdout;
    };

    /** @param {string} text */
    const lines = (text) =>
        text
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);

    return {
        status: () => output(['status', '--porcelain']),
        tagsAtHead: () => lines(output(['tag', '--points-at', 'HEAD'])),
        fetch: (branch) => void output(['fetch', '--quiet', 'origin', branch]),
        headIsOnFirstParent: (branch) => {
            const head = output(['rev-parse', 'HEAD']).trim();

            return lines(output(['rev-list', '--first-parent', `refs/remotes/origin/${branch}`])).includes(head);
        },
    };
}

/** @type {GitReader} */
export const repositoryGit = createRepositoryGit((args) => {
    const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
});

/**
 * npm's arguments for spawnSync: through npm's own script when npm runs this one (npm run release
 * sets npm_execpath), which needs no shell, else npm from PATH.
 * @param {string[]} args
 * @param {Env} env
 * @returns {[string, string[], boolean]}
 */
export function npmCommand(args, env) {
    const cli = env.npm_execpath;

    if (cli && /\.c?js$/.test(cli)) {
        return [process.execPath, [cli, ...args], false];
    }

    // npm is npm.cmd on Windows, which Node runs only through a shell.
    return ['npm', args, process.platform === 'win32'];
}

/** @type {NpmRunner} */
export function runNpm(args, env) {
    const [command, commandArgs, shell] = npmCommand(args, env);
    const result = spawnSync(command, commandArgs, { encoding: 'utf8', env, shell });

    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? result.error?.message ?? '' };
}

/**
 * The one tarball in a folder.
 * @param {string} directory
 */
function tarballIn(directory) {
    const tarballs = readdirSync(directory).filter((file) => file.endsWith('.tgz'));

    if (tarballs.length !== 1) {
        throw new ReleaseRefusal(`Put one tarball in ${directory}, not ${tarballs.length}.`);
    }

    return join(directory, tarballs[0]);
}

function readManifest() {
    const { name, version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

    return { name: String(name), version: String(version) };
}

/**
 * @param {string | undefined} mode
 * @param {string | undefined} directory
 */
function main(mode, directory) {
    const env = process.env;
    /** @param {string} message */
    const warn = (message) => console.error(env.GITHUB_ACTIONS === 'true' ? `::warning::${message}` : `release-guard: ${message}`);

    if (mode === 'prepublish') {
        refusePlainPublish();
    } else if (mode === 'latest') {
        const { name } = readManifest();
        const latest = readRegistryLatest({ name, env, run: runNpm, tokenVariable: 'PACKAGES_READ_TOKEN', warn }) ?? 'none';

        console.log(`latest=${latest}`);
        console.error(`release-guard: the registry's latest ${name} is ${latest}.`);
    } else if (mode === 'ci') {
        const { name, version } = readManifest();
        const tag = guardRelease({ version, git: repositoryGit, env });

        console.log(`dist-tag=${tag}`);
        console.error(`release-guard: ${name}@${version} goes out under the ${tag} dist-tag.`);
    } else if (mode === 'pack' && directory) {
        console.error(`release-guard: packed ${packRelease({ destination: directory, env, run: runNpm })}, with "private" lifted.`);
    } else if (mode === 'recheck' && directory) {
        const tarball = tarballIn(directory);
        const manifest = readPackedManifest(readFileSync(tarball));
        const latest = readRegistryLatest({ name: PACKAGE_NAME, env, run: runNpm, tokenVariable: 'NODE_AUTH_TOKEN', warn });
        const tag = recheckPackedRelease({ manifest, env, latest });

        console.log(tarball);
        console.error(`release-guard: ${PACKAGE_NAME}@${String(manifest.version)} still goes out under ${tag}, with latest at ${latest ?? 'none'}.`);
    } else if (mode === 'move-latest') {
        const { name, version } = readManifest();

        if (env.RELEASE_TAG !== `v${version}`) {
            throw new ReleaseRefusal(`Move latest for the release tagged v${version}, package.json's version, not ${env.RELEASE_TAG ?? 'no tag'}.`);
        }

        const read = { name, env, run: runNpm, tokenVariable: /** @type {TokenVariable} */ ('NODE_AUTH_TOKEN'), warn };
        const plan = planLatestMove({
            version,
            published: readPublished({ ...read, version }),
            latest: readRegistryLatest(read),
        });

        console.error(`release-guard: ${plan.reason}`);

        if (plan.move) {
            const result = runNpm(['dist-tag', 'add', `${name}@${version}`, 'latest', `--${name.split('/')[0]}:registry=${REGISTRY}`], env);

            process.stderr.write(result.stderr);

            if (result.status !== 0) {
                throw new ReleaseRefusal(`Move latest to ${version} by hand with npm dist-tag add, as npm failed with exit ${result.status}.`);
            }
        }
    } else {
        throw new Error(`Run the guard with prepublish, latest, ci, pack <dir>, recheck <dir> or move-latest, not ${mode ?? 'nothing'}.`);
    }
}

/**
 * Runs main when this file is the command Node runs, not when a test or another script imports
 * it, and prints a refusal as one line (a GitHub error in Actions). Node gives import.meta.url the
 * file's real path.
 * @param {string} metaUrl
 * @param {() => void} run
 */
export function runAsCommand(metaUrl, run) {
    if (!process.argv[1] || realpathSync(process.argv[1]) !== fileURLToPath(metaUrl)) {
        return;
    }

    try {
        run();
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        console.error(process.env.GITHUB_ACTIONS === 'true' ? `::error::${message}` : `release-guard: ${message}`);
        process.exitCode = 1;
    }
}

runAsCommand(import.meta.url, () => main(process.argv[2], process.argv[3]));
