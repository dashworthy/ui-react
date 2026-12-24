// The publish workflow's structure: which job holds which token, and what runs before and with it.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { RELEASE_FILES } from './release-tarball.mjs';

interface Step {
    name?: string;
    id?: string;
    uses?: string;
    run?: string;
    with?: Record<string, string | number | boolean>;
    env?: Record<string, string>;
}

interface Job {
    env?: unknown;
    defaults?: unknown;
    if?: string;
    needs?: string | string[];
    permissions?: Record<string, string>;
    concurrency?: { group: string; 'cancel-in-progress': boolean };
    outputs?: Record<string, string>;
    steps: Step[];
}

interface Workflow {
    on: { release: { types: string[] } };
    permissions: Record<string, string>;
    concurrency?: unknown;
    env?: unknown;
    defaults?: unknown;
    jobs: Record<string, Job>;
}

const text = readFileSync(resolve(__dirname, '../.github/workflows/publish.yml'), 'utf8');
const workflow = parse(text) as Workflow;
const { build, publish } = workflow.jobs;
const checkLatest = workflow.jobs['check-latest'];
const moveLatest = workflow.jobs['move-latest'];
const writeJobs = Object.entries(workflow.jobs).filter(([, job]) => job.permissions?.packages === 'write');

// The job's token, by either of its names.
const TOKEN = /secrets\.GITHUB_TOKEN|github\.token/;
const holdsToken = (step: Step) => Object.values(step.env ?? {}).some((value) => TOKEN.test(value)) || Object.values(step.with ?? {}).some((value) => TOKEN.test(String(value)));

function indexOf(job: Job, match: (step: Step) => boolean): number {
    const index = job.steps.findIndex(match);

    expect(index, 'step not found').toBeGreaterThanOrEqual(0);

    return index;
}

const runs = (command: RegExp) => (step: Step) => command.test(step.run ?? '');
const uses = (action: string) => (step: Step) => (step.uses ?? '').startsWith(`${action}@`);

