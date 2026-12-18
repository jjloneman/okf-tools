import { describe, expect, test } from "vitest";

import { record, verifiedRecord } from "#test/repo";
import { changed, HEAD_COMMIT, PULL_URL, sourceChanged } from "#test/review";
import { NOW } from "#test/review-run";
import {
  commentRoutes,
  COMMENTS,
  COMMIT,
  COMMIT_OID,
  contentsRoute,
  DISPATCH,
  type FakeAnswer,
  fileAnswer,
  HEAD_SHA,
  HISTORY,
  historyAnswer,
  MAIN_REF,
  OBJECT_IDS,
  ONLY_A,
  PULL_COMMENTS,
  pullCommentsAnswer,
  SHOWN_AT,
  signOffBody,
  useSignOff,
} from "#test/sign-off";
import { readCommit } from "#test/sign-off-commit";

import { EXIT_CODES } from "./exit-codes.ts";
import { toGitBlobId } from "./github-contents.ts";
import { planSignOffComment } from "./sign-off-comment.ts";

/** The fake GitHub each test runs against. */
const HARNESS = useSignOff();

/** A draft of `kb/a.md` citing `src/x.ts`. */
const CITING = record([
  "type: Decision",
  'title: "A"',
  "status: draft",
  "generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
  "sources:",
  "  - id: x",
  "    resource: ../src/x.ts",
]);

/** The line for `kb/a.md` at `CITING`'s blob, and the object IDs given. */
function citingRoutes(
  objects: Record<string, unknown>
): Record<string, FakeAnswer> {
  return {
    ...commentRoutes({
      lines: [{ blob: toGitBlobId(Buffer.from(CITING)), path: "kb/a.md" }],
    }),
    [OBJECT_IDS]: { body: { data: { repository: objects } } },
  };
}

