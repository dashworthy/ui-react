// @ts-check
// Refuses to publish @dashworthy/ui-react from anything but a commit on 0.x's first-parent line
// that has the tag v and package.json's version, and chooses the dist-tag it goes out under: next
// for a pre-release, latest for a version above the registry's latest, and the line's own tag
// (release-0.<minor> while the major is 0, release-<major> from 1.0 on) for any other version. So
// latest never moves backwards, and next and a line's tag only move forward. A version that goes
// out under latest also moves its line's tag forward, so release-0.2 names 0.2.0 from its release.
//
// package.json keeps "private": true, so a plain npm publish refuses. A release goes out as a
// tarball from npm pack, checked and rebuilt by release-tarball.mjs with "private" lifted. npm
// gets it as an absolute path: npm reads a relative path such as release/x.tgz as a GitHub
// repository, which it would clone, build and publish. Every npm command that holds a token runs
// in a fresh folder that is also its --prefix, so npm loads no project .npmrc from a folder above
// it, with a fresh user config of two lines, an empty global config, no npm_config_ variables and
// a PATH without node_modules/.bin, and the publish with --ignore-scripts.
//
//   node scripts/release-guard.mjs prepublish        prepublishOnly: refuses a plain npm publish
//   node scripts/release-guard.mjs registry          the build job, with a read-only token in
//                                                    PACKAGES_READ_TOKEN: prints registry=<json>
//   node scripts/release-guard.mjs ci                the build job, before npm ci, with no token:
//                                                    checks the release and its commit
//   node scripts/release-guard.mjs clean             the build job, after npm test: checks that
//                                                    the working tree is still clean
//   node scripts/release-guard.mjs publish <dir>     the publish job, in its own checkout, with
//                                                    NODE_AUTH_TOKEN: reads the release's
//                                                    pre-release flag from GitHub, then checks and
//                                                    publishes the tarball in <dir>
//   node scripts/release-guard.mjs check-latest      the check-latest job, with a read-only token
//                                                    in PACKAGES_READ_TOKEN: prints move=true when
//                                                    latest must move to a release that was a
//                                                    pre-release
//   node scripts/release-guard.mjs move-latest       the move-latest job, in its own checkout, with
//                                                    NODE_AUTH_TOKEN: moves latest
//
// node scripts/release.mjs publishes from a machine with the same checks. git runs in the
// checkout above scripts/, whatever folder the guard starts in, with no variable that points it at
// another repository. The checks take their git, environment and npm as arguments, so the tests need no real
// repository or registry. This file and release-tarball.mjs import only Node's own modules, so
// they run before npm ci, and in the jobs that hold the write token, which run no npm ci.

import { spawnSync } from 'node:child_process';
import { accessSync, closeSync, constants, fstatSync, lstatSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalRelease, RELEASE_FILES, ReleaseRefusal } from './release-tarball.mjs';

export { ReleaseRefusal };

export const PACKAGE_NAME = '@dashworthy/ui-react';
export const RELEASE_BRANCH = '0.x';
export const REGISTRY = 'https://npm.pkg.github.com';

const TOKEN_VARIABLES = ['NODE_AUTH_TOKEN', 'PACKAGES_READ_TOKEN', 'GITHUB_TOKEN', 'GH_TOKEN', 'NPM_TOKEN'];

/** @typedef {Record<string, string | undefined>} Env */

/**
 * @typedef {object} GitReader
 * @property {() => string} status `git status --porcelain`, untracked files included: empty when the working tree is clean
 * @property {() => string[]} tagsAtHead the tags on HEAD
 * @property {(branch: string) => void} fetch fetches origin's branch into refs/remotes/origin/<branch>; throws when it fails
 * @property {(branch: string) => boolean} headIsOnFirstParent whether HEAD is on origin/<branch>'s
 *   first-parent line: a commit made on the branch or a merge into it, not one from a merged branch
 * @property {(file: string) => void} archive writes HEAD's tree to file, as a tar
 */

/** @typedef {{ status: number | null, stdout: string, stderr: string }} CommandResult */
/** @typedef {(args: string[]) => CommandResult} GitRunner */
/** @typedef {(args: string[], env: Env, cwd?: string) => CommandResult} NpmRunner */
/** @typedef {'NODE_AUTH_TOKEN' | 'PACKAGES_READ_TOKEN'} TokenVariable */
/** @typedef {{ distTags: Record<string, string>, versions: string[] }} Registry */
/** @typedef {(text: string) => void} Writer where npm's own output goes */
/** @typedef {(url: string, init: RequestInit) => Promise<Response>} Fetch */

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

