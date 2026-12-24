// Runs each run: step of the publish workflow as GitHub runs it, against a fixture repository: the
// step's text from the parsed YAML, in the shell GitHub picks from the workflow's defaults, with the
// step's env as GitHub expands it. It refuses a workflow, job or step key that it does not model. git, bash and Node are real, and so is npm for npm ci, npm test and npm pack.
// A stub npm stands in for the registry, and a server on this machine for GitHub's API. The uses:
// steps are done here: checkout as a clone of the fixture's origin, upload and download as a copy.
// No step reaches the network, and no token is real.
import { spawn, spawnSync } from 'node:child_process';
import type { SpawnOptions } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { extractSync as extractTar } from 'tar';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { findExecutable } from './release-guard.mjs';
import { expectedManifest } from './release-tarball.mjs';

interface Step {
    name?: string;
    id?: string;
    uses?: string;
    run?: string;
    with?: Record<string, string | number | boolean>;
    env?: Record<string, string>;
}

interface Job {
    if?: string;
    needs?: string | string[];
    outputs?: Record<string, string>;
    steps: Step[];
}

interface Workflow {
    defaults?: { run?: { shell?: string } };
    jobs: Record<string, Job>;
}

const workflow = parse(readFileSync(resolve(__dirname, '../.github/workflows/publish.yml'), 'utf8')) as Workflow;

// The keys the fixture acts on, and keys that change nothing a run: step does, whose values the
// workflow test checks: name, runs-on, timeout-minutes, permissions and concurrency. Any other key,
// such as env, continue-on-error or working-directory, could change what a step runs or holds.
const MODELLED = {
    workflow: ['name', 'on', 'permissions', 'defaults', 'jobs'],
    defaults: ['run'],
    'defaults.run': ['shell'],
    job: ['name', 'if', 'needs', 'runs-on', 'timeout-minutes', 'permissions', 'concurrency', 'outputs', 'steps'],
    step: ['name', 'id', 'uses', 'with', 'run', 'env'],
};

function requireModelled(what: keyof typeof MODELLED, where: string, value: object): void {
    const unknown = Object.keys(value).filter((key) => !MODELLED[what].includes(key));

    if (unknown.length > 0) {
        throw new Error(`The fixture does not model ${unknown.join(', ')} in ${where}.`);
    }
}

function requireWorkflowModelled(parsed: Workflow): void {
    requireModelled('workflow', 'the workflow', parsed);
    requireModelled('defaults', 'the defaults', parsed.defaults ?? {});
    requireModelled('defaults.run', 'the run defaults', parsed.defaults?.run ?? {});

    for (const [name, job] of Object.entries(parsed.jobs)) {
        requireModelled('job', name, job);

        for (const step of job.steps) {
            requireModelled('step', `${name}: ${step.name ?? step.uses}`, step);
        }
    }
}

// bash's options for a run: step, as GitHub picks them on Linux: bash -e {0} with no shell, and
// bash --noprofile --norc -eo pipefail {0} with shell: bash.
function shellOptions(shell: string | undefined): string[] {
    if (shell === undefined) {
        return ['-e'];
    }

    if (shell === 'bash') {
        return ['--noprofile', '--norc', '-eo', 'pipefail'];
    }

    throw new Error(`The fixture does not model the shell ${shell}.`);
}

const TOKEN = 'fake-job-token';
const REPOSITORY = 'dashworthy/ui-react';
const TAG = 'v0.1.0';

const fixturePackage = {
    name: '@dashworthy/ui-react',
    version: '0.1.0',
    description: 'The release fixture.',
    license: 'MIT',
    private: true,
    type: 'module',
    files: ['dist', 'src/theme.css'],
    scripts: { build: 'node build.mjs', test: 'node build.mjs && node build.mjs --check' },
    publishConfig: { registry: 'https://npm.pkg.github.com' },
};
const packageJson = `${JSON.stringify(fixturePackage, null, 2)}\n`;

