import { describe, expect, test } from "vitest";

import { readNamedActor, readPlainActor } from "./named-actor.ts";

describe("readNamedActor", () => {
  test.each([
    {
      by: "human:ana-lima (Ana Lima)",
      description: "a person's actor and name",
      expected: { actor: "human:ana-lima", name: "Ana Lima" },
    },
    {
      by: "team:docs (Docs team)",
      description: "another scheme",
      expected: { actor: "team:docs", name: "Docs team" },
    },
    {
      by: "human:ana (Ana (Lu) Lima)",
      description: "a name with parentheses that close",
      expected: { actor: "human:ana", name: "Ana (Lu) Lima" },
    },
    {
      by: "human:山田 (山田太郎)",
      description: "an actor and name in another script",
      expected: { actor: "human:山田", name: "山田太郎" },
    },
  ])("reads $description", ({ by, expected }) => {
    // When/Then - the actor and the name apart
    expect(readNamedActor(by)).toStrictEqual(expected);
  });

  test.each([
    { by: "human:ana-lima", description: "a plain actor" },
    { by: "human:ana(Ana)", description: "a name with no space before it" },
    { by: "human:ana  (Ana)", description: "two spaces before the name" },
    { by: "human:ana (Ana) x", description: "text after the name" },
    { by: "human:ana ()", description: "an empty name" },
    { by: "human:ana ( Ana)", description: "a name with a space before it" },
    { by: "human:a (b) (c)", description: "two names" },
    { by: "human:a (b(c)", description: "a name with an open parenthesis" },
    { by: "claude-code/1.0 (Claude)", description: "a producer and version" },
    {
      by: "1human:ana (Ana)",
      description: "a scheme that starts with a digit",
    },
    {
      by: "human:ana‮ (Ana)",
      description: "an actor with a bidirectional override",
    },
    { by: "human:ana (Ana\nLima)", description: "a name with a line break" },
  ])("leaves $description", ({ by }) => {
    // When/Then - not the form
    expect(readNamedActor(by)).toBeUndefined();
  });
});

describe("readPlainActor", () => {
  test.each([
    {
      by: "human:ana-lima (Ana Lima)",
      description: "the plain actor of the old form",
      expected: "human:ana-lima",
    },
    {
      by: "human:ana-lima",
      description: "a plain actor as it is",
      expected: "human:ana-lima",
    },
    {
      by: "human:ana(Ana)",
      description: "anything else as it is",
      expected: "human:ana(Ana)",
    },
    {
      by: "human:José (José)",
      description: "the actor composed",
      expected: "human:José",
    },
    {
      by: "human:José",
      description: "a plain actor composed",
      expected: "human:José",
    },
  ])("reads $description", ({ by, expected }) => {
    // When/Then - the actor that pairs
    expect(readPlainActor(by)).toBe(expected);
  });
});
