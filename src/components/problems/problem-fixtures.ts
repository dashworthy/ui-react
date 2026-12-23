import { problemsFromErrors } from '../../lib/problems/problems';
import type { Problem, ProblemLocation, ProblemTarget } from '../../lib/problems/types';

/*
 | A flow shaped as Mill's builder sends it: stages in order, each with its routes. The resolver
 | below maps the error bag's dotted paths onto it, as a host's would. A path's last part comes from
 | the server, so it reads field names from a map with no prototype, through Object.hasOwn: a path
 | such as `stages.0.constructor` then names the field `constructor`, not Object's constructor.
 */
type Stage = { name: string; type: 'agent' | 'command' | 'group' | 'parallel'; routes: { to: string }[] };

export const flow: { name: string; stages: Stage[] } = {
    name: 'Release',
    stages: [
        { name: 'plan', type: 'agent', routes: [{ to: 'review' }] },
        { name: 'review', type: 'agent', routes: [{ to: 'ship' }, { to: 'plan' }] },
        { name: 'deploy', type: 'command', routes: [{ to: 'notify' }] },
        { name: 'notify', type: 'agent', routes: [{ to: 'end' }] },
    ],
};

const FIELDS: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
    name: 'Name',
    description: 'Description',
    type: 'Type',
    worker: 'Worker',
    prompt: 'Prompt',
    visits: 'Visits',
    to: 'To',
    kind: 'Kind',
});

const fieldName = (key: string) => (Object.hasOwn(FIELDS, key) ? FIELDS[key] : key);

const stageTarget = (stage: Stage): ProblemTarget => ({ id: `stage:${stage.name}`, kind: 'Stage', label: stage.name });

/** Maps `name`, `stages.N`, `stages.N.<field>`, `stages.N.routes.M` and `stages.N.routes.M.<field>`; anything else is unknown. */
export function resolveFlowPath(path: string): ProblemLocation | null {
    if (path === 'name' || path === 'description') {
        return { target: { id: `field:${path}`, kind: 'Field', label: fieldName(path) } };
    }

    const match = /^stages\.(\d+)(?:\.routes\.(\d+))?(?:\.(\w+))?$/.exec(path);
    const stage = match ? flow.stages[Number(match[1])] : undefined;

    if (!match || !stage) return null;

    const field = match[3] ? fieldName(match[3]) : undefined;

    if (match[2] === undefined) return { target: stageTarget(stage), field };

    const route = stage.routes[Number(match[2])];

    if (!route) return null;

    return {
        target: { id: `route:${stage.name}:${match[2]}`, kind: 'Route', label: `${stage.name} → ${route.to}` },
        field,
    };
}

/** One error of each kind Mill's form request refuses a flow for (G4), as Inertia hands them over. */
export const flowErrors = {
    'stages.0.type': 'The type must be one of agent, command, group or parallel.',
    'stages.1.routes.0.to': 'No stage is named ship.',
    'stages.3': 'No route reaches notify from start.',
    'stages.3.prompt': 'The prompt uses {{deploy.url}}, which no earlier stage records.',
    name: 'A flow named Release is already in this project.',
};

export const flowProblems: Problem[] = problemsFromErrors(flowErrors, resolveFlowPath).map((problem) =>
    problem.path === 'stages.3.prompt' ? { ...problem, line: 41 } : problem,
);

/** Problems the host adds that do not stop a save. */
export const warnings: Problem[] = [
    { id: 'w1', severity: 'warning', message: 'The flow has no description.' },
    { id: 'w2', severity: 'warning', message: 'deploy runs no check before it hands on.', target: stageTarget(flow.stages[2]) },
];

/** Errors under paths the resolver does not know: they are kept, about the whole flow. */
export const unknownPathProblems: Problem[] = problemsFromErrors(
    {
        'meta.format': 'The format version must be 1.',
        'stages.9.worker': 'The worker must be one of the library’s workers.',
        'stages.1.routes.0.to': 'No stage is named ship.',
    },
    resolveFlowPath,
);

/** Thirty problems over ten stages, to show a long list. */
export const manyProblems: Problem[] = Array.from({ length: 30 }, (_, index) => {
    const stage = `stage-${(index % 10) + 1}`;

    return {
        id: `many-${index}`,
        severity: index % 4 === 3 ? 'warning' : 'error',
        message: index % 2 === 0 ? `No route reaches ${stage} from start.` : `The prompt uses {{step${index}.result}}, which no earlier stage records.`,
        target: { id: `stage:${stage}`, kind: 'Stage', label: stage },
        field: index % 2 === 0 ? undefined : 'Prompt',
    };
});

/** Messages and names long enough to wrap. */
export const longProblems: Problem[] = [
    {
        id: 'long-1',
        severity: 'error',
        message:
            'The prompt uses {{collect-customer-requirements-and-acceptance-criteria.summary_of_every_requirement_agreed}}, which no earlier stage records: a value is recorded by a stage that runs before this one on every route from start, and none does.',
        target: {
            id: 'stage:summarise-the-customer-requirements-and-draft-the-acceptance-criteria',
            kind: 'Stage',
            label: 'summarise-the-customer-requirements-and-draft-the-acceptance-criteria',
        },
        field: 'Prompt',
        line: 1204,
    },
    {
        id: 'long-2',
        severity: 'warning',
        message: 'This stage is visited up to 25 times before the run is stopped, which is far more than any other stage in the flow allows.',
    },
];

/** An element name with no place to break, which still wraps inside the card on a phone. */
export const unbrokenNameProblems: Problem[] = [
    {
        id: 'unbroken-1',
        severity: 'error',
        message: 'No route reaches this stage from start.',
        target: {
            id: 'stage:summarise_the_customer_requirements_and_draft_the_acceptance_criteria_for_release',
            kind: 'Stage',
            label: 'summarise_the_customer_requirements_and_draft_the_acceptance_criteria_for_release',
        },
    },
];
