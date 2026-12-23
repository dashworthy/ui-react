// @ts-check
// npm run release: publishes @dashworthy/ui-react from a machine, from the commit tagged v and
// package.json's version, with NODE_AUTH_TOKEN set for that one command:
//
//   NODE_AUTH_TOKEN=<a token with write:packages> npm run release              latest
//   NODE_AUTH_TOKEN=<a token with write:packages> npm run release --tag next   a pre-release
//
// It runs the release guard, then npm ci, npm test and npm pack with the token taken out of their
// environment, so no dependency's code runs with it. It lifts "private" in the packed copy alone,
// reads the registry's latest again, and publishes that tarball with --ignore-scripts: npm runs no
// package script when it publishes a tarball, so npm alone runs with the token.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    guardPublish,
    npmCommand,
    packRelease,
    readRegistryLatest,
    recheckLatest,
    REGISTRY,
    ReleaseRefusal,
    repositoryGit,
    runAsCommand,
    runNpm,
} from './release-guard.mjs';

/** @typedef {import('./release-guard.mjs').Env} Env */
/** @typedef {import('./release-guard.mjs').GitReader} GitReader */
/** @typedef {import('./release-guard.mjs').NpmRunner} NpmRunner */
/** @typedef {(args: string[], env: Env) => number | null} NpmCommand runs npm with the terminal as its output, and answers its exit code */

/**
 * @param {{
 *   name: string,
 *   version: string,
 *   env: Env,
 *   git: GitReader,
 *   readNpm: NpmRunner,
 *   execNpm: NpmCommand,
 *   pack: (env: Env) => string,
 *   log: (message: string) => void,
 * }} options
 * @returns {{ tarball: string, distTag: string }}
 */
export function releaseFromMachine({ name, version, env, git, readNpm, execNpm, pack, log }) {
    if (!env.NODE_AUTH_TOKEN) {
        throw new ReleaseRefusal('Run NODE_AUTH_TOKEN=<a token with write:packages> npm run release, so the token is set for this one command.');
    }

    /** @type {Env} */
    const withoutToken = { ...env };

    delete withoutToken.NODE_AUTH_TOKEN;
    delete withoutToken.PACKAGES_READ_TOKEN;

    const readLatest = () => readRegistryLatest({ name, env, run: readNpm, tokenVariable: 'NODE_AUTH_TOKEN', warn: log });
    const distTag = guardPublish({ version, git, env, readLatest });

    for (const command of ['ci', 'test']) {
        log(`npm ${command}, without the token`);

        if (execNpm([command], withoutToken) !== 0) {
            throw new ReleaseRefusal(`Make npm ${command} pass, then run npm run release again.`);
        }
    }

    if (git.status().trim() !== '') {
        throw new ReleaseRefusal('Find out why npm ci or npm test changed the working tree, and release from a clean one.');
    }

    log('npm pack, without the token');

    const tarball = pack(withoutToken);

    recheckLatest({ version, distTag, latest: readLatest() });
    log(`npm publish ${tarball} under ${distTag}`);

    const scope = name.split('/')[0];

    if (execNpm(['publish', tarball, '--ignore-scripts', '--tag', distTag, `--${scope}:registry=${REGISTRY}`], env) !== 0) {
        throw new ReleaseRefusal(`Read npm publish's error above, as it did not publish ${name}@${version}.`);
    }

    return { tarball, distTag };
}

runAsCommand(import.meta.url, () => {
    const { name, version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const destination = mkdtempSync(join(tmpdir(), 'ui-react-release-'));

    try {
        const { distTag } = releaseFromMachine({
            name,
            version,
            env: process.env,
            git: repositoryGit,
            readNpm: runNpm,
            execNpm: (args, env) => {
                const [command, commandArgs, shell] = npmCommand(args, env);

                return spawnSync(command, commandArgs, { stdio: 'inherit', env, shell }).status;
            },
            pack: (env) => packRelease({ destination, env, run: runNpm }),
            log: (message) => console.error(`release: ${message}`),
        });

        console.error(`release: published ${name}@${version} under the ${distTag} dist-tag.`);
    } finally {
        rmSync(destination, { recursive: true, force: true });
    }
});
