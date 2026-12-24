// @ts-check
// What the build (tsup.config.ts) adds to dist/ for the markdown entry, which bundles mermaid's
// single-file build as text for its diagram frame:
// - raw: an esbuild plugin that reads a `?raw` import as the file's text, as Vite does in the
//   tests, Storybook and an app that builds the source. It names each such module by its path in
//   the package, so no builder's own folders go into dist/.
// - dropRawSourceMaps: removes the source maps of the chunks that hold that text, which map
//   nothing anyone reads (the one for mermaid's build is 5.7 MB).
// - thirdPartyNotices: the notices for mermaid and every package it needs to run, which its
//   single-file build bundles, with each one's licence text, written to dist/THIRD_PARTY_NOTICES.md.
//   An app's licence tools see mermaid in node_modules, but not the copy inside ui-react's dist/.
//
// It imports only Node's own modules.

import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, sep } from 'node:path';

/** @typedef {import('esbuild').Plugin} Plugin */
/** @typedef {{ name: string; version: string; licence: string; dir: string }} BundledPackage */

const RAW = /\?raw$/;

/** The licence shown for a package whose package.json names none: its licence text is in the notices all the same. */
export const NOT_DECLARED = 'not declared in its package.json';

/** @type {Plugin} */
export const raw = {
    name: 'raw',
    setup(build) {
        const root = build.initialOptions.absWorkingDir ?? process.cwd();

        build.onResolve({ filter: RAW }, (args) => {
            const path = args.path.replace(RAW, '');
            const file = path.startsWith('.') ? join(args.resolveDir, path) : createRequire(join(args.resolveDir, 'importer.js')).resolve(path);

            return { path: relative(root, file).split(sep).join('/'), namespace: 'raw', pluginData: { file } };
        });
        build.onLoad({ filter: /.*/, namespace: 'raw' }, (args) => ({ contents: readFileSync(args.pluginData.file, 'utf8'), loader: 'text' }));
    },
};

/**
 * Removes each source map in `dir` whose sources are all `?raw` text, and the comment that points at it.
 *
 * @param {string} dir
 */
export function dropRawSourceMaps(dir) {
    for (const name of readdirSync(dir).filter((file) => file.endsWith('.js.map'))) {
        const map = /** @type {{ sources?: string[] }} */ (JSON.parse(readFileSync(join(dir, name), 'utf8')));
        const sources = map.sources ?? [];

        if (sources.length === 0 || !sources.every((source) => source.startsWith('raw:'))) {
            continue;
        }

        const chunk = join(dir, name.slice(0, -'.map'.length));

        rmSync(join(dir, name));

        if (existsSync(chunk)) {
            // Each comment that points at a map: tsup, tree-shaking, writes a second one.
            writeFileSync(chunk, readFileSync(chunk, 'utf8').replace(/^\/\/# sourceMappingURL=.*(\n|$)/gm, ''));
        }
    }
}

/**
 * The lock entry that `name` resolves to from the package at `from`, as Node finds it: in its node_modules, then its parents'.
 *
 * @param {Record<string, unknown>} packages
 * @param {string} from
 * @param {string} name
 * @returns {string | null}
 */
function locate(packages, from, name) {
    for (let at = from; ; ) {
        const candidate = `${at}/node_modules/${name}`;

        if (packages[candidate]) {
            return candidate;
        }

        const cut = at.lastIndexOf('/node_modules/');

        if (cut === -1) {
            return packages[`node_modules/${name}`] ? `node_modules/${name}` : null;
        }

        at = at.slice(0, cut);
    }
}

/**
 * Mermaid and each package it needs to run, as the lock in `root` resolves
 * them, sorted by name. Type declarations (@types/*) hold no code, and are
 * left out.
 *
 * @param {string} root
 * @returns {BundledPackage[]}
 */
export function bundledPackages(root) {
    const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
    /** @type {Record<string, { version: string; license?: string; dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> }>} */
    const packages = lock.packages;
    /** @type {Set<string>} */
    const found = new Set();
    /** @param {string} key */
    const visit = (key) => {
        if (found.has(key)) {
            return;
        }

        found.add(key);

        const entry = packages[key];

        for (const name of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies })) {
            const at = locate(packages, key, name);

            if (at !== null) {
                visit(at);
            } else if (entry.optionalDependencies?.[name] === undefined) {
                throw new Error(`The lock has no ${name}, which ${key} needs.`);
            }
        }
    };

    visit('node_modules/mermaid');

    return [...found]
        .map((key) => ({
            name: key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length),
            version: packages[key].version,
            licence: packages[key].license ?? NOT_DECLARED,
            dir: join(root, key),
        }))
        .filter(({ name }) => !name.startsWith('@types/'))
        .sort((a, b) => (a.name === b.name ? a.version.localeCompare(b.version) : a.name < b.name ? -1 : 1));
}

/** The licence files a package ships, by name. @param {string} dir */
const licenceFiles = (dir) =>
    readdirSync(dir)
        .filter((name) => /^(licen[cs]e|copying)([.-]|$)/i.test(name))
        .sort();

/** A fence for `text` in markdown: longer than any run of backticks in it. @param {string} text */
const fenceFor = (text) => '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([run]) => run.length + 1)));

/**
 * The notices for mermaid's single-file build: each package it bundles,
 * with its version and licence, then each licence text those packages ship,
 * once, with the packages that ship it.
 *
 * @param {string} root
 */
export function thirdPartyNotices(root) {
    const bundled = bundledPackages(root);
    /** @type {Map<string, string[]>} */
    const texts = new Map();
    /** @type {string[]} */
    const without = [];

    for (const { name, version, licence, dir } of bundled) {
        const files = licenceFiles(dir);

        if (files.length === 0) {
            without.push(`- \`${name}\` ${version} (${licence}) ships no licence file.`);
        }

        for (const file of files) {
            const text = readFileSync(join(dir, file), 'utf8').trim();

            texts.set(text, [...(texts.get(text) ?? []), `\`${name}\` ${version}`]);
        }
    }

    const mermaid = bundled.find(({ name }) => name === 'mermaid');

    return [
        '# Third-party notices',
        '',
        `The markdown entry's diagram frame runs mermaid's single-file build, \`mermaid/dist/mermaid.min.js\` from mermaid ${mermaid?.version}, which \`dist/\` holds as text. That build bundles mermaid and the packages it needs to run, listed here as this package's lock resolved them when \`dist/\` was built. Mermaid built the file itself, so the copy of a package inside it can be another version of the same package. Each licence text below is the one that package ships, as installed. Type declarations (\`@types/*\`) hold no code, and are left out.`,
        '',
        '| Package | Version | Licence |',
        '| --- | --- | --- |',
        ...bundled.map(({ name, version, licence }) => `| \`${name}\` | ${version} | ${licence} |`),
        '',
        ...(without.length > 0 ? ['## Packages that ship no licence file', '', ...without, ''] : []),
        '## Licence texts',
        '',
        ...[...texts].flatMap(([text, owners]) => {
            const fence = fenceFor(text);

            return [`### ${owners.join(', ')}`, '', `${fence}text`, text, fence, ''];
        }),
    ].join('\n');
}

/**
 * What the build does once tsup has written `outDir`: the ?raw chunks lose
 * their source maps, and the third-party notices are written beside them.
 *
 * @param {string} outDir
 * @param {string} root
 */
export function afterBuild(outDir, root) {
    dropRawSourceMaps(outDir);
    writeFileSync(join(outDir, 'THIRD_PARTY_NOTICES.md'), thirdPartyNotices(root));
}