// What a release's checkout holds, beside the release scripts. npm test builds dist/, as the real
// package's runs its tsup build, and npm ci and npm pack build nothing. The fixture's test runs
// node itself, as the stub npm runs no npm run.
const SOURCE: Record<string, string> = {
    'package.json': packageJson,
    'package-lock.json': `${JSON.stringify({ name: fixturePackage.name, version: fixturePackage.version, lockfileVersion: 3, requires: true, packages: { '': { name: fixturePackage.name, version: fixturePackage.version, license: 'MIT' } } }, null, 2)}\n`,
    'build.mjs': [
        "import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';",
        '',
        "if (process.argv[2] === '--check') {",
        "    process.exitCode = readFileSync('dist/index.js', 'utf8').includes('answer') ? 0 : 1;",
        '} else {',
        "    mkdirSync('dist', { recursive: true });",
        "    writeFileSync('dist/index.js', 'export const answer = 42;\\n');",
        '}',
        '',
    ].join('\n'),
    'README.md': '# Release fixture\n',
    'LICENSE.md': 'MIT License\n',
    'src/theme.css': '@theme {}\n',
    '.gitignore': 'node_modules/\ndist/\n',
};

type RegistryState = 404 | { 'dist-tags': Record<string, string>; versions: string[] };

interface Event {
    action: 'published' | 'released';
    prerelease: boolean;
    // The release's pre-release flag as GitHub's API answers it when the job asks.
    live: boolean;
    firstPublish: boolean;
    registry: RegistryState;
}

interface StepResult {
    job: string;
    name: string;
    status: number | null;
    stdout: string;
    stderr: string;
}

interface JobResult {
    conclusion: 'success' | 'failure' | 'skipped';
    steps: StepResult[];
    outputs: Record<string, string>;
    uploaded?: string[];
}

interface NpmCall {
    args: string[];
    cwd: string;
    token: string | null;
    copy?: string;
}

interface WorkflowRun {
    jobs: Record<string, JobResult>;
    npm: NpmCall[];
    requests: Array<{ url: string; authorization: string | undefined }>;
}

function spawnAsync(command: string, args: string[], options: SpawnOptions): Promise<{ status: number | null; stdout: string; stderr: string }> {
    return new Promise((done, fail) => {
        const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';

        child.stdout?.on('data', (data: Buffer) => (stdout += data.toString('utf8')));
        child.stderr?.on('data', (data: Buffer) => (stderr += data.toString('utf8')));
        child.on('error', fail);
        child.on('close', (status) => done({ status, stdout, stderr }));
    });
}

// $GITHUB_OUTPUT as GitHub reads it: name=value lines, or name<<DELIMITER blocks. GitHub fails the
// step on any other line.
function parseOutput(text: string): Record<string, string> {
    const outputs: Record<string, string> = {};
    const lines = text.split('\n');

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const block = /^([\w-]+)<<(.+)$/.exec(line);

        if (line === '') {
            continue;
        }

        if (block) {
            const end = lines.indexOf(block[2], i + 1);

            outputs[block[1]] = lines.slice(i + 1, end).join('\n');
            i = end;
            continue;
        }

        const equals = line.indexOf('=');

        if (equals <= 0) {
            throw new Error(`GitHub would fail the step on the output line ${JSON.stringify(line)}.`);
        }

        outputs[line.slice(0, equals)] = line.slice(equals + 1);
    }

    return outputs;
}

function expand(text: string, context: (expression: string) => string): string {
    return text.replace(/\$\{\{\s*(.+?)\s*\}\}/g, (_, expression: string) => context(expression));
}

function failure(result: JobResult | undefined): string {
    const failed = result?.steps.find((step) => step.status !== 0);

    return failed ? `${failed.job}: ${failed.name} exited ${failed.status}\n${failed.stdout}\n${failed.stderr}` : '';
}

// The npm-cli.js that npm runs, found outside node_modules.
function realNpm(): string {
    const execpath = process.env.npm_execpath;

    return execpath && /npm-cli\.js$/.test(execpath) ? execpath : realpathSync(findExecutable('npm', process.env.PATH));
}

