// @ts-check
// npm run release: publishes @dashworthy/ui-react from a machine, from the commit tagged v and
// package.json's version, with NODE_AUTH_TOKEN set for that one command:
//
//   NODE_AUTH_TOKEN=<a token with write:packages> npm run release                    latest
//   NODE_AUTH_TOKEN=<a token with write:packages> npm run release --tag next         a pre-release
//   NODE_AUTH_TOKEN=<a token with write:packages> npm run release -- --first-publish the first publish
//
// No dependency's code runs on this machine. The script runs the release guard, archives HEAD
// with git archive, and runs npm ci, npm test and npm pack in a throwaway Docker container from a
// node image pinned by its digest, with no token and no host folder but the archive's and the
// output's. On this machine, it checks and rebuilds the tarball against package.json
// (release-tarball.mjs), reads the registry again, and publishes the tarball by its absolute path
// with --ignore-scripts and a fresh npm config. git runs with no token and no fsmonitor or hooks.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    chooseDistTag,
    guardPublish,
    publishTarball,
    readRegistry,
    ReleaseRefusal,
    repositoryGit,
    requireRegistry,
    runAsCommand,
    runNpm,
    tarballIn,
    withoutTokens,
} from './release-guard.mjs';
import { canonicalRelease } from './release-tarball.mjs';

/** @typedef {import('./release-guard.mjs').Env} Env */
/** @typedef {import('./release-guard.mjs').GitReader} GitReader */
/** @typedef {import('./release-guard.mjs').NpmRunner} NpmRunner */
/** @typedef {(args: string[], env: Env) => number | null} DockerCommand runs docker with the terminal as its output, and answers its exit code */

// node:22.24.0-bookworm-slim, the Node line the tests run on, by the digest of its multi-platform index.
export const BUILD_IMAGE = 'node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e';

// In the container: unpack the archive of HEAD into a folder of the container's own, then install,
// test and pack into the output folder.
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
 * @param {string[]} argv the arguments after npm run release --
 * @returns {{ firstPublish: boolean }}
 */
export function parseReleaseArguments(argv) {
    const unknown = argv.filter((arg) => arg !== '--first-publish');

    if (unknown.length > 0) {
        throw new ReleaseRefusal(`Run npm run release with no arguments, or with -- --first-publish, not ${unknown.join(' ')}.`);
    }

    return { firstPublish: argv.includes('--first-publish') };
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
 * @param {{
 *   packageJson: string,
 *   env: Env,
 *   firstPublish: boolean,
 *   git: GitReader,
 *   docker: DockerCommand,
 *   npm: NpmRunner,
 *   user: string | undefined,
 *   log: (message: string) => void,
 * }} options
 * @returns {{ distTag: string }}
 */
export function releaseFromMachine({ packageJson, env, firstPublish, git, docker, npm, user, log }) {
    if (!env.NODE_AUTH_TOKEN) {
        throw new ReleaseRefusal('Run NODE_AUTH_TOKEN=<a token with write:packages> npm run release, so the token is set for this one command.');
    }

    const { name, version } = JSON.parse(packageJson);
    const quiet = withoutTokens(env);

    if (docker(['version', '--format', '{{.Server.Version}}'], quiet) !== 0) {
        throw new ReleaseRefusal('Start Docker, or install it, then run npm run release again, as it builds the release in a container so that no dependency runs on this machine.');
    }

    const tokenVariable = 'NODE_AUTH_TOKEN';
    const readState = () => requireRegistry({ name, registry: readRegistry({ name, env, run: npm, tokenVariable }), firstPublish, tokenVariable });
    const distTag = guardPublish({ version, git, env, registry: readState() });
    const folder = mkdtempSync(join(tmpdir(), 'ui-react-release-'));

    try {
        const source = join(folder, 'source');
        const out = join(folder, 'out');

        mkdirSync(source);
        mkdirSync(out);
        git.archive(join(source, 'source.tar'));
        log(`npm ci, npm test and npm pack in ${BUILD_IMAGE}, with no token`);

        if (docker(containerArguments({ source, out, user }), quiet) !== 0) {
            throw new ReleaseRefusal('Make npm ci, npm test and npm pack pass in the container, then run npm run release again.');
        }

        const tarball = canonicalRelease(readFileSync(tarballIn(out)), packageJson);
        const now = chooseDistTag({ version, prerelease: distTag === 'next', registry: readState() });

        if (now !== distTag) {
            throw new ReleaseRefusal(`Publish ${version} with --tag ${now}, as the registry's dist-tags moved while the release ran.`);
        }

        publishTarball({ name, version, tarball, distTag, env, run: npm, log });

        return { distTag };
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}

runAsCommand(import.meta.url, () => {
    const { firstPublish } = parseReleaseArguments(process.argv.slice(2));
    const packageJson = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
    const { name, version } = JSON.parse(packageJson);
    const { distTag } = releaseFromMachine({
        packageJson,
        env: process.env,
        firstPublish,
        git: repositoryGit,
        docker: (args, env) => spawnSync('docker', args, { stdio: 'inherit', env }).status,
        npm: runNpm,
        user: process.getuid && process.getgid ? `${process.getuid()}:${process.getgid()}` : undefined,
        log: (message) => console.error(`release: ${message}`),
    });

    console.error(`release: published ${name}@${version} under the ${distTag} dist-tag.`);
});
