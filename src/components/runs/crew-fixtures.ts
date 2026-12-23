import type { RunNode } from '../../lib/runs/types';

/*
 | Crews for ./crew's stories and tests, built back from `now` so their times
 | read as a crew at work. The names are generic: a lead that plans a market
 | brief, the members it hands work to, and theirs. Captions name an
 | invented model, as a host whose workers run models may pass one.
 */

const SECOND = 1_000;

/** A moment `seconds` after `start`, as an ISO string, the form an app's JSON sends. */
const after = (start: number, seconds: number) => new Date(start + seconds * SECOND).toISOString();

/**
 * A crew six minutes in: the lead waits on its members. Research is done
 * (its two members with it) and handed its sources on to Compare, which
 * runs with its context nearly full; Review asks a person which regions
 * count; Chart failed on its second attempt; Publish has not started.
 */
export function crewRun(now: number): RunNode {
    const start = now - 360 * SECOND;
    const at = (seconds: number) => after(start, seconds);

    return {
        id: 'lead',
        name: 'Lead',
        caption: 'planner model',
        status: 'running',
        start: at(0),
        activity: 'Waiting on three members',
        cost: 0.12,
        tokens: 18_400,
        context: { used: 62_000, limit: 200_000 },
        tools: ['plan', 'assign'],
        children: [
            {
                id: 'research',
                name: 'Research',
                caption: 'large model',
                status: 'done',
                start: at(4),
                end: at(150),
                activity: 'Found 14 sources',
                cost: 0.31,
                tokens: 52_000,
                context: { used: 166_000, limit: 200_000 },
                tools: ['web search', 'fetch', 'read', 'notes'],
                handoff: { id: 'h-research', from: 'lead', text: 'Find recent pricing pages', at: at(4) },
                children: [
                    {
                        id: 'fetch',
                        name: 'Fetch',
                        caption: 'small model',
                        status: 'done',
                        start: at(10),
                        end: at(90),
                        activity: 'Fetched 22 pages',
                        tools: ['fetch'],
                        handoff: { id: 'h-fetch', from: 'research', text: '22 links to fetch', at: at(10) },
                    },
                    {
                        id: 'read',
                        name: 'Read',
                        caption: 'small model',
                        status: 'done',
                        start: at(90),
                        end: at(146),
                        activity: 'Kept 14 of 22 pages',
                        tools: ['read', 'notes'],
                        handoff: { id: 'h-read', from: 'fetch', text: '22 pages, as text', at: at(90) },
                    },
                ],
            },
            {
                id: 'compare',
                name: 'Compare',
                caption: 'large model',
                status: 'running',
                start: at(150),
                activity: 'Lining up 6 plans by price',
                cost: 0.2,
                tokens: 30_500,
                context: { used: 193_000, limit: 200_000 },
                tools: ['table', 'notes'],
                handoff: { id: 'h-compare', from: 'research', text: '14 sources, 6 with prices', at: at(150) },
            },
            {
                id: 'review',
                name: 'Review',
                caption: 'small model',
                status: 'needs-person',
                start: at(200),
                activity: 'Asking which regions count',
                reason: 'Should the brief cover Europe as well as North America?',
                cost: 0.04,
                tokens: 6_000,
                context: { used: 12_000, limit: 100_000 },
                handoff: { id: 'h-review', from: 'lead', text: 'Check the scope before we write', at: at(200) },
            },
            {
                id: 'chart',
                name: 'Chart',
                caption: 'small model',
                status: 'failed',
                attempt: 2,
                start: at(160),
                end: at(240),
                activity: 'Gave up after 3 tries',
                reason: 'The plotting tool timed out three times.',
                cost: 0.02,
                tokens: 2_100,
                tools: ['plot'],
            },
            {
                id: 'publish',
                name: 'Publish',
                caption: 'small model',
                status: 'not-started',
            },
        ],
    };
}

