import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

import { RELAY_CREATED_AT, relayEvent } from "#test/relay";

import { readPath } from "./json.ts";
import {
  OKF_COMMANDS,
  readReplyCommand,
  readSignOffAsk,
} from "./sign-off-request.ts";

/** Read a relay run's event as `okf sign-off` reads it. */
function readRelay(event: unknown): ReturnType<typeof readSignOffAsk> {
  const folder = mkdtempSync(path.join(tmpdir(), "okf-relay-"));
  const eventPath = path.join(folder, "event.json");

  try {
    writeFileSync(eventPath, JSON.stringify(event));

    return readSignOffAsk({
      GITHUB_EVENT_NAME: "workflow_run",
      GITHUB_EVENT_PATH: eventPath,
    });
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
}

/** Read a workflow file of this repo, parsed. */
function readWorkflow(name: string): unknown {
  return parse(
    readFileSync(
      new URL(`../.github/workflows/${name}`, import.meta.url),
      "utf8"
    )
  ) as unknown;
}

describe("readSignOffAsk, for a relay run", () => {
  test("reads the person, the pull request and when the run was created", () => {
    // When/Then - a request for the replies
    expect(readRelay(relayEvent())).toStrictEqual({
      isOk: true,
      value: {
        kind: "request",
        request: {
          askedBy: {
            actorId: 42,
            kind: "reply",
            runCreatedAt: RELAY_CREATED_AT,
          },
          command: "reply",
          defaultBranch: "main",
          login: "jj",
          number: 5,
        },
      },
    });
  });

  test.each([
    {
      description: "a run that's only requested",
      event: { ...(relayEvent() as object), action: "requested" },
      reason:
        "Nothing to do: this isn't a review comment's relay run that succeeded.",
    },
    {
      description: "a run for another event",
      event: relayEvent({ event: "pull_request" }),
      reason:
        "Nothing to do: this isn't a review comment's relay run that succeeded.",
    },
    {
      description: "a run that ended skipped",
      event: relayEvent({ conclusion: "skipped" }),
      reason:
        "Nothing to do: this isn't a review comment's relay run that succeeded.",
    },
    {
      description: "a bot's comment",
      event: relayEvent({ actor: { id: 9, login: "app[bot]", type: "Bot" } }),
      reason: "Nothing to do: a bot's review comment asks nothing.",
    },
    {
      description: "a run for no pull request",
      event: relayEvent({ pull_requests: [] }),
      reason:
        "Nothing to do: the relay run names no one pull request from a branch of this repo.",
    },
    {
      description: "a run for two pull requests",
      event: relayEvent({ pull_requests: [{ number: 5 }, { number: 6 }] }),
      reason:
        "Nothing to do: the relay run names no one pull request from a branch of this repo.",
    },
    {
      description: "a pull request number that isn't one",
      event: relayEvent({ pull_requests: [{ number: 0 }] }),
      reason:
        "Nothing to do: the relay run names no one pull request from a branch of this repo.",
    },
    {
      description: "a pull request number past a safe integer",
      event: relayEvent({ pull_requests: [{ number: 2 ** 53 }] }),
      reason:
        "Nothing to do: the relay run names no one pull request from a branch of this repo.",
    },
    {
      description: "a fork's branch",
      event: relayEvent({ head_repository: { full_name: "ann/kb" } }),
      reason:
        "Nothing to do: the relay run names no one pull request from a branch of this repo.",
    },
  ])("ignores $description", ({ event, reason }) => {
    // When/Then - nothing to do, and why
    expect(readRelay(event)).toStrictEqual({
      isOk: true,
      value: { kind: "ignore", reason },
    });
  });

  test.each([
    {
      description: "no actor ID",
      event: relayEvent({ actor: { login: "jj", type: "User" } }),
      reason:
        "The relay run's event needs its actor, when it was created, and the default branch.",
    },
    {
      description: "no creation time",
      event: relayEvent({ created_at: null }),
      reason:
        "The relay run's event needs its actor, when it was created, and the default branch.",
    },
    {
      description: "no default branch",
      event: { ...(relayEvent() as object), repository: {} },
      reason:
        "The relay run's event needs its actor, when it was created, and the default branch.",
    },
    {
      description: "no actor login",
      event: relayEvent({ actor: { id: 42, type: "User" } }),
      reason:
        "The relay run's event needs its actor, when it was created, and the default branch.",
    },
    {
      description: "a re-run",
      event: relayEvent({ run_attempt: 2 }),
      reason:
        "The relay run was re-run, which keeps the first run's actor whoever re-runs it, so reply in the review thread again instead.",
    },
    {
      description: "a run someone else started",
      event: relayEvent({ triggering_actor: { id: 7 } }),
      reason:
        "The relay run was re-run, which keeps the first run's actor whoever re-runs it, so reply in the review thread again instead.",
    },
  ])("fails for $description", ({ event, reason }) => {
    // When/Then - why, with no request
    expect(readRelay(event)).toStrictEqual({ isOk: false, reason });
  });
});

describe("readReplyCommand", () => {
  test.each([
    { body: "/okf verify", expected: { command: "verify", hasPaths: false } },
    {
      body: "/OKF Leave-Draft  \r\nNot ready.",
      expected: { command: "leave-draft", hasPaths: false },
    },
    {
      body: "/okf verify kb/a.md",
      expected: { command: "verify", hasPaths: true },
    },
    {
      body: "/okf verify all",
      expected: { command: "verify", hasPaths: true },
    },
    { body: "/okf verifyall", expected: undefined },
    { body: "Thanks!\n/okf verify", expected: undefined },
    { body: "", expected: undefined },
  ])("reads $body", ({ body, expected }) => {
    // When/Then - the command, and whether it names records
    expect(readReplyCommand(body)).toStrictEqual(expected);
  });
});

describe("the reply workflows", () => {
  /** The relay workflow. */
  const RELAY = readWorkflow("sign-off-relay.yml");

  /** The relay's job `if`. */
  const RELAY_IF = String(
    readPath({ keys: ["jobs", "relay", "if"], value: RELAY })
  );

  /** okf-sign-off.yml's job `if`. */
  const JOB_IF = String(
    readPath({
      keys: ["jobs", "sign-off", "if"],
      value: readWorkflow("okf-sign-off.yml"),
    })
  );

  test("names the relay where sign-off.yml's workflow_run listens", () => {
    // Then - the relay's name, as sign-off.yml lists it
    expect(
      readPath({
        keys: ["on", "workflow_run", "workflows"],
        value: readWorkflow("sign-off.yml"),
      })
    ).toStrictEqual([readPath({ keys: ["name"], value: RELAY })]);
  });

  test("relays every reply the parser reads as a command", () => {
    // Given - the prefix the relay's job starts for
    const prefix =
      /startsWith\(github\.event\.comment\.body, '(?<prefix>[^']+)'\)/u.exec(
        RELAY_IF
      )?.groups?.prefix;

    // Then - each command's line opens with it
    expect(prefix).toBe("/okf ");

    for (const command of OKF_COMMANDS) {
      expect(`/okf ${command}`.startsWith(String(prefix))).toBe(true);
    }
  });

  test("starts okf-sign-off.yml's job only for a person's relay run that succeeded", () => {
    // Then - the same run the reader reads, so a bot's reply starts no job
    expect(JOB_IF).toContain("inputs.thread-replies");
    expect(JOB_IF).toContain("github.event_name == 'workflow_run'");

    expect(JOB_IF).toContain(
      "github.event.workflow_run.event == 'pull_request_review_comment'"
    );

    expect(JOB_IF).toContain(
      "github.event.workflow_run.conclusion == 'success'"
    );

    expect(JOB_IF).toContain("github.event.workflow_run.actor.type == 'User'");
  });
});
