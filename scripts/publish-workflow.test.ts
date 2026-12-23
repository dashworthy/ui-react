// The publish workflow's structure: which job holds which token, and what runs before and with it.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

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
    permissions?: Record<string, string>;
    concurrency?: { group: string; 'cancel-in-progress': boolean };
    steps: Step[];
}

interface Workflow {
    on: { release: { types: string[] } };
    permissions: Record<string, string>;
    concurrency?: unknown;
    jobs: Record<string, Job>;
}

const workflow = parse(readFileSync(resolve(__dirname, '../.github/workflows/publish.yml'), 'utf8')) as Workflow;
const { build, publish } = workflow.jobs;
const moveLatest = workflow.jobs['move-latest'];
const writeJobs = Object.entries(workflow.jobs).filter(([, job]) => job.permissions?.packages === 'write');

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

    // GitHub keeps one job waiting per group, so the lock sits only on the two short jobs that read and write dist-tags.
    it('puts the publish lock on the publish and move-latest jobs alone, without cancelling a running job', () => {
        for (const job of [publish, moveLatest]) {
            expect(job.concurrency).toEqual({ group: 'publish', 'cancel-in-progress': false });
        }

        expect(build).not.toHaveProperty('concurrency');
    });

    it('never sets up Node, installs, tests or builds in a job with the write token', () => {
        for (const [name, job] of writeJobs) {
            for (const step of job.steps) {
                expect(step.uses ?? '', `${name}: ${step.name}`).not.toMatch(/^actions\/setup-node@/);
                expect(step.run ?? '', `${name}: ${step.name}`).not.toMatch(/\bnpm (ci|install|i|test|run|pack|exec)\b|\bnpx\b/);
            }
        }
    });

    it('checks out the release commit in each write job, with full history, no stored credentials, and only scripts/ and package.json', () => {
        for (const [name, job] of writeJobs) {
            const checkouts = job.steps.filter(uses('actions/checkout'));

            expect(checkouts, name).toHaveLength(1);
            expect(checkouts[0].with, name).toEqual({
                ref: '${{ github.sha }}',
                'fetch-depth': 0,
                'persist-credentials': false,
                'sparse-checkout': '/scripts/\n/package.json\n',
                'sparse-checkout-cone-mode': false,
            });
            expect(job.steps.indexOf(checkouts[0]), name).toBe(0);
        }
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

    it('hands the write token to one step in each write job, the one that runs the release guard', () => {
        for (const [name, job] of writeJobs) {
            const holders = job.steps.filter((step) => Object.values(step.env ?? {}).some((value) => value.includes('secrets.GITHUB_TOKEN')));

            expect(holders, name).toHaveLength(1);
            expect(holders[0].run, name).toMatch(/^node scripts\/release-guard\.mjs (publish|move-latest)\b/);
            expect(holders[0].env?.NODE_AUTH_TOKEN, name).toBe('${{ secrets.GITHUB_TOKEN }}');
        }
    });

    it('reads the registry and runs the release guard before npm ci, in the build job', () => {
        const read = indexOf(build, runs(/release-guard\.mjs registry/));
        const guard = indexOf(build, runs(/release-guard\.mjs ci\b/));
        const install = indexOf(build, runs(/^npm ci$/));

        expect(read).toBeLessThan(guard);
        expect(guard).toBeLessThan(install);
    });

    it("hands the build job's read token to the registry read alone, before npm ci", () => {
        const holders = build.steps.filter((step) => Object.values(step.env ?? {}).some((value) => value.includes('secrets.')));

        expect(holders.map((step) => step.run)).toEqual(['node scripts/release-guard.mjs registry >> "$GITHUB_OUTPUT"']);
        expect(holders[0].env?.PACKAGES_READ_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}');
    });

    it('checks the working tree again after the tests, before it packs', () => {
        const tests = indexOf(build, runs(/^npm test$/));
        const clean = indexOf(build, runs(/release-guard\.mjs clean/));
        const pack = indexOf(build, runs(/^npm pack\b/));

        expect(tests).toBeLessThan(clean);
        expect(clean).toBeLessThan(pack);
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

    it('pins every action to a full commit SHA', () => {
        for (const job of Object.values(workflow.jobs)) {
            for (const step of job.steps.filter((item) => item.uses)) {
                expect(step.uses).toMatch(/^actions\/[\w-]+@[0-9a-f]{40}$/);
            }
        }
    });

    it('runs build and publish on published, and move-latest on released', () => {
        expect(build.if).toBe("github.event.action == 'published'");
        expect(publish.needs).toBe('build');
        expect(moveLatest.if).toBe("github.event.action == 'released'");
    });
});