class Fixture {
    readonly executed = new Set<string>();
    // git first: a fixture that cannot find git makes no folder.
    readonly git = findExecutable('git', process.env.PATH);
    readonly root = mkdtempSync(join(tmpdir(), 'workflow-steps-test-'));
    readonly origin = join(this.root, 'origin.git');
    private readonly bin = join(this.root, 'stub-bin');
    private readonly calls = join(this.root, 'npm-calls.jsonl');
    private readonly state = join(this.root, 'registry.json');
    private readonly published = join(this.root, 'published');
    private requests: WorkflowRun['requests'] = [];
    private live = false;
    private runs = 0;
    sha = '';
    private readonly server = createServer((request, response) => {
        this.requests.push({ url: request.url ?? '', authorization: request.headers.authorization });

        if (request.url === `/repos/${REPOSITORY}/releases/tags/${TAG}`) {
            response.writeHead(200, { 'content-type': 'application/json' });
            response.end(JSON.stringify({ tag_name: TAG, prerelease: this.live, draft: false }));
        } else {
            response.writeHead(404, { 'content-type': 'application/json' });
            response.end('{"message":"Not Found"}');
        }
    });

    private gitEnv(): NodeJS.ProcessEnv {
        return {
            PATH: [dirname(this.git), '/usr/bin', '/bin'].join(delimiter),
            HOME: join(this.root, 'home'),
            GIT_CONFIG_GLOBAL: '/dev/null',
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_AUTHOR_NAME: 'fixture',
            GIT_AUTHOR_EMAIL: '',
            GIT_COMMITTER_NAME: 'fixture',
            GIT_COMMITTER_EMAIL: '',
        };
    }

    runGit(args: string[], cwd = this.root): string {
        const result = spawnSync(this.git, args, { cwd, env: this.gitEnv(), encoding: 'utf8' });

        if (result.status !== 0) {
            throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
        }

        return result.stdout;
    }

    async start(): Promise<void> {
        const work = join(this.root, 'work');

        mkdirSync(join(this.root, 'home'));
        mkdirSync(this.published);

        for (const [path, content] of Object.entries(SOURCE)) {
            mkdirSync(dirname(join(work, path)), { recursive: true });
            writeFileSync(join(work, path), content);
        }

        mkdirSync(join(work, 'scripts'));

        for (const file of ['release-guard.mjs', 'release-tarball.mjs', 'release.mjs']) {
            copyFileSync(join(__dirname, file), join(work, 'scripts', file));
        }

        this.runGit(['init', '--quiet', '--initial-branch=0.x', work]);
        this.runGit(['add', '-A'], work);
        this.runGit(['-c', 'user.useConfigOnly=false', 'commit', '--quiet', '-m', 'Release 0.1.0.'], work);
        this.runGit(['tag', TAG], work);
        this.runGit(['clone', '--quiet', '--bare', work, this.origin]);
        this.runGit(['config', 'uploadpack.allowFilter', 'true'], this.origin);
        this.sha = this.runGit(['rev-parse', 'HEAD'], work).trim();

        // The stub npm: the registry's answers from registry.json, every call written to npm-calls.jsonl,
        // and npm ci, npm test and npm pack handed to the real npm.
        mkdirSync(this.bin);
        writeFileSync(
            join(this.bin, 'npm'),
            [
                '#!/usr/bin/env node',
                "const { appendFileSync, copyFileSync, readFileSync } = require('node:fs');",
                "const { spawnSync } = require('node:child_process');",
                'const args = process.argv.slice(2);',
                'const call = { args, cwd: process.cwd(), token: process.env.NODE_AUTH_TOKEN ?? null };',
                `const record = () => appendFileSync(${JSON.stringify(this.calls)}, JSON.stringify(call) + '\\n');`,
                "if (['ci', 'test', 'pack'].includes(args[0])) {",
                '    record();',
                `    process.exit(spawnSync(process.execPath, [${JSON.stringify(realNpm())}, ...args], { stdio: 'inherit' }).status ?? 1);`,
                '}',
                `const state = JSON.parse(readFileSync(${JSON.stringify(this.state)}, 'utf8'));`,
                "if (args[0] === 'view') {",
                '    record();',
                '    if (state === 404) {',
                "        console.error('npm error code E404');",
                "        console.error('npm error 404 Not Found - GET https://npm.pkg.github.com/@dashworthy%2fui-react');",
                '        process.exit(1);',
                '    }',
                '    console.log(JSON.stringify(state));',
                '    process.exit(0);',
                '}',
                "if (args[0] === 'publish') {",
                `    call.copy = ${JSON.stringify(this.published)} + '/' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.tgz';`,
                '    copyFileSync(args[1], call.copy);',
                '    record();',
                "    console.log('+ @dashworthy/ui-react@0.1.0');",
                '    process.exit(0);',
                '}',
                "if (args[0] === 'dist-tag') {",
                '    record();',
                '    process.exit(0);',
                '}',
                "console.error('The stub npm does not know npm ' + args.join(' '));",
                'process.exit(99);',
                '',
            ].join('\n'),
        );
        chmodSync(join(this.bin, 'npm'), 0o755);
        writeFileSync(join(this.root, 'empty-npmrc'), '');

        await new Promise<void>((done) => this.server.listen(0, '127.0.0.1', done));
    }