/** Whether a version has a pre-release part; build metadata (+…) is not one. @param {string} version */
function isPrerelease(version) {
    return (parseVersion(version)?.pre.length ?? 0) > 0;
}

/**
 * The dist-tag of a version's line: release-0.<minor> while the major is 0, where each minor
 * version can break, and release-<major> from 1.0 on. npm refuses a dist-tag that is a valid
 * semver range, such as v0, 0.x or 0.2, and accepts these.
 * @param {string} version
 */
function lineTag(version) {
    const [major, minor] = version.split('.');

    return major === '0' ? `release-0.${minor}` : `release-${major}`;
}

/**
 * Refuses a version at or below the one a dist-tag names, as next and a line's tag only move forward.
 * @param {string} version
 * @param {string} tag
 * @param {Registry} registry
 */
function requireForward(version, tag, registry) {
    const current = registry.distTags[tag];

    if (current && compareVersions(version, current) <= 0) {
        throw new ReleaseRefusal(`Release a version above ${current}, which ${tag} names, as ${tag === 'next' ? 'next' : "a line's dist-tag"} only moves forward.`);
    }
}

/**
 * The dist-tag a release goes out under. Refuses a version the registry has, and one at or below
 * the version that next or its line's dist-tag names, which only move forward.
 * @param {{ version: string, prerelease: boolean, registry: Registry }} release
 * @returns {string}
 */
export function chooseDistTag({ version, prerelease, registry }) {
    if (registry.versions.includes(version)) {
        throw new ReleaseRefusal(`Release a new version, as the registry already has ${version}.`);
    }

    if (prerelease || isPrerelease(version)) {
        requireForward(version, 'next', registry);

        return 'next';
    }

    const latest = registry.distTags.latest;

    if (!latest || compareVersions(version, latest) > 0) {
        return 'latest';
    }

    const line = lineTag(version);

    requireForward(version, line, registry);

    return line;
}

/** @param {string} version */
function requireVersion(version) {
    if (!parseVersion(version)) {
        throw new ReleaseRefusal(`Set package.json's version to a semantic version such as 0.2.0, not ${version}.`);
    }
}

/**
 * Every mode releases this one package, whose name the fresh npm config's scope line is made from.
 * @param {string} name
 */
export function requirePackageName(name) {
    if (name !== PACKAGE_NAME) {
        throw new ReleaseRefusal(`Release only ${PACKAGE_NAME}, not ${name}.`);
    }
}

/**
 * @param {{ version: string, env: Env }} release
 */
function requireReleaseTag({ version, env }) {
    if (env.RELEASE_TAG !== `v${version}`) {
        throw new ReleaseRefusal(`Publish the release with the tag v${version}, package.json's version${env.RELEASE_TAG ? `, not ${env.RELEASE_TAG}` : ''}.`);
    }
}

/** @param {GitReader} git */
export function checkWorkingTree(git) {
    if (git.status().trim() !== '') {
        throw new ReleaseRefusal('Find out what changed the working tree, and release from a clean one, as the install or the tests changed or added files.');
    }
}

/**
 * @param {{ version: string, git: GitReader, fetch: boolean, clean: boolean }} options
 */
