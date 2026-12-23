// @ts-check
// Publishes @dashworthy/ui-react from a machine, from a fresh clone at the commit tagged v and
// package.json's version, with NODE_AUTH_TOKEN set for that one command:
//
//   NODE_AUTH_TOKEN=<a token with write:packages> node scripts/release.mjs                   latest
//   NODE_AUTH_TOKEN=<a token with write:packages> node scripts/release.mjs --tag next        a pre-release
//   NODE_AUTH_TOKEN=<a token with write:packages> node scripts/release.mjs --first-publish   the first publish
//
// Run it with node from the root of the clone, never through npm: npm run and npm exec put
// node_modules/.bin first on PATH, where a dependency's git, docker or node would run beside the
// token. It refuses when npm runs it, when it starts in any folder but the root of the clone it
// is in, when that root's .git is not a folder of its own (a linked worktree, or a copy inside
// another repository), and in a clone that has node_modules. It runs git and docker in that root,
// git with no search for a repository above it, and git, docker and npm from PATH without any
// node_modules folder. A fresh clone matters for git too: git runs the filter drivers,
// core.sshCommand and credential helpers that a clone's own config names, and the release turns
// off only fsmonitor and hooks.
//
// The script runs the release guard, archives HEAD with git archive, and runs npm ci, npm test and
// npm pack in a throwaway Docker container from a node image pinned by its digest, with no token
// and no host folder but the archive's and the output's. On this machine, it checks and rebuilds
// the tarball against the release's files from git (release-tarball.mjs), reads the registry
// again, and publishes the tarball by its absolute path with --ignore-scripts and a fresh npm
// config. git runs with no token and no fsmonitor or hooks.

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    chooseDistTag,
    findExecutable,
    guardPublish,
    moveLineTag,
    publishTarball,
    readRegistry,
    readReleaseFiles,
    readTarball,
    ReleaseRefusal,
    repositoryGitAt,
    requirePackageName,
    requireRegistry,
    runAsCommand,
    runNpm,
    withoutTokens,
    withSafePath,
} from './release-guard.mjs';
import { canonicalRelease } from './release-tarball.mjs';

/** @typedef {import('./release-guard.mjs').Env} Env */
/** @typedef {import('./release-guard.mjs').GitReader} GitReader */
/** @typedef {import('./release-guard.mjs').NpmRunner} NpmRunner */
/** @typedef {import('./release-guard.mjs').Writer} Writer */
/** @typedef {(args: string[], env: Env) => number | null} DockerCommand runs docker with the terminal as its output, and answers its exit code */

// node:22.24.0-bookworm-slim, the Node line the tests run on, by the digest of its multi-platform index.
export const BUILD_IMAGE = 'node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e';

// In the container: unpack the archive of HEAD into a folder of the container's own, then install,
// test and pack into the output folder, which the mount makes.
const BUILD_SCRIPT = [
    'set -eu',
    'mkdir /tmp/work',
    'tar -xf /source/source.tar -C /tmp/work',
    'cd /tmp/work',
    'npm ci',
    'npm test',
    'npm pack --ignore-scripts --pack-destination /out',
].join('; ');

/**
 * @param {string[]} argv the arguments after node scripts/release.mjs
 * @returns {{ firstPublish: boolean, tag: string }}
 */
export function parseReleaseArguments(argv) {
    let firstPublish = false;
    let tag = 'latest';

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        const value = arg === '--tag' ? argv[++i] : arg.startsWith('--tag=') ? arg.slice('--tag='.length) : undefined;

        if (arg === '--first-publish') {
            firstPublish = true;
        } else if (value !== undefined && /^[a-z][\w.-]*$/i.test(value)) {
            tag = value;
        } else {
            throw new ReleaseRefusal(`Run node scripts/release.mjs with --tag <dist-tag>, --first-publish or nothing, not ${argv.join(' ')}.`);
        }
    }

    return { firstPublish, tag };
}

/**
 * docker run's arguments: a throwaway container with no capabilities, the archive's folder
 * read-only and the output folder, and no environment but HOME.
 * @param {{ source: string, out: string, user: string | undefined }} folders
 */
function containerArguments({ source, out, user }) {
    for (const folder of [source, out]) {
        if (folder.includes(',')) {
            throw new ReleaseRefusal(`Set TMPDIR to a folder whose path has no comma, not ${folder}, as docker --mount cannot take one.`);
        }
    }

    return [
        'run',
        '--rm',
        '--cap-drop',
        'ALL',
        '--security-opt',
        'no-new-privileges',
        ...(user ? ['--user', user] : []),
        '--env',
        'HOME=/tmp',
        '--mount',
        `type=bind,source=${source},target=/source,readonly`,
        '--mount',
        `type=bind,source=${out},target=/out`,
        BUILD_IMAGE,
        'sh',
        '-c',
        BUILD_SCRIPT,
    ];
}