    async close(): Promise<void> {
        await new Promise<void>((done) => this.server.close(() => done()));
        rmSync(this.root, { recursive: true, force: true });
    }

    private baseEnv(): NodeJS.ProcessEnv {
        const port = (this.server.address() as AddressInfo).port;

        return {
            ...this.gitEnv(),
            PATH: [this.bin, dirname(process.execPath), dirname(this.git), '/usr/bin', '/bin'].join(delimiter),
            CI: 'true',
            GITHUB_ACTIONS: 'true',
            GITHUB_API_URL: `http://127.0.0.1:${port}`,
            GITHUB_REPOSITORY: REPOSITORY,
            npm_config_offline: 'true',
            npm_config_audit: 'false',
            npm_config_fund: 'false',
            npm_config_update_notifier: 'false',
            npm_config_cache: join(this.root, 'npm-cache'),
            npm_config_userconfig: join(this.root, 'empty-npmrc'),
        };
    }

    // The whole workflow for one event: each job in order, skipped when its if is false or a job it
    // needs did not succeed, as GitHub does.
    async run(event: Event): Promise<WorkflowRun> {
        const dir = join(this.root, `run-${++this.runs}`);
        const artifacts = join(dir, 'artifacts');
        const jobs: Record<string, JobResult> = {};

        requireWorkflowModelled(workflow);
        mkdirSync(artifacts, { recursive: true });
        writeFileSync(this.calls, '');
        writeFileSync(this.state, JSON.stringify(event.registry));
        this.requests = [];
        this.live = event.live;

        for (const [name, job] of Object.entries(workflow.jobs)) {
            const needs = [job.needs ?? []].flat();
            const context = this.context(event, jobs, join(dir, name, 'temp'), {});

            if (needs.some((need) => jobs[need]?.conclusion !== 'success') || (job.if !== undefined && !this.evaluate(job.if, context))) {
                jobs[name] = { conclusion: 'skipped', steps: [], outputs: {} };
                continue;
            }

            jobs[name] = await this.runJob(name, job, event, jobs, join(dir, name), artifacts);
        }

        const npm = readFileSync(this.calls, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((line) => JSON.parse(line) as NpmCall);

        return { jobs, npm, requests: this.requests };
    }

    private context(event: Event, jobs: Record<string, JobResult>, temp: string, steps: Record<string, Record<string, string>>) {
        return (expression: string): string => {
            const known: Record<string, string> = {
                'github.sha': this.sha,
                'github.event.action': event.action,
                'github.event.release.tag_name': TAG,
                'github.event.release.prerelease': String(event.prerelease),
                'secrets.GITHUB_TOKEN': TOKEN,
                'github.token': TOKEN,
                'vars.RELEASE_FIRST_PUBLISH': event.firstPublish ? 'true' : '',
                'runner.temp': temp,
            };
            const step = /^steps\.([\w-]+)\.outputs\.([\w-]+)$/.exec(expression);
            const need = /^needs\.([\w-]+)\.outputs\.([\w-]+)$/.exec(expression);

            if (expression in known) {
                return known[expression];
            }

            if (step) {
                return steps[step[1]]?.[step[2]] ?? '';
            }

            if (need) {
                return jobs[need[1]]?.outputs[need[2]] ?? '';
            }

            throw new Error(`The fixture does not know the expression ${expression}.`);
        };
    }

    private evaluate(condition: string, context: (expression: string) => string): boolean {
        const comparison = /^([\w.-]+) == '([^']*)'$/.exec(condition);

        if (!comparison) {
            throw new Error(`The fixture cannot evaluate the condition ${condition}.`);
        }