describe("runSignOff", () => {
  test.each([
    { description: "another event", name: "push" },
    { description: "no event name", name: undefined },
  ])("does nothing for $description", async ({ name }) => {
    // When - run for an event that asks for nothing
    const code = await HARNESS.run({ env: { GITHUB_EVENT_NAME: name } });

    // Then - nothing signed, and a clean exit
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toStrictEqual([]);

    expect(HARNESS.infos).toStrictEqual([
      `Nothing to do for a ${name ?? "missing"} event.`,
    ]);
  });

  test("commits the current draft verified as the signer, over the head it read, and refuses the outdated one on the pull request", async () => {
    // When - asked for all
    const code = await HARNESS.run();

    // Then - one commit on the branch, over the head, signing the current one
    expect(code).toBe(EXIT_CODES.ok);

    const { input, texts } = readCommit(HARNESS);

    expect(input).toMatchObject({
      branch: { branchName: "topic", repositoryNameWithOwner: "acme/kb" },
      expectedHeadOid: HEAD_SHA,
      message: {
        body: "- A (a.md)",
        headline: "docs(kb): 📝 verify 1 decision record",
      },
    });

    expect(texts).toHaveLength(1);
    expect(texts[0]?.[0]).toBe("kb/a.md");
    expect(texts[0]?.[1]).toContain("status: stable\n");

    expect(texts[0]?.[1]).toMatch(
      /\nverified: \{ by: "human:jj", at: "\d{4}-/u
    );

    expect(HARNESS.infos).toStrictEqual([
      `1 verified as human:jj in ${COMMIT_OID}, 1 refused.`,
    ]);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringMatching(
        new RegExp(
          [
            `Verified in ${COMMIT_OID}:\\n\\n- \`kb/a.md\`[\\s\\S]*`,
            "- `kb/b.md` changed after the sign-off comment listed it",
          ].join(""),
          "u"
        )
      ) as unknown,
    ]);
  });

  test("writes the signer's display name from the default branch beside the actor, and reports it", async () => {
    // Given - main's package.json maps the signer to a name
    const routes = {
      [contentsRoute({ path: "package.json", ref: MAIN_REF })]: fileAnswer(
        `${JSON.stringify({
          okf: {
            displayNames: { "human:jj": "Ada Lovelace" },
            signers: { JJ: "human:jj" },
          },
        })}\n`
      ),
    };

    // When - run for the current draft alone
    const code = await HARNESS.run({ event: ONLY_A, routes });

    // Then - the name is in the signed record and the info line
    expect(code).toBe(EXIT_CODES.ok);
    expect(readCommit(HARNESS).texts[0]?.[1]).toContain('"Ada Lovelace"');

    expect(HARNESS.infos).toStrictEqual([
      `1 verified as human:jj (Ada Lovelace) in ${COMMIT_OID}, 0 refused.`,
    ]);
  });

  test("posts nothing when it signs everything asked for", async () => {
    // When - run for the current draft alone
    const code = await HARNESS.run({ event: ONLY_A });

    // Then - committed, and no comment
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);
    expect(HARNESS.comments).toStrictEqual([]);
  });

  test("fails, after commenting, when it signs nothing asked for", async () => {
    // Given - a dispatch for the outdated draft alone
    const event = {
      ...DISPATCH,
      inputs: { ...DISPATCH.inputs, paths: "kb/b.md" },
    };

    // When - run
    const code = await HARNESS.run({ event });

    // Then - nothing committed, and the refusal posted
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);
    expect(HARNESS.comments).toHaveLength(1);

    expect(HARNESS.infos).toStrictEqual(["0 verified as human:jj, 1 refused."]);
  });

  test("refuses a record the sign-off comment listed after the run was started", async () => {
    // Given - the comment, which listed the current draft only after the run's
    // creation
    const lines = [{ blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" }];
    const routes = commentRoutes({
      lines,
      revisions: [
        {
          diff: signOffBody(lines),
          editedAt: "2026-11-30T12:00:01Z",
          editor: { login: "github-actions" },
        },
        {
          diff: signOffBody([]),
          editedAt: SHOWN_AT,
          editor: { login: "github-actions" },
        },
      ],
    });

    // When - run
    const code = await HARNESS.run({ routes });

    // Then - refused, asking for a new run
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/a.md` was listed in the sign-off comment after you asked"
      ) as unknown,
    ]);
  });

  test("refuses a record okf verify would skip, and commits the rest", async () => {
    // Given - one current draft, and one record already signed off
    const signed = verifiedRecord({ by: "human:jj", title: "B" });
    const routes = commentRoutes({
      lines: [
        { blob: HARNESS.blob("kb/a.md"), path: "kb/a.md" },
        { blob: toGitBlobId(Buffer.from(signed)), path: "kb/b.md" },
      ],
    });

    // When - run
    const code = await HARNESS.run({ files: { "kb/b.md": signed }, routes });

    // Then - one committed, the other refused as signed off
    expect(code).toBe(EXIT_CODES.ok);

    expect(
      readCommit(HARNESS).texts.map(([filePath]) => filePath)
    ).toStrictEqual(["kb/a.md"]);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/b.md` is already verified by human:jj."
      ) as unknown,
    ]);
  });

  test("fails, committing nothing, when every planned record is refused", async () => {
    // Given - the current draft's text, which isn't a record
    const text = "no frontmatter\n";
    const routes = commentRoutes({
      lines: [{ blob: toGitBlobId(Buffer.from(text)), path: "kb/a.md" }],
    });

    // When - run for it alone
    const code = await HARNESS.run({
      event: ONLY_A,
      files: { "kb/a.md": text },
      routes,
    });

    // Then - nothing committed, and the refusal posted
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/a.md` has no frontmatter block, so it isn't a record (§3.2)."
      ) as unknown,
    ]);
  });

  test("refuses a draft the sign-off comment lists that the head no longer has", async () => {
    // When - run with the current draft gone from the head
    const code = await HARNESS.run({
      event: ONLY_A,
      files: { "kb/a.md": undefined },
    });

    // Then - refused as changed after the comment listed it
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/a.md` changed after the sign-off comment listed it"
      ) as unknown,
    ]);
  });

  test("refuses, with the other refusals, when GitHub refuses the commit", async () => {
    // Given - GitHub refusing the commit, as for a branch that moved on
    const routes = {
      [COMMIT]: {
        body: {
          data: null,
          errors: [{ message: "Expected branch to point to x" }],
        },
      },
    };

    // When - run
    const code = await HARNESS.run({ routes });

    // Then - refused, with GitHub's reason, and the outdated draft still listed
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(
        `Couldn't commit the verified records to \`topic\` over ${HEAD_SHA}: \`GraphQL mutation failed: Expected branch to point to x\`. If the branch moved on`
      ) as unknown,
    ]);

    const refusal = String.raw`Nothing was verified\. Couldn't commit`;
    const item = String.raw`[\s\S]*- `;
    const file = "`kb\\/b\\.md`";
    const change = String.raw` changed after`;

    expect(HARNESS.comments).toStrictEqual([
      expect.stringMatching(
        new RegExp(String.raw`${refusal}${item}${file}${change}`, "u")
      ) as unknown,
    ]);
  });

  test("refuses with the reason alone when GitHub refuses the commit and nothing else was refused", async () => {
    // When - run for the current draft alone, with the commit refused
    const code = await HARNESS.run({
      event: ONLY_A,
      routes: { [COMMIT]: { status: 502 } },
    });

    // Then - one refusal line on the pull request
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        ": refused. Couldn't commit the verified records"
      ) as unknown,
    ]);
  });

  test("refuses, saying why, when signing throws what it didn't foresee", async () => {
    // Given - an exclude glob longer than picomatch compiles
    const packageJson = JSON.stringify({
      okf: { bundles: ["kb"], exclude: ["a".repeat(70_000)] },
    });

    // When - run
    const code = await HARNESS.run({
      event: ONLY_A,
      files: { "package.json": packageJson },
    });

    // Then - refused, with nothing committed
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);

    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining("Couldn't verify the records:") as unknown,
    ]);
  });

  test.each([
    {
      answer: { status: 500 },
      description: "a package.json it can't read",
      reason: "Couldn't read the pull request's package.json:",
    },
    {
      answer: { status: 404 },
      description: "no package.json",
      reason:
        "The pull request has no okf config, in okf.config.json or package.json, so no record can be verified.",
    },
    {
      answer: undefined,
      description: "bundles it can't read",
      reason: "`okf.bundles` in package.json must be a list",
    },
  ])("refuses the sign-off on $description at the head", async (row) => {
    // When - run with the head's package.json as the row has it
    const code = await HARNESS.run({
      files: { "package.json": '{"okf":{"bundles":"kb"}}\n' },
      routes:
        row.answer === undefined
          ? {}
          : {
              [contentsRoute({ path: "package.json", ref: HEAD_SHA })]:
                row.answer,
            },
    });

    // Then - refused, saying why, with nothing committed
    expect(code).toBe(EXIT_CODES.failure);

    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(row.reason) as unknown,
    ]);

    expect(HARNESS.commits).toStrictEqual([]);
  });

  test("refuses a record it can't read at the head, and commits the rest", async () => {
    // Given - GitHub failing to send the outdated draft
    const routes = {
      [contentsRoute({ path: "kb/b.md", ref: HEAD_SHA })]: { status: 500 },
    };

    // When - run
    const code = await HARNESS.run({ routes });

    // Then - the current draft committed, and the other refused for the read
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/b.md` couldn't be read at the head:"
      ) as unknown,
    ]);
  });

  test("reads only the records asked for", async () => {
    // When - run for the current draft alone
    await HARNESS.run({ event: ONLY_A });

    // Then - the outdated draft never read
    expect(HARNESS.requests).toContain(
      contentsRoute({ path: "kb/a.md", ref: HEAD_SHA })
    );

    expect(HARNESS.requests).not.toContain(
      contentsRoute({ path: "kb/b.md", ref: HEAD_SHA })
    );
  });

  test("says so when it can't post the comment", async () => {
    // When - GitHub refuses the comment
    const code = await HARNESS.run({ routes: { [COMMENTS]: { status: 403 } } });

    // Then - still committed, with the failure printed
    expect(code).toBe(EXIT_CODES.ok);

    expect(HARNESS.errors).toStrictEqual([
      expect.stringContaining(
        "Couldn't comment on the pull request:"
      ) as unknown,
    ]);
  });
});

describe("runSignOff's renewals", () => {
  test.each([
    { description: "signs it again", isRenewal: true },
    { description: "refuses it, as already verified", isRenewal: false },
  ])(
    "$description when a record's line asks to verify it again: $isRenewal",
    async ({ isRenewal }) => {
      // Given - kb/a.md signed off by jj, and the comment's line for it
      const text = verifiedRecord({ by: "human:jj", title: "A" });
      const blob = toGitBlobId(Buffer.from(text));

      // When - run for kb/a.md
      const code = await HARNESS.run({
        event: ONLY_A,
        files: { "kb/a.md": text },
        routes: commentRoutes({
          lines: [{ blob, isRenewal, path: "kb/a.md" }],
        }),
      });

      // Then - signed again as jj, or refused, committing nothing
      expect(code).toBe(isRenewal ? EXIT_CODES.ok : EXIT_CODES.failure);
      expect(HARNESS.commits).toHaveLength(isRenewal ? 1 : 0);
    }
  );

  test("signs all a planned comment marks to verify again", async () => {
    // Given - the comment okf-check plans for kb/a.md's T007, as it posts it
    const text = verifiedRecord({ by: "human:jj", title: "A" });
    const blob = toGitBlobId(Buffer.from(text));
    const planned = planSignOffComment({
      commitId: HEAD_COMMIT,
      drafts: [sourceChanged({ cited: "src/a.ts", isSignedOff: true })],
      existing: undefined,
      files: changed([["kb/a.md", blob]]),
      hasCheckbox: true,
      now: NOW,
      pullUrl: PULL_URL,
      signers: ["jj"],
      titles: new Map(),
    });
    const body = planned.kind === "create" ? planned.body : "";

    // When - run for all, as `/okf verify all` asks
    const code = await HARNESS.run({
      files: { "kb/a.md": text },
      routes: {
        [HISTORY]: historyAnswer({ body }),
        [PULL_COMMENTS]: pullCommentsAnswer(body),
      },
    });

    // Then - its renewal line read back, and the record signed again
    expect(body).toContain(`<!-- okf-renew: kb%2Fa.md ${blob} `);
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);
  });
});

describe("runSignOff's check on cited files", () => {
  test("signs a record whose cited file is the same as at its comment's commit", async () => {
    // Given - src/x.ts the same at the comment's commit and the head
    const objects = {
      o0: { oid: HEAD_COMMIT },
      o1: { oid: "x1" },
      o2: { oid: "x1" },
    };

    // When - run for kb/a.md
    const code = await HARNESS.run({
      event: ONLY_A,
      files: { "kb/a.md": CITING },
      routes: citingRoutes(objects),
    });

    // Then - committed
    expect(code).toBe(EXIT_CODES.ok);
    expect(HARNESS.commits).toHaveLength(1);
  });

  test("refuses a record whose cited file changed after its comment, committing nothing", async () => {
    // Given - src/x.ts changed between the comment's commit and the head
    const objects = {
      o0: { oid: HEAD_COMMIT },
      o1: { oid: "x1" },
      o2: { oid: "x2" },
    };

    // When - run for kb/a.md
    const code = await HARNESS.run({
      event: ONLY_A,
      files: { "kb/a.md": CITING },
      routes: citingRoutes(objects),
    });

    // Then - nothing committed, and the file named on the pull request
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringContaining(
        "- `kb/a.md` cites `src/x.ts`, which changed after the sign-off comment listed it"
      ) as unknown,
    ]);
  });

  test("lists its refusals with the signing's, in the order of the records", async () => {
    // Given - kb/a.md citing a changed file, and kb/b.md already signed off
    const signed = verifiedRecord({ by: "human:jj", title: "B" });
    const objects = {
      o0: { oid: HEAD_COMMIT },
      o1: { oid: "x1" },
      o2: { oid: "x2" },
    };
    const routes = {
      ...citingRoutes(objects),
      ...commentRoutes({
        lines: [
          { blob: toGitBlobId(Buffer.from(CITING)), path: "kb/a.md" },
          { blob: toGitBlobId(Buffer.from(signed)), path: "kb/b.md" },
        ],
      }),
    };

    // When - run for all
    const code = await HARNESS.run({
      files: { "kb/a.md": CITING, "kb/b.md": signed },
      routes,
    });

    // Then - nothing committed, kb/a.md's refusal listed before kb/b.md's
    expect(code).toBe(EXIT_CODES.failure);
    expect(HARNESS.commits).toStrictEqual([]);

    expect(HARNESS.comments).toStrictEqual([
      expect.stringMatching(
        new RegExp(
          [
            String.raw`kb/a\.md. cites .src/x\.ts.[\s\S]*`,
            String.raw`kb/b\.md. is already verified`,
          ].join(""),
          "u"
        )
      ) as unknown,
    ]);
  });
});
