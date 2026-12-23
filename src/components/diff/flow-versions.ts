// Two versions of a Mill flow, compiled to one YAML each, for the code and diff stories.
// v7 moves the planner to a stronger model, sharpens its prompt, adds a gate on the plan and a
// review stage, and opens the pull request ready for review instead of as a draft.

export const FLOW_V6 = `# Compiled by Mill from the flow review-and-ship. Do not edit by hand.
name: review-and-ship
version: 6
description: >
  Plan a change from a ticket, build it, test it and open a pull request.
defaults: &defaults
  timeout: 30m
  retries: 1
  on_failure: stop
inputs:
  ticket:
    type: ticket
    required: true
  branch:
    type: string
    default: null
stages:
  - name: plan
    type: agent
    <<: *defaults
    worker:
      name: planner
      version: 3
      model: sonnet
      tools: [read, grep, glob]
    prompt:
      name: plan-the-change
      version: 11
      text: |
        Read {{ticket.title}} and {{ticket.body}}.
        Write a plan with the files to change and the tests to add.
        # Keep the plan under one page.
    routes:
      - to: build
  - name: build
    type: agent
    <<: *defaults
    timeout: 2h
    worker:
      name: builder
      version: 8
      model: sonnet
      tools: [read, edit, bash]
    prompt:
      name: build-the-plan
      version: 5
      text: |
        Follow the plan in {{stages.plan.output}}.
        Write the tests first, then the code.
        Commit in small steps.
    routes:
      - to: test
  - name: test
    type: command
    run: npm test
    retries: 2
    routes:
      - to: open-pr
        when: {value: exit_code, equals: 0}
      - to: build # try again with the failures
  - name: open-pr
    type: command
    run: gh pr create --fill --draft
    routes:
      - to: end
`;

export const FLOW_V7 = `# Compiled by Mill from the flow review-and-ship. Do not edit by hand.
name: review-and-ship
version: 7
description: >
  Plan a change from a ticket, build it, test it, review it and open a pull request.
defaults: &defaults
  timeout: 30m
  retries: 1
  on_failure: stop
inputs:
  ticket:
    type: ticket
    required: true
  branch:
    type: string
    default: null
stages:
  - name: plan
    type: agent
    <<: *defaults
    worker:
      name: planner
      version: 4
      model: opus
      tools: [read, grep, glob]
    prompt:
      name: plan-the-change
      version: 12
      text: |
        Read {{ticket.title}} and {{ticket.body}}.
        Write a plan with the files to change, the tests to add and the risks.
        # Keep the plan under one page.
    gates:
      - name: approve-plan
        ask: "Build this plan?"
    routes:
      - to: build
        when: {value: approved, equals: true}
      - to: end # rejected
  - name: build
    type: agent
    <<: *defaults
    timeout: 2h
    worker:
      name: builder
      version: 8
      model: sonnet
      tools: [read, edit, bash]
    prompt:
      name: build-the-plan
      version: 5
      text: |
        Follow the plan in {{stages.plan.output}}.
        Write the tests first, then the code.
        Commit in small steps.
    routes:
      - to: test
  - name: test
    type: command
    run: npm test
    retries: 2
    routes:
      - to: review
        when: {value: exit_code, equals: 0}
      - to: build # try again with the failures
  - name: review
    type: agent
    <<: *defaults
    worker:
      name: reviewer
      version: 2
      model: opus
      tools: [read, grep]
    routes:
      - to: open-pr
  - name: open-pr
    type: command
    run: gh pr create --fill
    routes:
      - to: end
`;

/** A flow of about `lines` lines: the same stages over and over, each with its own number. */
export function longFlow(lines: number, edit = false): string {
    const out = ['name: long-flow', `version: ${edit ? 2 : 1}`, 'stages:'];

    for (let stage = 1; out.length < lines; stage++) {
        out.push(
            `  - name: stage-${stage}`,
            '    type: command',
            `    run: npm run step -- --part ${edit && stage % 40 === 0 ? stage * 2 : stage}`,
            '    routes:',
            `      - to: stage-${stage + 1} # next`,
        );
    }

    return `${out.slice(0, lines).join('\n')}\n`;
}