function checkCommit({ version, git, fetch, clean }) {
    const tag = `v${version}`;

    if (clean && git.status().trim() !== '') {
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
    throw new ReleaseRefusal(
        'Publish with node scripts/release.mjs in a fresh clone, which checks, builds and packs the release, and keep "private": true in package.json.',
    );
}

/**
 * Checks a publish from a machine and answers its dist-tag: the one the guard chooses, which
 * node scripts/release.mjs --tag must name unless it is latest. --tag next marks a pre-release.
 * @param {{ version: string, git: GitReader, tag: string, registry: Registry }} options
 * @returns {string}
 */
export function guardPublish({ version, git, tag, registry }) {
    requireVersion(version);
    checkCommit({ version, git, fetch: true, clean: true });

    const chosen = chooseDistTag({ version, prerelease: tag === 'next', registry });

    if (tag === chosen) {
        return chosen;
    }

    if (chosen === 'next') {
        throw new ReleaseRefusal(`Publish the pre-release ${version} with --tag next, so latest stays on a release.`);
    }

    throw new ReleaseRefusal(
        `Publish ${version} with --tag ${chosen}, not ${tag}, as the registry's latest is ${registry.distTags.latest ?? 'none'}${chosen === 'latest' ? '' : ' and latest never moves back'}.`,
    );
}

/**
 * The registry's state that the build job's registry read printed.
 * @param {string | undefined} text
 * @returns {Registry}
 */
function parseRegistry(text) {
    try {
        const { distTags, versions } = JSON.parse(text ?? '');

        if (distTags && typeof distTags === 'object' && Array.isArray(versions)) {
            return { distTags, versions };
        }
    } catch {
        // Refused below.
    }

    throw new ReleaseRefusal(`Pass the registry read's output in RELEASE_REGISTRY, not ${text || 'nothing'}.`);
}

/**
 * Checks a release in the build job, before npm ci, and answers the dist-tag it would go out
 * under now. The workflow passes the release's tag, GitHub's pre-release flag and the registry's
 * state. The checkout fetched every branch, and holds no credentials to fetch again, so origin/0.x
 * is read as it is.
 * @param {{ version: string, git: GitReader, env: Env }} options
 * @returns {string}
 */
export function guardRelease({ version, git, env }) {
    requireVersion(version);
    requireReleaseTag({ version, env });
    checkCommit({ version, git, fetch: false, clean: true });

    return chooseDistTag({ version, prerelease: env.RELEASE_PRERELEASE === 'true', registry: parseRegistry(env.RELEASE_REGISTRY) });
}

/**
 * The environment with no token in it.
 * @param {Env} env
 * @returns {Env}
 */
export function withoutTokens(env) {
    return Object.fromEntries(Object.entries(env).filter(([key]) => !TOKEN_VARIABLES.includes(key.toUpperCase())));
}

/**
 * PATH without any folder inside a node_modules folder, and without a relative folder. npm run
 * puts node_modules/.bin first, where a dependency's bin named git, docker, npm or node would run
 * in place of the real one.
 * @param {string | undefined} path
 */
export function safePath(path) {
    return (path ?? '')
        .split(delimiter)
        .filter((folder) => folder !== '' && (isAbsolute(folder) || win32.isAbsolute(folder)) && !/(^|[\\/])node_modules([\\/]|$)/i.test(folder))
        .join(delimiter);
}

/**
 * The environment with PATH made safe, under the one key PATH. Windows names it Path: process.env
 * finds it under any case there, but a copy of it is a plain object, which does not, and Windows
 * finds a child's PATH under any case. On POSIX, PATH is the one that counts.
 * @param {Env} env
 * @returns {Env}
 */
export function withSafePath(env) {
    const entries = Object.entries(env);
    const key = 'PATH' in env ? 'PATH' : entries.find(([name]) => name.toUpperCase() === 'PATH')?.[0];
    const rest = Object.fromEntries(entries.filter(([name]) => name.toUpperCase() !== 'PATH'));

    return key === undefined ? rest : { ...rest, PATH: safePath(env[key]) };
}

/**
 * The absolute path of a program from the first folder of a safe PATH that has it.
 * @param {string} name
 * @param {string | undefined} path
 * @param {string} [platform]
 */
export function findExecutable(name, path, platform = process.platform) {
    const extensions = platform === 'win32' ? (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [''];

    for (const folder of safePath(path).split(delimiter).filter(Boolean)) {
        for (const extension of extensions) {
            const file = join(folder, `${name}${extension}`);

            try {
                accessSync(file, constants.X_OK);

                if (lstatSync(file).isDirectory()) {
                    continue;
                }

                return file;
            } catch {
                // Not here: the next folder.
            }
        }
    }

    throw new ReleaseRefusal(`Install ${name}, or put it on PATH outside any node_modules folder, as the release runs no ${name} from a dependency.`);
}

/**
 * Runs npm against GitHub Packages with one token, in a fresh folder that holds its only config:
 * a user config with the scope's registry and the auth line, and an empty global config. The folder
 * is also npm's --prefix, so npm takes no folder above it as the project, and loads no .npmrc
 * there. It hands npm none of the caller's npm_config_ variables, which npm run sets from the
 * user's own config, puts the scope's registry on the command line, which publishConfig cannot
 * override, and gives npm a PATH without node_modules/.bin.
 * @param {{ args: string[], name: string, env: Env, run: NpmRunner, tokenVariable: TokenVariable }} options
 */
export function registryNpm({ args, name, env, run, tokenVariable }) {
    const token = env[tokenVariable];

    if (!token) {
        throw new ReleaseRefusal(`Set ${tokenVariable} to the token for this one command, so the guard can reach the registry.`);
    }

    const scope = name.split('/')[0];
    const folder = mkdtempSync(join(tmpdir(), 'ui-react-npm-'));

    try {
        const userconfig = join(folder, 'npmrc');
        const globalconfig = join(folder, 'global-npmrc');

        writeFileSync(userconfig, `${scope}:registry=${REGISTRY}\n//npm.pkg.github.com/:_authToken=\${NODE_AUTH_TOKEN}\n`);
        writeFileSync(globalconfig, '');

        const quiet = Object.fromEntries(Object.entries(withSafePath(withoutTokens(env))).filter(([key]) => !/^npm_/i.test(key)));

        return run(
            [...args, '--prefix', folder, '--userconfig', userconfig, '--globalconfig', globalconfig, `--${scope}:registry=${REGISTRY}`],
            { ...quiet, NODE_AUTH_TOKEN: token },
            folder,
        );
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}

/**
 * @param {CommandResult} result
 */
function npmError(result) {
    return /\bcode (E\w+)/.exec(result.stderr)?.[1] ?? `exit ${result.status}`;
}

/**
 * The package's dist-tags and versions, or null when the registry answers 404: before the first
 * publish, and also for a token that cannot see the package.
 * @param {{ name: string, env: Env, run: NpmRunner, tokenVariable: TokenVariable }} options
 * @returns {Registry | null}
 */
export function readRegistry({ name, env, run, tokenVariable }) {
    requirePackageName(name);

    const result = registryNpm({ args: ['view', name, 'dist-tags', 'versions', '--json'], name, env, run, tokenVariable });

    if (result.status !== 0) {
        if (/\bE404\b/.test(result.stderr)) {
            return null;
        }

        throw new ReleaseRefusal(`Give npm a token with read:packages in ${tokenVariable}, as the registry would not answer the guard (${npmError(result)}).`);
    }

    let data;

    try {
        data = JSON.parse(result.stdout || '{}');
    } catch {
        throw new ReleaseRefusal(`Read npm view's output for ${name}, as it is not JSON.`);
    }

    const distTags = data['dist-tags'] ?? {};
    const versions = [data.versions ?? []].flat();

    if (typeof distTags !== 'object' || !versions.every((version) => typeof version === 'string')) {
        throw new ReleaseRefusal(`Read npm view's output for ${name}, as it has no dist-tags or versions the guard can read.`);
    }

    return { distTags, versions };
}

/**
 * The registry's state for a publish. A 404 counts as never published only when the run says this
 * is the first publish, and a first publish of a package the registry has is refused, so the
 * switch goes off after it.
 * @param {{ name: string, registry: Registry | null, firstPublish: boolean, tokenVariable: TokenVariable }} options
 * @returns {Registry}
 */
export function requireRegistry({ name, registry, firstPublish, tokenVariable }) {
    if (registry === null && !firstPublish) {
        throw new ReleaseRefusal(
            `Set the repository variable RELEASE_FIRST_PUBLISH to true, or run node scripts/release.mjs --first-publish, only for the first publish of ${name}, as the registry answered 404 to the token in ${tokenVariable}, which a token without access also gets.`,
        );
    }

    if (registry !== null && firstPublish) {
        throw new ReleaseRefusal(`Delete the repository variable RELEASE_FIRST_PUBLISH, or drop --first-publish, as the registry already has ${name}.`);
    }

    return registry ?? { distTags: {}, versions: [] };
}

/**
 * A tarball path for npm: an absolute one, which npm reads as a file. npm reads a relative path
 * such as release/x.tgz as a GitHub repository.
 * @param {string} path
 */
export function requireAbsolutePath(path) {
    if (!isAbsolute(path)) {
        throw new ReleaseRefusal(`Give npm the tarball's absolute path, not ${path}, which npm could read as a GitHub repository.`);
    }

    return path;
}

/**
 * Reads a regular file and nothing else: no link, which would read another file, and no pipe or
 * device, which could hang. It opens the file without following a link and without waiting, then
 * checks what it opened.
 * @param {string} path
 * @param {string} what the file, as a refusal names it
 * @returns {Buffer}
 */
function readRegularFile(path, what) {
    if (!lstatSync(path).isFile()) {
        throw new ReleaseRefusal(`Make ${what} a plain file, not a link, a folder or a pipe.`);
    }

    const descriptor = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));

    try {
        if (!fstatSync(descriptor).isFile()) {
            throw new ReleaseRefusal(`Make ${what} a plain file, not a link, a folder or a pipe.`);
        }

        return readFileSync(descriptor);
    } finally {
        closeSync(descriptor);
    }
}

/**
 * The one tarball in a folder: its absolute path and its bytes. The build that wrote the folder ran
 * dependency code, so the tarball must be a plain file.
 * @param {string} directory
 * @returns {{ path: string, data: Buffer }}
 */
export function readTarball(directory) {
    const tarballs = readdirSync(directory).filter((file) => file.endsWith('.tgz'));

    if (tarballs.length !== 1) {
        throw new ReleaseRefusal(`Put one tarball in ${directory}, not ${tarballs.length}.`);
    }

    const path = resolve(directory, tarballs[0]);

    return { path, data: readRegularFile(path, `the tarball ${tarballs[0]}`) };
}

/**
 * The release's files from git, read from the root of a checkout where no npm has run:
 * package.json, and each other one of RELEASE_FILES that git has.
 * @param {string} root
 * @returns {Record<string, Buffer>}
 */
export function readReleaseFiles(root) {
    /** @type {Record<string, Buffer>} */
    const files = {};

    for (const path of RELEASE_FILES) {
        try {
            lstatSync(join(root, path));
        } catch {
            if (path === 'package.json') {
                throw new ReleaseRefusal(`Run the release from a checkout with package.json, not ${root}.`);
            }

            continue;
        }

        files[path] = readRegularFile(join(root, path), path);
    }

    return files;
}

/**
 * Publishes a checked tarball: written to a fresh folder, and handed to npm as an absolute path with
 * --ignore-scripts, through registryNpm's config.
 * @param {{ name: string, version: string, tarball: Buffer, distTag: string, env: Env, run: NpmRunner, log: (message: string) => void, write: Writer }} options
 */
export function publishTarball({ name, version, tarball, distTag, env, run, log, write }) {
    const folder = mkdtempSync(join(tmpdir(), 'ui-react-publish-'));

    try {
        const file = requireAbsolutePath(resolve(folder, `${name.slice(1).replace('/', '-')}-${version}.tgz`));

        writeFileSync(file, tarball);
        log(`npm publish ${file} --ignore-scripts --tag ${distTag}`);

        const result = registryNpm({ args: ['publish', file, '--ignore-scripts', '--tag', distTag], name, env, run, tokenVariable: 'NODE_AUTH_TOKEN' });

        write(result.stdout);
        write(result.stderr);

        if (result.status !== 0) {
            throw new ReleaseRefusal(`Read npm publish's error above, as it did not publish ${name}@${version} (${npmError(result)}).`);
        }
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}

/**
 * After a version goes out under latest, or latest moves to it: its line's dist-tag moves to it
 * too, unless it names a higher version, so npm install <name>@release-0.2 works from 0.2.0 on.
 * @param {{ name: string, version: string, registry: Registry, env: Env, run: NpmRunner, log: (message: string) => void, write: Writer }} options
 */
export function moveLineTag({ name, version, registry, env, run, log, write }) {
    const line = lineTag(version);
    const current = registry.distTags[line];

    if (current && compareVersions(version, current) <= 0) {
        log(`${line} stays at ${current}, as it only moves forward.`);

        return;
    }

    const result = registryNpm({ args: ['dist-tag', 'add', `${name}@${version}`, line], name, env, run, tokenVariable: 'NODE_AUTH_TOKEN' });

    write(result.stderr);

    if (result.status !== 0) {
        throw new ReleaseRefusal(`Run npm dist-tag add ${name}@${version} ${line} by hand, as latest names ${version} and npm could not move ${line} (${npmError(result)}).`);
    }

    log(`${line} moves from ${current ?? 'none'} to ${version}.`);
}

/**
 * Whether GitHub marks the release as a pre-release now: the publish job asks under the lock, as
 * a release unmarked while it built sends released at once, and move-latest finds it unpublished.
 * It asks GitHub's API, from GITHUB_API_URL and GITHUB_REPOSITORY, which the runner sets, with the
 * job's token, which can read the repository's contents, and follows no redirect.
 * @param {{ env: Env, fetch: Fetch }} options
 * @returns {Promise<boolean>}
 */
export async function readReleasePrerelease({ env, fetch }) {
    const { RELEASE_TAG: tag, GITHUB_REPOSITORY: repository, NODE_AUTH_TOKEN: token } = env;
    const api = env.GITHUB_API_URL ?? 'https://api.github.com';

    if (!tag || !repository || !token) {
        throw new ReleaseRefusal('Run the publish job with RELEASE_TAG, GITHUB_REPOSITORY and NODE_AUTH_TOKEN set, so it can read the release from GitHub.');
    }

    let url;

    try {
        url = new URL(`${api.replace(/\/+$/, '')}/repos/${repository}/releases/tags/${encodeURIComponent(tag)}`);
    } catch {
        throw new ReleaseRefusal(`Set GITHUB_API_URL to GitHub's API address, not ${api}.`);
    }

    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) {
        throw new ReleaseRefusal(`Set GITHUB_API_URL to an https address, not ${api}, as the job's token goes with the request.`);
    }

    const response = await fetch(url.href, {
        method: 'GET',
        redirect: 'error',
        headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28', 'user-agent': 'ui-react-release-guard' },
    });

    if (response.status !== 200) {
        throw new ReleaseRefusal(`Check that the release ${tag} is still published on GitHub, as GitHub answered ${response.status} when the publish job read it.`);
    }

    const release = await response.json().catch(() => null);

    if (!release || release.tag_name !== tag || typeof release.prerelease !== 'boolean') {
        throw new ReleaseRefusal(`Re-run the publish job, as GitHub's answer for the release ${tag} had no pre-release flag for it.`);
    }

    return release.prerelease;
}

/**
 * The publish job: in its own checkout of the release commit, where no npm has run, under the
 * publish lock. Checks the tag and the first-parent line again, reads the registry, chooses the
 * dist-tag now from the release's pre-release flag as GitHub has it now, checks and rebuilds the
 * build's tarball against the release's files from this checkout, and publishes it. A release that
 * went out while this one built changes the dist-tag it chooses, not whether it publishes.
 * @param {{
 *   directory: string,
 *   files: Record<string, string | Buffer>,
 *   env: Env,
 *   prerelease: boolean,
 *   git: GitReader,
 *   run: NpmRunner,
 *   log: (message: string) => void,
 *   write: Writer,
 * }} options
 * @returns {string} the dist-tag
 */
export function publishFromCheckout({ directory, files, env, prerelease, git, run, log, write }) {
    const { name, version } = JSON.parse(String(files['package.json']));

    requirePackageName(name);
    requireVersion(version);
    requireReleaseTag({ version, env });
    // A sparse checkout: git status would fetch the blobs it lacks, with no credentials to fetch them.
    checkCommit({ version, git, fetch: false, clean: false });

    const tarball = canonicalRelease(readTarball(directory).data, files);
    const tokenVariable = 'NODE_AUTH_TOKEN';
    const registry = requireRegistry({
        name,
        registry: readRegistry({ name, env, run, tokenVariable }),
        firstPublish: env.RELEASE_FIRST_PUBLISH === 'true',
        tokenVariable,
    });

    if (String(prerelease) !== (env.RELEASE_PRERELEASE ?? 'false')) {
        log(`The release was ${env.RELEASE_PRERELEASE === 'true' ? '' : 'not '}a pre-release when it was published, and GitHub now has it as ${prerelease ? 'one' : 'a release'}, which the dist-tag follows.`);
    }

    const distTag = chooseDistTag({ version, prerelease, registry });

    log(`${name}@${version} goes out under ${distTag}, with latest at ${registry.distTags.latest ?? 'none'}.`);
    publishTarball({ name, version, tarball, distTag, env, run, log, write });

    if (distTag === 'latest') {
        moveLineTag({ name, version, registry, env, run, log, write });
    }

    return distTag;
}

/**
 * Whether to move latest to a version when a pre-release becomes a release. A published version
 * above latest moves it; anything else leaves it, with the reason. A version above latest that is
 * not published yet is pending: its own published run may still be building it.
 * @param {{ version: string, registry: Registry | null }} release
 * @returns {{ move: boolean, published: boolean, pending: boolean, reason: string }} pending: above latest, or with no latest, and not published yet
 */
export function planLatestMove({ version, registry }) {
    requireVersion(version);

    const published = registry !== null && registry.versions.includes(version);
    const latest = registry?.distTags.latest ?? null;

    if (isPrerelease(version)) {
        return { move: false, published, pending: false, reason: `Latest stays, as ${version} has a pre-release part.` };
    }

    // Before the check for a published version: a backport is below latest whether or not its
    // build has finished, and latest never moves to it.
    if (latest !== null && compareVersions(version, latest) <= 0) {
        return { move: false, published, pending: false, reason: `Latest stays at ${latest}, as ${version} is not above it.` };
    }

    if (!published) {
        return {
            move: false,
            published,
            pending: true,
            reason: `Latest stays, as ${version} is not published yet: once it is, re-run all jobs in this run if latest is not at ${version} by then.`,
        };
    }

    return { move: true, published, pending: false, reason: `Latest moves from ${latest ?? 'none'} to ${version}.` };
}

/**
 * The check-latest job, when a release stops being a pre-release: with no lock and the read-only
 * token, whether the move-latest job, which takes the lock, must run. GitHub also sends released
 * for every release published as a release, for which latest stays.
 * @param {{ packageJson: string, env: Env, git: GitReader, run: NpmRunner, log: (message: string) => void, warn: (message: string) => void }} options
 */
export function checkLatestMove({ packageJson, env, git, run, log, warn }) {
    const { name, version } = JSON.parse(packageJson);

    requirePackageName(name);
    requireVersion(version);
    requireReleaseTag({ version, env });
    checkCommit({ version, git, fetch: false, clean: false });

    const plan = planLatestMove({ version, registry: readRegistry({ name, env, run, tokenVariable: 'PACKAGES_READ_TOKEN' }) });

    (plan.pending ? warn : log)(plan.reason);

    return plan;
}

/**
 * The move-latest job: in its own checkout of the release commit, under the publish lock. It reads
 * the registry again, as it may have changed since the check, and moves latest and the version's
 * line tag.
 * @param {{ packageJson: string, env: Env, git: GitReader, run: NpmRunner, log: (message: string) => void, write: Writer }} options
 */
export function moveLatest({ packageJson, env, git, run, log, write }) {
    const { name, version } = JSON.parse(packageJson);

    requirePackageName(name);
    requireVersion(version);
    requireReleaseTag({ version, env });
    checkCommit({ version, git, fetch: false, clean: false });

    const registry = readRegistry({ name, env, run, tokenVariable: 'NODE_AUTH_TOKEN' });
    const plan = planLatestMove({ version, registry });

    log(plan.reason);

    if (plan.move && registry) {
        const result = registryNpm({ args: ['dist-tag', 'add', `${name}@${version}`, 'latest'], name, env, run, tokenVariable: 'NODE_AUTH_TOKEN' });

        write(result.stderr);

        if (result.status !== 0) {
            throw new ReleaseRefusal(`Move latest to ${version} by hand with npm dist-tag add, as npm failed (${npmError(result)}).`);
        }

        moveLineTag({ name, version, registry, env, run, log, write });
    }

    return plan;
}

/**
 * The build job's registry read: one line for $GITHUB_OUTPUT, registry=<json>. A 404 refuses
 * unless RELEASE_FIRST_PUBLISH is true.
 * @param {{ packageJson: string, env: Env, run: NpmRunner }} options
 */
export function registryOutput({ packageJson, env, run }) {
    const { name } = JSON.parse(packageJson);
    const tokenVariable = 'PACKAGES_READ_TOKEN';

    requirePackageName(name);

    const registry = requireRegistry({ name, registry: readRegistry({ name, env, run, tokenVariable }), firstPublish: env.RELEASE_FIRST_PUBLISH === 'true', tokenVariable });

    return `registry=${JSON.stringify(registry)}`;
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
        status: () => output(['status', '--porcelain', '--untracked-files=normal']),
        tagsAtHead: () => lines(output(['tag', '--points-at', 'HEAD'])),
        fetch: (branch) => void output(['fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`]),
        headIsOnFirstParent: (branch) => {
            const head = output(['rev-parse', 'HEAD']).trim();

            return lines(output(['rev-list', '--first-parent', `refs/remotes/origin/${branch}`])).includes(head);
        },
        archive: (file) => void output(['archive', '--format=tar', `--output=${file}`, 'HEAD']),
    };
}

// Variables that point git at another repository, index or object store than the folder it runs in,
// and GIT_CEILING_DIRECTORIES, which repositoryGitAt sets itself, under one key.
const GIT_LOCATION_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_CEILING_DIRECTORIES'];

/**
 * git's arguments and environment: no token, no fsmonitor or hook, which a git config could name
 * to run a program whenever git status or git fetch runs, no variable that points git elsewhere,
 * and a PATH without node_modules/.bin. A git config can still name other programs: filter
 * drivers, which git status and git archive run, and core.sshCommand and credential helpers,
 * which git fetch runs. Those are why a release from a machine runs in a fresh clone.
 * @param {string[]} args
 * @param {Env} env
 */
export function gitCommand(args, env) {
    const located = Object.fromEntries(Object.entries(withoutTokens(env)).filter(([key]) => !GIT_LOCATION_VARIABLES.includes(key.toUpperCase())));

    return { args: ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args], env: withSafePath(located) };
}

/**
 * git in one checkout: it runs in that folder, whatever folder this process started in, and with
 * GIT_CEILING_DIRECTORIES set to the folder above it, so it never looks for a repository there. A
 * checkout with no .git of its own, such as a copy inside another repository, gets no repository.
 * @param {string} root
 * @returns {GitReader}
 */
export function repositoryGitAt(root) {
    const ceiling = dirname(realpathSync(root));

    return createRepositoryGit((args) => {
        const command = gitCommand(args, process.env);
        const env = { ...command.env, GIT_CEILING_DIRECTORIES: ceiling };
        const result = spawnSync(findExecutable('git', command.env.PATH), command.args, { cwd: root, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });

        return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? result.error?.message ?? '' };
    });
}