/**
 * Refuses unless this process runs in the root of the clone the script is in, and that root has a
 * .git folder of its own. Started from another folder, git would read that folder's repository: its
 * tags, its config's filter drivers, and its tree, which the container would build. A linked
 * worktree, a submodule or a --separate-git-dir clone has a .git file, and git reads the config it
 * points to. A copy has no .git, and git would look for a repository in the folders above it.
 * @param {{ cwd: string, root: string }} folders
 */
export function requireCloneRoot({ cwd, root }) {
    if (realpathSync.native(cwd) !== realpathSync.native(root) || !lstatSync(join(root, '.git'), { throwIfNoEntry: false })?.isDirectory()) {
        throw new ReleaseRefusal('Run node scripts/release.mjs from the root of a fresh clone.');
    }
}

/**
 * @param {{
 *   files: Record<string, string | Buffer>,
 *   root: string,
 *   cwd: string,
 *   env: Env,
 *   tag: string,
 *   firstPublish: boolean,
 *   git: GitReader,
 *   docker: DockerCommand,
 *   npm: NpmRunner,
 *   user: string | undefined,
 *   log: (message: string) => void,
 *   write: Writer,
 * }} options
 * @returns {{ distTag: string }}
 */
export function releaseFromMachine({ files, root, cwd, env, tag, firstPublish, git, docker, npm, user, log, write }) {
    requireCloneRoot({ cwd, root });

    if (env.npm_lifecycle_event) {
        throw new ReleaseRefusal(
            `Run node scripts/release.mjs itself, not through npm (${env.npm_lifecycle_event}), which puts node_modules/.bin first on PATH, where a dependency's git, docker or node would run beside the token.`,
        );
    }

    if (existsSync(join(root, 'node_modules'))) {
        throw new ReleaseRefusal(`Release from a fresh clone with no node_modules, not ${root}, as a dependency's bin there could run in place of git, docker or npm.`);
    }

    if (!env.NODE_AUTH_TOKEN) {
        throw new ReleaseRefusal('Run NODE_AUTH_TOKEN=<a token with write:packages> node scripts/release.mjs, so the token is set for this one command.');
    }

    const { name, version } = JSON.parse(String(files['package.json']));

    requirePackageName(name);

    const quiet = withSafePath(withoutTokens(env));

    if (docker(['version', '--format', '{{.Server.Version}}'], quiet) !== 0) {
        throw new ReleaseRefusal('Start Docker, or install it, then run node scripts/release.mjs again, as it builds the release in a container so that no dependency runs on this machine.');
    }

    const tokenVariable = 'NODE_AUTH_TOKEN';
    const readState = () => requireRegistry({ name, registry: readRegistry({ name, env, run: npm, tokenVariable }), firstPublish, tokenVariable });
    const distTag = guardPublish({ version, git, tag, registry: readState() });
    const folder = mkdtempSync(join(tmpdir(), 'ui-react-release-'));

    try {
        const source = join(folder, 'source');
        const out = join(folder, 'out');

        mkdirSync(source);
        mkdirSync(out);
        git.archive(join(source, 'source.tar'));
        log(`npm ci, npm test and npm pack in ${BUILD_IMAGE}, with no token`);

        if (docker(containerArguments({ source, out, user }), quiet) !== 0) {
            throw new ReleaseRefusal('Make npm ci, npm test and npm pack pass in the container, then run node scripts/release.mjs again.');
        }

        const tarball = canonicalRelease(readTarball(out).data, files);
        const registry = readState();
        const now = chooseDistTag({ version, prerelease: distTag === 'next', registry });

        if (now !== distTag) {
            throw new ReleaseRefusal(`Publish ${version} with --tag ${now}, as the registry's dist-tags moved while the release ran.`);
        }

        publishTarball({ name, version, tarball, distTag, env, run: npm, log, write });

        if (distTag === 'latest') {
            moveLineTag({ name, version, registry, env, run: npm, log, write });
        }

        return { distTag };
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}

runAsCommand(import.meta.url, () => {
    const root = fileURLToPath(new URL('..', import.meta.url).href);
    const cwd = process.cwd();

    requireCloneRoot({ cwd, root });

    const { firstPublish, tag } = parseReleaseArguments(process.argv.slice(2));
    const files = readReleaseFiles(root);
    const { name, version } = JSON.parse(String(files['package.json']));
    const { distTag } = releaseFromMachine({
        files,
        root,
        cwd,
        env: process.env,
        tag,
        firstPublish,
        git: repositoryGitAt(root),
        docker: (args, env) => spawnSync(findExecutable('docker', env.PATH), args, { cwd: root, stdio: 'inherit', env }).status,
        npm: runNpm,
        user: process.getuid && process.getgid ? `${process.getuid()}:${process.getgid()}` : undefined,
        log: (message) => console.error(`release: ${message}`),
        write: (text) => void process.stderr.write(text),
    });

    console.error(`release: published ${name}@${version} under the ${distTag} dist-tag.`);
});