        return context(comparison[1]) === comparison[2];
    }

    private async runJob(name: string, job: Job, event: Event, jobs: Record<string, JobResult>, dir: string, artifacts: string): Promise<JobResult> {
        const temp = join(dir, 'temp');
        const workspace = join(dir, 'work');
        const stepOutputs: Record<string, Record<string, string>> = {};
        const context = this.context(event, jobs, temp, stepOutputs);
        const result: JobResult = { conclusion: 'success', steps: [], outputs: {} };

        mkdirSync(temp, { recursive: true });

        for (const [index, step] of job.steps.entries()) {
            const inputs = Object.fromEntries(Object.entries(step.with ?? {}).map(([key, value]) => [key, typeof value === 'string' ? expand(value, context) : value]));

            if (step.uses?.startsWith('actions/checkout@')) {
                this.checkout(inputs, workspace);
            } else if (step.uses?.startsWith('actions/setup-node@')) {
                // The fixture runs the Node that runs these tests.
            } else if (step.uses?.startsWith('actions/upload-artifact@')) {
                const path = String(inputs.path);
                const files = existsSync(path) ? readdirSync(path) : [];

                if (files.length === 0 && inputs['if-no-files-found'] === 'error') {
                    result.steps.push({ job: name, name: step.name ?? '', status: 1, stdout: '', stderr: `No files were found with the provided path: ${path}` });
                    result.conclusion = 'failure';

                    return result;
                }

                result.uploaded = files;
                cpSync(path, join(artifacts, String(inputs.name)), { recursive: true });
            } else if (step.uses?.startsWith('actions/download-artifact@')) {
                mkdirSync(String(inputs.path), { recursive: true });
                cpSync(join(artifacts, String(inputs.name)), String(inputs.path), { recursive: true });
            } else if (step.run !== undefined) {
                const script = join(temp, `step-${index}.sh`);
                const output = join(temp, `output-${index}`);
                const env = Object.fromEntries(Object.entries(step.env ?? {}).map(([key, value]) => [key, expand(value, context)]));

                writeFileSync(script, expand(step.run, context));
                writeFileSync(output, '');
                this.executed.add(`${name}: ${step.name}`);

                const ran = await spawnAsync(findExecutable('bash', '/bin:/usr/bin'), [...shellOptions(workflow.defaults?.run?.shell), script], {
                    cwd: workspace,
                    env: { ...this.baseEnv(), RUNNER_TEMP: temp, GITHUB_OUTPUT: output, ...env },
                });

                result.steps.push({ job: name, name: step.name ?? '', ...ran });

                if (ran.status !== 0) {
                    result.conclusion = 'failure';

                    return result;
                }

                if (step.id) {
                    stepOutputs[step.id] = parseOutput(readFileSync(output, 'utf8'));
                }
            } else {
                throw new Error(`The fixture cannot run the step ${step.name ?? step.uses}.`);
            }
        }

        result.outputs = Object.fromEntries(Object.entries(job.outputs ?? {}).map(([key, value]) => [key, expand(value, context)]));

        return result;
    }

    // actions/checkout: a sparse checkout is a partial clone with no blobs, as the action makes it.
    private checkout(inputs: Record<string, string | number | boolean>, workspace: string): void {
        const sparse = typeof inputs['sparse-checkout'] === 'string' ? inputs['sparse-checkout'].trim().split('\n') : [];

        expect(inputs['persist-credentials']).toBe(false);
        expect(inputs['fetch-depth']).toBe(0);

        this.runGit(['clone', '--quiet', '--no-checkout', ...(sparse.length > 0 ? ['--filter=blob:none'] : []), `file://${this.origin}`, workspace]);

        if (sparse.length > 0) {
            this.runGit(['sparse-checkout', 'set', inputs['sparse-checkout-cone-mode'] === false ? '--no-cone' : '--cone', ...sparse], workspace);
        }

        this.runGit(['checkout', '--quiet', '--detach', String(inputs.ref)], workspace);
    }
}