/** The same crew done: every member finished, the brief published. Nothing is live. */
export function finishedCrew(now: number): RunNode {
    const run = crewRun(now - 600 * SECOND);
    const start = now - 960 * SECOND;
    const at = (seconds: number) => after(start, seconds);
    const finish = (node: RunNode, end: number): RunNode => ({
        ...node,
        status: 'done',
        reason: undefined,
        attempt: node.id === 'chart' ? 3 : node.attempt,
        start: node.start ?? at(end - 40),
        end: node.end ?? at(end),
        activity: node.id === 'lead' ? 'Published the brief' : node.activity,
        children: node.children?.map((child) => finish(child, end)),
    });

    return finish(run, 900);
}

/** A crew with two leads under the lead, each with members of its own: three levels. */
export function teamsCrew(now: number): RunNode {
    const start = now - 300 * SECOND;
    const at = (seconds: number) => after(start, seconds);
    const member = (id: string, name: string, status: RunNode['status'], from: string, text: string, seconds: number): RunNode => ({
        id,
        name,
        caption: 'small model',
        status,
        start: at(seconds),
        end: status === 'done' ? at(seconds + 60) : undefined,
        activity: status === 'running' ? `Working on ${name.toLowerCase()}` : status === 'done' ? `${name} done` : undefined,
        handoff: { id: `h-${id}`, from, text, at: at(seconds) },
    });

    return {
        id: 'lead',
        name: 'Lead',
        caption: 'planner model',
        status: 'running',
        start: at(0),
        activity: 'Two teams at work',
        children: [
            {
                id: 'docs',
                name: 'Docs',
                caption: 'team lead',
                status: 'running',
                start: at(5),
                activity: 'Splitting the guide in three',
                handoff: { id: 'h-docs', from: 'lead', text: 'Write the guide', at: at(5) },
                children: [
                    member('intro', 'Intro', 'done', 'docs', 'The first section', 10),
                    member('setup', 'Setup', 'running', 'docs', 'The install steps', 70),
                    member('faq', 'Questions', 'not-started', 'docs', 'Common questions', 130),
                ],
            },
            {
                id: 'site',
                name: 'Site',
                caption: 'team lead',
                status: 'waiting',
                start: at(5),
                activity: 'Waiting on the guide',
                reason: 'The pages wait for the guide.',
                handoff: { id: 'h-site', from: 'lead', text: 'Build the pages', at: at(5) },
                children: [
                    member('layout', 'Layout', 'done', 'site', 'A page layout', 10),
                    member('styles', 'Styles', 'running', 'site', 'The colours and type', 70),
                ],
            },
        ],
    };
}

/** A lead with `count` members under it, all done, for the budget's stories and tests. */
export function largeCrew(now: number, count: number): RunNode {
    const start = now - 600 * SECOND;

    return {
        id: 'lead',
        name: 'Lead',
        status: 'running',
        start: after(start, 0),
        children: Array.from({ length: count }, (_, i) => ({
            id: `m${i + 1}`,
            name: `Member ${i + 1}`,
            status: 'done' as const,
            start: after(start, 1),
            end: after(start, 60),
        })),
    };
}

/** A crew whose names, captions, activities and handoffs are far longer than a card. */
export function longNamesCrew(now: number): RunNode {
    const run = crewRun(now);

    return {
        ...run,
        name: 'The lead of a crew whose name runs on well past the width of its card',
        children: run.children?.map((child) =>
            child.id === 'compare'
                ? {
                      ...child,
                      name: 'Compare every plan on every pricing page found so far',
                      caption: 'a large model with a long name of its own',
                      activity: 'Lining up 6 plans by price, then by seats, then by the features each plan holds',
                      tools: ['a tool with a long name', 'table', 'notes', 'search', 'read'],
                      handoff: { id: 'h-compare', from: 'research', text: '14 sources, 6 with prices, 3 with a free plan, and one that asks to be called', at: child.start },
                  }
                : child,
        ),
    };
}