/**
 * npm's command for spawnSync, which never needs a shell: npm's own script with Node when npm runs
 * this one (npm run sets npm_execpath), the npm-cli.js beside Node on Windows, else npm from PATH.
 * npm is npm.cmd on Windows, which only a shell runs, and a shell would split a path with a space.
 * @param {string[]} args
 * @param {Env} env
 * @param {string} [platform]
 * @param {string} [execPath]
 * @returns {[string, string[]]}
 */
export function npmCommand(args, env, platform = process.platform, execPath = process.execPath) {
    const cli = env.npm_execpath;

    if (cli && /\.c?js$/.test(cli)) {
        return [execPath, [cli, ...args]];
    }

    if (platform === 'win32') {
        return [execPath, [win32.join(win32.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), ...args]];
    }

    return ['npm', args];
}

/**
 * Runs npm with the environment it is given, npm itself from the first folder of its safe PATH.
 * @type {NpmRunner}
 */
export function runNpm(args, env, cwd) {
    const [command, commandArgs] = npmCommand(args, process.env);
    const program = command === 'npm' ? findExecutable('npm', env.PATH) : command;
    const result = spawnSync(program, commandArgs, { encoding: 'utf8', env, cwd, maxBuffer: 64 * 1024 * 1024 });

    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? result.error?.message ?? '' };
}