// What node-tar, which npm reads tarballs with, finds in one: each file's path and content.
function unpack(tgz: string): Record<string, string> {
    const dir = mkdtempSync(join(tmpdir(), 'workflow-steps-unpack-'));
    const files: Record<string, string> = {};

    try {
        extractTar({ file: tgz, cwd: dir, onEntry: (item) => void (files[item.path] = '') });

        for (const path of Object.keys(files)) {
            files[path] = readFileSync(join(dir, path), 'utf8');
        }

        return files;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const RUN_STEPS = Object.entries(workflow.jobs).flatMap(([name, job]) => job.steps.filter((step) => step.run !== undefined).map((step) => `${name}: ${step.name}`));

describe.skipIf(process.platform === 'win32')("the publish workflow's run: steps, run against a fixture", () => {
    let fixture: Fixture;

    beforeAll(async () => {
        fixture = new Fixture();
        await fixture.start();
    }, 60_000);
    afterAll(() => fixture?.close());

    describe('a release published as a pre-release, unmarked before its publish job ran, as the first publish', () => {
        let run: WorkflowRun;

        beforeAll(async () => {
            run = await fixture.run({ action: 'published', prerelease: true, live: false, firstPublish: true, registry: 404 });
        }, 300_000);

        it('runs every step of the build job, and the Pack step leaves one tarball in the folder the upload step uploads', () => {
            expect(run.jobs.build.conclusion, failure(run.jobs.build)).toBe('success');
            expect(run.jobs.build.uploaded).toEqual(['dashworthy-ui-react-0.1.0.tgz']);
        });

        it('reads the registry with the read token, and runs npm ci, npm test and npm pack with no token', () => {
            const build = run.npm.filter((call) => call.args[0] !== 'publish' && call.args[0] !== 'dist-tag').slice(0, 4);

            expect(build.map((call) => [call.args[0], call.token])).toEqual([
                ['view', TOKEN],
                ['ci', null],
                ['test', null],
                ['pack', null],
            ]);
        });

        it('publishes under latest, as GitHub marks the release when the publish job asks, and adds release-0.1', () => {
            expect(run.jobs.publish.conclusion, failure(run.jobs.publish)).toBe('success');

            const writes = run.npm.filter((call) => call.args[0] === 'publish' || call.args[0] === 'dist-tag');

            expect(writes.map((call) => call.args.slice(0, 4))).toEqual([
                ['publish', expect.stringMatching(/^\/.+\.tgz$/), '--ignore-scripts', '--tag'],
                ['dist-tag', 'add', '@dashworthy/ui-react@0.1.0', 'release-0.1'],
            ]);
            expect(writes[0].args[4]).toBe('latest');
            expect(writes.every((call) => call.token === TOKEN)).toBe(true);
            expect(run.requests).toEqual([{ url: `/repos/${REPOSITORY}/releases/tags/${TAG}`, authorization: `Bearer ${TOKEN}` }]);
        });

        it('publishes the files from git, with "private" lifted, and dist/ from the build', () => {
            const published = run.npm.find((call) => call.args[0] === 'publish')!;

            expect(unpack(published.copy!)).toEqual({
                'package/package.json': expectedManifest(packageJson),
                'package/README.md': SOURCE['README.md'],
                'package/LICENSE.md': SOURCE['LICENSE.md'],
                'package/src/theme.css': SOURCE['src/theme.css'],
                'package/dist/index.js': 'export const answer = 42;\n',
            });
        });

        it('runs neither check-latest nor move-latest', () => {
            expect(run.jobs['check-latest'].conclusion).toBe('skipped');
            expect(run.jobs['move-latest'].conclusion).toBe('skipped');
        });
    });

    describe('a pre-release still marked as one when its publish job runs', () => {
        let run: WorkflowRun;

        beforeAll(async () => {
            run = await fixture.run({ action: 'published', prerelease: true, live: true, firstPublish: false, registry: { 'dist-tags': { latest: '0.0.9' }, versions: ['0.0.9'] } });
        }, 300_000);

        it('publishes under next, and adds no other dist-tag', () => {
            expect(run.jobs.publish.conclusion, failure(run.jobs.build) || failure(run.jobs.publish)).toBe('success');

            const writes = run.npm.filter((call) => call.args[0] === 'publish' || call.args[0] === 'dist-tag');

            expect(writes.map((call) => call.args[0])).toEqual(['publish']);
            expect(writes[0].args.slice(2, 5)).toEqual(['--ignore-scripts', '--tag', 'next']);
        });
    });

    describe('a pre-release that became a release, as GitHub sends released', () => {
        let run: WorkflowRun;

        beforeAll(async () => {
            run = await fixture.run({ action: 'released', prerelease: false, live: false, firstPublish: false, registry: { 'dist-tags': { latest: '0.0.9', next: '0.1.0' }, versions: ['0.0.9', '0.1.0'] } });
        }, 120_000);

        it('runs check-latest with the read token, which says latest moves', () => {
            expect(run.jobs.build.conclusion).toBe('skipped');
            expect(run.jobs.publish.conclusion).toBe('skipped');
            expect(run.jobs['check-latest'].conclusion, failure(run.jobs['check-latest'])).toBe('success');
            expect(run.jobs['check-latest'].outputs).toEqual({ move: 'true' });
        });

        it('then runs move-latest, which moves latest and release-0.1 to the version', () => {
            expect(run.jobs['move-latest'].conclusion, failure(run.jobs['move-latest'])).toBe('success');
            expect(run.npm.map((call) => call.args.slice(0, 4))).toEqual([
                ['view', '@dashworthy/ui-react', 'dist-tags', 'versions'],
                ['view', '@dashworthy/ui-react', 'dist-tags', 'versions'],
                ['dist-tag', 'add', '@dashworthy/ui-react@0.1.0', 'latest'],
                ['dist-tag', 'add', '@dashworthy/ui-react@0.1.0', 'release-0.1'],
            ]);
        });
    });

    describe('a released event for a version that is already at latest', () => {
        let run: WorkflowRun;

        beforeAll(async () => {
            run = await fixture.run({
                action: 'released',
                prerelease: false,
                live: false,
                firstPublish: false,
                registry: { 'dist-tags': { latest: '0.1.0', 'release-0.1': '0.1.0' }, versions: ['0.1.0'] },
            });
        }, 120_000);

        it('says latest stays, and runs no move-latest job, which would hold the lock', () => {
            expect(run.jobs['check-latest'].conclusion, failure(run.jobs['check-latest'])).toBe('success');
            expect(run.jobs['check-latest'].outputs).toEqual({ move: 'false' });
            expect(run.jobs['move-latest'].conclusion).toBe('skipped');
            expect(run.npm.map((call) => call.args[0])).toEqual(['view']);
        });
    });

    describe('a released event while the published run still builds the version, as for every release published as a release', () => {
        let run: WorkflowRun;

        beforeAll(async () => {
            run = await fixture.run({ action: 'released', prerelease: false, live: false, firstPublish: false, registry: { 'dist-tags': { latest: '0.0.9' }, versions: ['0.0.9'] } });
        }, 120_000);

        it('warns in the check-latest job to re-run all jobs in this run once the version is published, and moves nothing', () => {
            const check = run.jobs['check-latest'];

            expect(check.conclusion, failure(check)).toBe('success');
            expect(check.outputs).toEqual({ move: 'false' });
            expect(check.steps.at(-1)?.stderr).toMatch(/^::warning::.*re-run all jobs in this run/m);
            expect(run.jobs['move-latest'].conclusion).toBe('skipped');
        });
    });

    it('models every key of the workflow, its jobs and its steps', () => {
        expect(() => requireWorkflowModelled(workflow)).not.toThrow();
        expect(() => requireWorkflowModelled({ jobs: { build: { steps: [{ name: 'Release guard', run: 'x', 'continue-on-error': true } as Step] } } })).toThrow(
            'The fixture does not model continue-on-error in build: Release guard.',
        );
        expect(() => requireWorkflowModelled({ jobs: { build: { env: {}, steps: [] } as Job } })).toThrow('The fixture does not model env in build.');
    });

    // A command that fails before a pipe stops the step under shell: bash, and not without it.
    it('runs a step in bash -e with no shell, and with pipefail under shell: bash, as GitHub does', () => {
        const bash = findExecutable('bash', '/bin:/usr/bin');
        const piped = (shell: string | undefined) => spawnSync(bash, [...shellOptions(shell), '-c', 'false | true'], { encoding: 'utf8' }).status;

        expect(piped(undefined)).toBe(0);
        expect(piped('bash')).toBe(1);
        expect(() => shellOptions('sh')).toThrow();
    });

    it('has run every run: step in the workflow', () => {
        expect([...fixture.executed].sort()).toEqual([...RUN_STEPS].sort());
    });
});