describe('the publish workflow', () => {
    it('runs on published and released releases only', () => {
        expect(Object.keys(workflow.on)).toEqual(['release']);
        expect(workflow.on.release.types).toEqual(['published', 'released']);
    });

    it('gives the workflow contents: read alone, and no workflow-wide concurrency group', () => {
        expect(workflow.permissions).toEqual({ contents: 'read' });
        expect(workflow).not.toHaveProperty('concurrency');
    });

    it('lets the build job read packages, and never write them', () => {
        expect(build.permissions).toEqual({ contents: 'read', packages: 'read' });
    });

    it('gives the write token to the publish and move-latest jobs alone, with contents: read', () => {
        expect(writeJobs.map(([name]) => name)).toEqual(['publish', 'move-latest']);

        for (const [, job] of writeJobs) {
            expect(job.permissions).toEqual({ contents: 'read', packages: 'write' });
        }
    });

    // GitHub keeps one job waiting per group, so the lock sits only on the two short jobs that write dist-tags.
    it('puts the publish lock on the publish and move-latest jobs alone, without cancelling a running job', () => {
        for (const job of [publish, moveLatest]) {
            expect(job.concurrency).toEqual({ group: 'publish', 'cancel-in-progress': false });
        }

        expect(build).not.toHaveProperty('concurrency');
        expect(checkLatest).not.toHaveProperty('concurrency');
    });

    it('never sets up Node, installs, tests or builds outside the build job', () => {
        for (const [name, job] of Object.entries(workflow.jobs).filter(([jobName]) => jobName !== 'build')) {
            for (const step of job.steps) {
                expect(step.uses ?? '', `${name}: ${step.name}`).not.toMatch(/^actions\/setup-node@/);
                expect(step.run ?? '', `${name}: ${step.name}`).not.toMatch(/\bnpm (ci|install|i|test|run|pack|exec)\b|\bnpx\b/);
            }
        }
    });

    it.each([
        // The publish job checks every file in the tarball outside dist/ against git.
        ['publish', '/scripts/\n/package.json\n/README.md\n/LICENSE.md\n/src/theme.css\n/src/docs.css\n'],
        ['check-latest', '/scripts/\n/package.json\n'],
        ['move-latest', '/scripts/\n/package.json\n'],
    ])('checks out the release commit first in the %s job, with full history, no stored credentials, and only what it reads', (name, sparse) => {
        const job = workflow.jobs[name];
        const checkouts = job.steps.filter(uses('actions/checkout'));

        expect(checkouts).toHaveLength(1);
        expect(checkouts[0].with).toEqual({
            ref: '${{ github.sha }}',
            'fetch-depth': 0,
            'persist-credentials': false,
            'sparse-checkout': sparse,
            'sparse-checkout-cone-mode': false,
        });
        expect(job.steps.indexOf(checkouts[0])).toBe(0);
    });

    // Of the files npm packs from outside dist/, the release keeps src/theme.css and src/docs.css, and leaves out the
    // rest of src/ and the fake adapter, which npm packs for an install from git (src/package-manifest.test.ts).
    it('checks out in the publish job each file the release reads from git', () => {
        const sparse = String(publish.steps.find(uses('actions/checkout'))?.with?.['sparse-checkout']).trim().split('\n');

        expect(sparse).toEqual(['/scripts/', ...RELEASE_FILES.map((file) => `/${file}`)]);
        expect(RELEASE_FILES).toEqual(['package.json', 'README.md', 'LICENSE.md', 'src/theme.css', 'src/docs.css']);
    });

    it('publishes through the release guard, from an absolute folder, and never runs npm publish itself', () => {
        const download = publish.steps[indexOf(publish, uses('actions/download-artifact'))];
        const step = publish.steps[indexOf(publish, runs(/release-guard\.mjs publish/))];

        expect(download.with?.path).toBe('${{ runner.temp }}/release');
        expect(step.run?.trim()).toBe('node scripts/release-guard.mjs publish "$RUNNER_TEMP/release"');

        for (const [name, job] of Object.entries(workflow.jobs)) {
            for (const item of job.steps) {
                expect(item.run ?? '', `${name}: ${item.name}`).not.toMatch(/\bnpm\s+publish\b/);
            }
        }
    });

    it('hands the token to one step in each job but the build, the one that runs the release guard', () => {
        for (const [name, job] of Object.entries(workflow.jobs).filter(([jobName]) => jobName !== 'build')) {
            const holders = job.steps.filter(holdsToken);

            expect(holders, name).toHaveLength(1);
            expect(holders[0].run, name).toMatch(/^node scripts\/release-guard\.mjs (publish|check-latest|move-latest)\b/);
        }
    });

    it('gives the publish step exactly the release, the first-publish switch and the write token', () => {
        const step = publish.steps[indexOf(publish, runs(/release-guard\.mjs publish/))];

        expect(step.env).toEqual({
            RELEASE_TAG: '${{ github.event.release.tag_name }}',
            RELEASE_PRERELEASE: '${{ github.event.release.prerelease }}',
            RELEASE_FIRST_PUBLISH: '${{ vars.RELEASE_FIRST_PUBLISH }}',
            NODE_AUTH_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
        });
    });

    it('gives the move-latest step exactly the release and the write token, and the check-latest step the release and the token to read', () => {
        expect(moveLatest.steps[indexOf(moveLatest, runs(/release-guard\.mjs move-latest/))].env).toEqual({
            RELEASE_TAG: '${{ github.event.release.tag_name }}',
            NODE_AUTH_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
        });
        expect(checkLatest.steps[indexOf(checkLatest, runs(/release-guard\.mjs check-latest/))].env).toEqual({
            RELEASE_TAG: '${{ github.event.release.tag_name }}',
            PACKAGES_READ_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
        });
    });

    it('reads the registry and runs the release guard before npm ci, in the build job', () => {
        const read = indexOf(build, runs(/release-guard\.mjs registry/));
        const guard = indexOf(build, runs(/release-guard\.mjs ci\b/));
        const install = indexOf(build, runs(/^npm ci$/));

        expect(read).toBeLessThan(guard);
        expect(guard).toBeLessThan(install);
    });

    it("hands the build job's read token to the registry read alone, before npm ci", () => {
        const holders = build.steps.filter((step) => holdsToken(step) || Object.values(step.env ?? {}).some((value) => value.includes('secrets.')));

        expect(holders.map((step) => step.run)).toEqual(['node scripts/release-guard.mjs registry >> "$GITHUB_OUTPUT"']);
        expect(holders[0].env?.PACKAGES_READ_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}');
    });

    it('checks the working tree again after the tests, before it packs', () => {
        const tests = indexOf(build, runs(/^npm test$/));
        const clean = indexOf(build, runs(/release-guard\.mjs clean/));
        const pack = indexOf(build, runs(/\bnpm pack\b/));

        expect(tests).toBeLessThan(clean);
        expect(clean).toBeLessThan(pack);
    });

    // npm pack does not make its --pack-destination folder. scripts/workflow-steps.test.ts runs the step.
    it('packs into a folder the Pack step makes in the runner temp folder, and uploads that folder for 7 days', () => {
        const pack = build.steps[indexOf(build, runs(/\bnpm pack\b/))];
        const upload = build.steps[indexOf(build, uses('actions/upload-artifact'))];

        expect(pack.run?.trim().split('\n')).toEqual(['mkdir "$RUNNER_TEMP/release"', 'npm pack --ignore-scripts --pack-destination "$RUNNER_TEMP/release"']);
        expect(upload.with).toEqual({ name: 'release', path: '${{ runner.temp }}/release/', 'if-no-files-found': 'error', 'retention-days': 7 });
    });

    it('checks out the build without stored credentials', () => {
        expect(build.steps.filter(uses('actions/checkout')).map((step) => step.with?.['persist-credentials'])).toEqual([false]);
    });

    it('tells the registry reads whether this is the first publish, from a repository variable', () => {
        const read = build.steps[indexOf(build, runs(/release-guard\.mjs registry/))];
        const publishing = publish.steps[indexOf(publish, runs(/release-guard\.mjs publish/))];

        expect(read.env?.RELEASE_FIRST_PUBLISH).toBe('${{ vars.RELEASE_FIRST_PUBLISH }}');
        expect(publishing.env?.RELEASE_FIRST_PUBLISH).toBe('${{ vars.RELEASE_FIRST_PUBLISH }}');
    });

    it('passes every expression to a run step through env, never inline', () => {
        for (const [name, job] of Object.entries(workflow.jobs)) {
            for (const step of job.steps) {
                expect(step.run ?? '', `${name}: ${step.name}`).not.toContain('${{');
            }
        }
    });

    it('pins every action to a full commit SHA, with its version in a comment', () => {
        const lines = text.split('\n').filter((line) => /^\s*(- )?uses:/.test(line));

        expect(lines).toHaveLength(Object.values(workflow.jobs).flatMap((job) => job.steps.filter((step) => step.uses)).length);

        for (const job of Object.values(workflow.jobs)) {
            for (const step of job.steps.filter((item) => item.uses)) {
                expect(step.uses).toMatch(/^actions\/[\w-]+@[0-9a-f]{40}$/);
            }
        }

        for (const line of lines) {
            expect(line).toMatch(/uses: actions\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
        }
    });

    // GitHub runs a step with no shell as bash -e, where a refusal piped into another command passes.
    // shell: bash runs it as bash --noprofile --norc -eo pipefail.
    it('runs every run: step in bash with pipefail, from the workflow defaults', () => {
        expect(workflow.defaults).toEqual({ run: { shell: 'bash' } });
    });

    // A workflow's or a job's env reaches every step of the job, npm ci and npm test too.
    it('sets no env at the workflow or job level, and no defaults but the shell', () => {
        expect(workflow).not.toHaveProperty('env');

        for (const [name, job] of Object.entries(workflow.jobs)) {
            expect(job, name).not.toHaveProperty('env');
            expect(job, name).not.toHaveProperty('defaults');
        }
    });

    // continue-on-error would let a refused guard go on to npm ci; if, shell or working-directory
    // would change what runs where.
    it('gives each step only a name, an id, uses, with, run and env', () => {
        for (const [name, job] of Object.entries(workflow.jobs)) {
            for (const step of job.steps) {
                expect(
                    Object.keys(step).filter((key) => !['name', 'id', 'uses', 'with', 'run', 'env'].includes(key)),
                    `${name}: ${step.name}`,
                ).toEqual([]);
            }
        }
    });

    it('runs build and publish on published, and check-latest on released', () => {
        expect(build.if).toBe("github.event.action == 'published'");
        expect(publish.needs).toBe('build');
        expect(publish).not.toHaveProperty('if');
        expect(checkLatest.if).toBe("github.event.action == 'released'");
    });

    // Every stable release sends released, so a move-latest job that holds the lock only when it moves latest.
    it('runs move-latest, and takes the lock, only when check-latest says latest moves', () => {
        expect(checkLatest.permissions).toEqual({ contents: 'read', packages: 'read' });
        expect(checkLatest.outputs).toEqual({ move: '${{ steps.check.outputs.move }}' });
        expect(checkLatest.steps.find((step) => step.id === 'check')?.run).toBe('node scripts/release-guard.mjs check-latest >> "$GITHUB_OUTPUT"');
        expect(moveLatest.needs).toBe('check-latest');
        expect(moveLatest.if).toBe("needs.check-latest.outputs.move == 'true'");
    });
});