// The checkout's root, above scripts/: where git runs, whatever folder the guard starts in.
function checkoutRoot() {
    return fileURLToPath(new URL('..', import.meta.url).href);
}

function readPackageJson() {
    return readFileSync(join(checkoutRoot(), 'package.json'), 'utf8');
}

/**
 * @param {string | undefined} mode
 * @param {string | undefined} directory
 */
async function main(mode, directory) {
    const env = process.env;
    const actions = env.GITHUB_ACTIONS === 'true';
    /** @param {string} message */
    const log = (message) => console.error(`release-guard: ${message}`);
    /** @param {string} message */
    const warn = (message) => console.error(actions ? `::warning::${message}` : `release-guard: ${message}`);
    /** @param {string} text */
    const write = (text) => void process.stderr.write(text);
    const { name, version } = JSON.parse(readPackageJson());
    const git = repositoryGitAt(checkoutRoot());

    if (mode === 'prepublish') {
        refusePlainPublish();
    } else if (mode === 'registry') {
        console.log(registryOutput({ packageJson: readPackageJson(), env, run: runNpm }));
    } else if (mode === 'ci') {
        log(`${name}@${version} would go out under ${guardRelease({ version, git, env })}; the publish job chooses again.`);
    } else if (mode === 'clean') {
        checkWorkingTree(git);
    } else if (mode === 'publish' && directory) {
        const files = readReleaseFiles(checkoutRoot());

        requirePackageName(JSON.parse(String(files['package.json'])).name);

        const prerelease = await readReleasePrerelease({ env, fetch: (url, init) => fetch(url, init) });

        publishFromCheckout({ directory, files, env, prerelease, git, run: runNpm, log, write });
    } else if (mode === 'check-latest') {
        console.log(`move=${checkLatestMove({ packageJson: readPackageJson(), env, git, run: runNpm, log, warn }).move}`);
    } else if (mode === 'move-latest') {
        moveLatest({ packageJson: readPackageJson(), env, git, run: runNpm, log, write });
    } else {
        throw new Error(`Run the guard with prepublish, registry, ci, clean, publish <dir>, check-latest or move-latest, not ${mode ?? 'nothing'}.`);
    }
}

/**
 * Runs main when this file is the command Node runs, not when a test or another script imports
 * it, and prints a refusal as one line (a GitHub error in Actions). Node gives import.meta.url the
 * file's real path.
 * @param {string} metaUrl
 * @param {() => unknown} run
 */
export function runAsCommand(metaUrl, run) {
    if (!process.argv[1] || realpathSync(process.argv[1]) !== fileURLToPath(metaUrl)) {
        return;
    }

    /** @param {unknown} error */
    const fail = (error) => {
        const message = error instanceof Error ? error.message : String(error);

        console.error(process.env.GITHUB_ACTIONS === 'true' ? `::error::${message}` : `release-guard: ${message}`);
        process.exitCode = 1;
    };

    try {
        Promise.resolve(run()).catch(fail);
    } catch (error) {
        fail(error);
    }
}

runAsCommand(import.meta.url, () => main(process.argv[2], process.argv[3]));
