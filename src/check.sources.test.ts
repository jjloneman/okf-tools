import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useCheck } from "#test/check";
import { CONCEPT_A, ROOT_INDEX } from "#test/records";
import { record, VERIFIED_BY } from "#test/repo";
import { CITING, GENERATED_LINE } from "#test/source-history";

import { EXIT_CODES } from "./exit-codes.ts";

/** The current test's scratch repo and `okf check` runner. */
const { check, errors, infos, repo } = useCheck();

/** A record signed off in 2026 that cites `src/a.ts`. */
const SIGNED = record([
  "type: Decision",
  "status: stable",
  GENERATED_LINE,
  `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T13:30:00Z }`,
  "sources: [{ resource: ../src/a.ts }]",
]);

describe("runCheck on cited sources", () => {
  test("names the cited source a branch changed under a re-stamped draft", () => {
    // Given - a signed-off record on main citing two files, and a branch
    // that changes one and re-stamps the record, leaving its text as it was
    /** The record, signed off, citing both files. */
    function signed(lines: readonly string[]): string {
      return record([
        "type: Decision",
        ...lines,
        `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T13:30:00Z }`,
        "sources: [{ resource: ../src/a.ts }, { resource: ../src/b.ts }]",
      ]);
    }

    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("src/b.ts", "b\n");
    repo.write("kb/a.md", signed(["status: stable", GENERATED_LINE]));
    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "-c", "edit");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("change a");

    repo.write(
      "kb/a.md",
      signed([
        "status: draft",
        "generated: { by: claude-code/1.0, at: 2026-10-03T15:00:00Z }",
      ])
    );

    repo.commitAll("re-stamp the record");
    const reviewFile = path.join(repo.root, "drafts.json");

    // When - checking every file, not only what the branch changed
    const code = check({ reviewFile });

    // Then - the draft's notice names the source the branch changed, and
    // its draft carries the source for a review comment to link
    expect(code).toBe(EXIT_CODES.ok);

    expect(JSON.parse(readFileSync(reviewFile, "utf8"))).toMatchObject([
      {
        draft: {
          change: "sources",
          changedAt: "2026-10-03T15:00:00Z",
          changedBy: "claude-code/1.0",
          signedOffAt: "2026-10-02T13:30:00Z",
          signedOffBy: VERIFIED_BY,
        },
        sources: [{ path: "src/a.ts", resource: "../src/a.ts" }],
      },
    ]);

    expect(infos).toStrictEqual([
      `kb/a.md:3: info T001 draft: the record was marked as changed at 2026-10-03T15:00:00Z, after ${VERIFIED_BY}'s sign-off at 2026-10-02T13:30:00Z, so that sign-off no longer covers the record (§5.3) and its status is back to draft; its text is the same as on the base branch, and its source ../src/a.ts changed on this branch, so check the record still holds against it; okf verify signs it off again`,
      "2 files checked: 0 errors, 0 warnings, 1 info.",
    ]);
  });

  test("warns about a record whose source changed after it was written", () => {
    // Given - a record generated before its cited file's commit, beside a
    // record that cites a URL
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);

    repo.write(
      "kb/b.md",
      record([
        "type: Decision",
        "sources: [{ resource: https://example.com/a }]",
      ])
    );

    repo.commitAll("add the records");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("edit a");

    // When - checking them
    const code = check({});

    // Then - a warning on the record that cites the file
    expect(code).toBe(EXIT_CODES.ok);

    const location = String.raw`^kb\/a\.md:4:`;
    const rule = String.raw` info T007 source-changed:`;
    const source = String.raw` source \.\.\/src\/a\.ts`;
    const commit = String.raw` changed in [\da-f]+, at `;

    expect(infos).toStrictEqual([
      expect.stringMatching(
        new RegExp(String.raw`${location}${rule}${source}${commit}`, "u")
      ),
      "3 files checked: 0 errors, 0 warnings, 1 info.",
    ]);
  });

  test("still warns about a source changed before a sign-off was revoked", () => {
    // Given - a record, then its cited file changed, then the record signed
    // off and its sign-off taken out, each in a commit of its own
    /** The record, with any lines added before its sources. */
    function citing(lines: readonly string[]): string {
      return record([
        "type: Decision",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        ...lines,
        "sources: [{ resource: ../src/a.ts }]",
      ]);
    }

    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", citing(["status: draft"]));
    repo.commitAll("add the record");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("edit a");

    repo.write(
      "kb/a.md",
      citing([
        "status: stable",
        `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T15:00:00Z }`,
      ])
    );

    repo.commitAll("sign the record off");
    const signOff = repo.git("rev-parse", "HEAD").trim();
    repo.write("src/a.ts", "a3\n");
    repo.commitAll("edit a again");
    repo.write("kb/a.md", citing(["status: draft"]));
    repo.commitAll("revoke the sign-off");

    // When - checking it
    const code = check({});

    // Then - the change after the sign-off still warns, naming the sign-off
    // and not the revocation as what the record last saw
    const location = String.raw`^kb\/a\.md:\d+:`;
    const rule = String.raw` info T007 source-changed:`;
    const source = String.raw` source \.\.\/src\/a\.ts`;
    const commit = String.raw` changed in [\da-f]+, at [^,]+,`;
    const absent = String.raw` which isn't in the history`;
    const stamp = String.raw` of the record's last re-stamp or sign-off,`;
    const hash = String.raw` (?<hash>[\da-f]+);`;

    const lastSeen = infos
      .map((line) =>
        new RegExp(
          [location, rule, source, commit, absent, stamp, hash].join(""),
          "u"
        ).exec(line)
      )
      .flatMap((match) => match?.groups?.hash ?? []);
    expect(code).toBe(EXIT_CODES.ok);
    expect(lastSeen).toHaveLength(1);
    expect(signOff.startsWith(lastSeen[0] ?? "-")).toBe(true);
  });

  test("passes a record whose source moved an import alone", () => {
    // Given - a record, then its cited module's import moved to the module
    // its code moved to
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", 'import { b } from "./b.ts";\n\nb();\n');
    repo.write("src/b.ts", "export const b = () => 1;\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.write("src/a.ts", 'import { b } from "./lib/b.ts";\n\nb();\n');
    repo.write("src/lib/b.ts", "export const b = () => 1;\n");
    repo.commitAll("move b");

    // When - checking it
    const code = check({});

    // Then - no warning
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "2 files checked: 0 errors, 0 warnings, 0 info.",
    ]);
  });

  test("fails a record whose source was deleted", () => {
    // Given - a record citing a file that's since been deleted
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.commitAll("add a");
    repo.write("kb/a.md", CITING);
    rmSync(path.join(repo.root, "src/a.ts"));
    repo.commitAll("add the record, and delete a");

    // When - checking it
    const code = check({});

    // Then - an error
    expect(code).toBe(EXIT_CODES.failure);

    expect(infos).toStrictEqual([
      "kb/a.md:4: error T008 source-gone: source ../src/a.ts no longer exists, though git history has it; cite where it is now, or remove the source",
      "2 files checked: 1 error, 0 warnings, 0 info.",
    ]);
  });

  test("follows a source renamed with no change, keeping the sign-off", () => {
    // Given - a signed-off record, then its cited file renamed whole
    const signed = record([
      "type: Decision",
      "status: stable",
      GENERATED_LINE,
      `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T13:30:00Z }`,
      "sources: [{ resource: ../src/a.ts }]",
    ]);

    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", signed);
    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.commitAll("move a");

    // When - checking it, fixing it, then checking it once committed
    const before = check({});
    const reported = [...infos];
    infos.length = 0;
    const fixed = check({ isFix: true });
    const fixedLines = [...infos];
    infos.length = 0;
    repo.commitAll("cite a where it is now");
    const after = check({});

    // Then - the error names the new path, the fix points the source there
    // and nothing else, and the record passes, still signed off
    expect(before).toBe(EXIT_CODES.failure);

    expect(reported).toStrictEqual([
      "kb/a.md:6: error T008 source-gone: source ../src/a.ts was renamed with no change to ../src/lib/a.ts; run okf format to cite it there, which keeps generated and status",
      "2 files checked: 1 error, 0 warnings, 0 info.",
    ]);

    expect(fixed).toBe(EXIT_CODES.ok);

    expect(fixedLines).toStrictEqual([
      "Fixed kb/a.md.",
      "2 files checked: 0 errors, 0 warnings, 0 info.",
    ]);

    expect(repo.read("kb/a.md")).toBe(
      signed.replace("../src/a.ts", "../src/lib/a.ts")
    );

    expect(after).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "2 files checked: 0 errors, 0 warnings, 0 info.",
    ]);

    expect(errors).toStrictEqual([]);
  });

  test("follows a module moved with its imports rewritten, keeping the sign-off", () => {
    // Given - a signed-off record, then its cited module moved a folder
    // deeper, its import rewritten to name the same file
    const signed = record([
      "type: Decision",
      "status: stable",
      GENERATED_LINE,
      `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T13:30:00Z }`,
      "sources: [{ resource: ../src/a.ts }]",
    ]);

    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/x.ts", "export const x = 1;\n");

    repo.write(
      "src/a.ts",
      'import { x } from "./x.ts";\n\nexport const a = x;\n'
    );

    repo.write("kb/a.md", signed);
    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");

    repo.write(
      "src/lib/a.ts",
      'import { x } from "../x.ts";\n\nexport const a = x;\n'
    );

    repo.commitAll("move a");

    // When - checking it, fixing it, then checking it once committed
    const before = check({});
    const reported = [...infos];
    infos.length = 0;
    const fixed = check({ isFix: true });
    infos.length = 0;
    repo.commitAll("cite a where it is now");
    const after = check({ isStrict: true });

    // Then - the error names the new path, the fix points the source there
    // and nothing else, and the record passes, still signed off
    expect(before).toBe(EXIT_CODES.failure);

    expect(reported).toStrictEqual([
      "kb/a.md:6: error T008 source-gone: source ../src/a.ts was moved to ../src/lib/a.ts, with no change but its layout and where its imports come from; run okf format to cite it there, which keeps generated and status",
      "2 files checked: 1 error, 0 warnings, 0 info.",
    ]);

    expect(fixed).toBe(EXIT_CODES.ok);

    expect(repo.read("kb/a.md")).toBe(
      signed.replace("../src/a.ts", "../src/lib/a.ts")
    );

    expect(after).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "2 files checked: 0 errors, 0 warnings, 0 info.",
    ]);

    expect(errors).toStrictEqual([]);
  });

  test("follows a source moved with git mv before it's committed", () => {
    // Given - a record, then its cited file moved with git mv, uncommitted
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");

    // When - fixing it, then checking it under --strict
    check({ isFix: true });
    infos.length = 0;
    const code = check({ isStrict: true });

    // Then - it cites the new path, with nothing to warn about
    expect(repo.read("kb/a.md")).toBe(
      CITING.replace("../src/a.ts", "../src/lib/a.ts")
    );

    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "2 files checked: 0 errors, 0 warnings, 0 info.",
    ]);
  });

  test("passes a signed-off record moved with git mv before it's committed", () => {
    // Given - a signed-off record, committed after its sign-off's time, then
    // moved with git mv, uncommitted
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", SIGNED);
    repo.commitAll("add the record");
    repo.git("mv", "kb/a.md", "kb/b.md");

    // When - checking it under --strict
    const code = check({ isStrict: true });

    // Then - its sources hold as they did at the old path
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "2 files checked: 0 errors, 0 warnings, 0 info.",
    ]);

    expect(errors).toStrictEqual([]);
  });

  test("still warns about a source changed before a record's committed move", () => {
    // Given - a signed-off record, its source changed, then the record
    // moved with git mv in a commit of its own
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", SIGNED);
    repo.commitAll("add the record");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("edit a");
    repo.git("mv", "kb/a.md", "kb/b.md");
    repo.commitAll("move the record");

    // When - checking it
    const code = check({});

    // Then - the move hides nothing: the warning names the sign-off's commit
    expect(code).toBe(EXIT_CODES.ok);

    const location = String.raw`^kb\/b\.md:6:`;
    const rule = String.raw` info T007 source-changed:`;
    const source = String.raw` source \.\.\/src\/a\.ts`;
    const commit = String.raw` changed in [\da-f]+, at .+,`;
    const absent = String.raw` which isn't in the history`;
    const stamp = String.raw` of the record's last re-stamp or sign-off,`;
    const hash = String.raw` [\da-f]+;`;

    expect(infos).toStrictEqual([
      expect.stringMatching(
        new RegExp(
          [location, rule, source, commit, absent, stamp, hash].join(""),
          "u"
        )
      ),
      "2 files checked: 0 errors, 0 warnings, 1 info.",
    ]);
  });

  test("names a renamed source's new path for a record moved since its sign-off", () => {
    // Given - a signed-off record moved whole, then its cited file renamed
    // whole, each in a commit of its own
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", SIGNED);
    repo.commitAll("add the record");
    repo.git("mv", "kb/a.md", "kb/b.md");
    repo.commitAll("move the record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.commitAll("move a");

    // When - checking it
    const code = check({});

    // Then - the source's new path, read from the record where it was
    expect(code).toBe(EXIT_CODES.failure);

    expect(infos).toStrictEqual([
      "kb/b.md:6: error T008 source-gone: source ../src/a.ts was renamed with no change to ../src/lib/a.ts; run okf format to cite it there, which keeps generated and status",
      "2 files checked: 1 error, 0 warnings, 0 info.",
    ]);
  });

  test("names no renamed source for a record moved into its bundle", () => {
    // Given - a signed-off record moved whole into the bundle from outside
    // it, then its cited file renamed whole
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("other/a.md", SIGNED);
    repo.commitAll("add the record outside the bundle");
    repo.git("mv", "other/a.md", "kb/a.md");
    repo.commitAll("move the record in");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.commitAll("move a");

    // When - checking it
    const code = check({});

    // Then - the source is gone, as before
    expect(code).toBe(EXIT_CODES.failure);

    expect(infos).toStrictEqual([
      "kb/a.md:6: error T008 source-gone: source ../src/a.ts no longer exists, though git history has it; cite where it is now, or remove the source",
      "2 files checked: 1 error, 0 warnings, 0 info.",
    ]);
  });

  test("warns about a source renamed and changed, once it's cited there", () => {
    // Given - a record, then its cited file renamed and changed, and the
    // record pointed at the new path by hand
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.write("src/lib/a.ts", "a2\n");
    repo.commitAll("move and change a");
    repo.write("kb/a.md", CITING.replace("../src/a.ts", "../src/lib/a.ts"));
    repo.commitAll("cite a where it is now");

    // When - checking it
    const code = check({});

    // Then - the change counts, as for any change
    expect(code).toBe(EXIT_CODES.ok);

    const location = String.raw`^kb\/a\.md:4:`;
    const rule = String.raw` info T007 source-changed:`;
    const source = String.raw` source \.\.\/src\/lib\/a\.ts`;
    const commit = String.raw` changed in [0-9a-f]{7,}, at .+,`;
    const absent = String.raw` which isn't in the history`;
    const stamp = String.raw` of the record's last re-stamp or sign-off,`;
    const hash = String.raw` [0-9a-f]{7,};`;
    const advice = String.raw` check the record still holds,`;
    const verify = String.raw` then verify it again with okf verify,`;
    const restamp = String.raw` or edit it and re-stamp it if it no longer`;
    const end = String.raw` does$`;

    expect(infos).toStrictEqual([
      expect.stringMatching(
        new RegExp(
          [
            location,
            rule,
            source,
            commit,
            absent,
            stamp,
            hash,
            advice,
            verify,
            restamp,
            end,
          ].join(""),
          "u"
        )
      ),
      "2 files checked: 0 errors, 0 warnings, 1 info.",
    ]);
  });

  test("names the records citing a file the branch changed under --changed", () => {
    // Given - records on main, and a branch that changes one's source alone,
    // committed and not
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("src/b.ts", "b\n");
    repo.write("kb/a.md", CITING);

    repo.write(
      "kb/b.md",
      record([
        "type: Decision",
        "generated: { by: claude-code/1.0, at: 2999-01-01T00:00:00Z }",
        "sources: [{ resource: ../src/b.ts }]",
      ])
    );

    repo.write("kb/c.md", CONCEPT_A);
    repo.commitAll("add the records");
    repo.git("switch", "--quiet", "-c", "edit");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("edit a");
    repo.write("src/b.ts", "b2\n");

    // When - checking only what the branch changed
    check({ isChanged: true });

    // Then - both citing records are checked, and the untouched one isn't
    expect(infos).toStrictEqual([
      expect.stringMatching(/^kb\/a\.md:4: info T007 source-changed: /u),
      expect.stringMatching(/^kb\/b\.md:3: warning T003 generated-ahead: /u),
      "2 files checked: 0 errors, 1 warning, 1 info.",
    ]);
  });

  test("skips a record whose path has a line break, and checks the rest", () => {
    // Given - two records citing a file changed since, one named with a
    // line break
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.write("kb/b\nc.md", CITING);
    repo.commitAll("add the records");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("edit a");

    // When - checking them
    const code = check({});

    // Then - why the one is skipped, and a warning on the other
    expect(code).toBe(EXIT_CODES.ok);

    expect(errors).toStrictEqual([
      "Couldn't tell which commits re-stamped or signed off kb/b c.md: git cat-file can't read a path with a line break; the source rules skip it.",
    ]);

    expect(infos).toContainEqual(
      expect.stringMatching(/^kb\/a\.md:4: info T007 source-changed: /u)
    );
  });

  test("passes a source changed alongside its record in a repo with no commits", () => {
    // Given - a record and its source, uncommitted, on a branch with no commit
    repo.git("update-ref", "-d", "HEAD");
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.write("kb/b.md", CONCEPT_A);
    repo.git("add", "--", "kb/index.md", "kb/b.md");

    // When - checking only what changed
    check({ isChanged: true });

    // Then - every file is uncommitted, so the record kept up with its
    // source
    expect(infos).toStrictEqual([
      "3 files checked: 0 errors, 0 warnings, 0 info.",
    ]);
  });

  test("says when a source's history can't be read, and checks the rest", () => {
    // Given - a record whose source's history git has lost a tree of, beside
    // one that cites nothing
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.write("kb/b.md", CONCEPT_A);
    repo.commitAll("add the record");
    const tree = repo.git("rev-parse", "HEAD^{tree}").trim();
    repo.write("b.md", "b\n");
    repo.commitAll("add b");

    rmSync(
      path.join(repo.root, ".git/objects", tree.slice(0, 2), tree.slice(2))
    );

    // When - checking it
    const code = check({});

    // Then - each history it couldn't read is said on stderr, and every
    // record is still checked
    expect(code).toBe(EXIT_CODES.ok);

    const recordFailure = String.raw`^Couldn't read the history of kb\/a\.md: `;
    const failure = String.raw`^Couldn't read the history of src\/a\.ts: `;
    const skipped = String.raw`.*; the source rules skip it\.$`;

    expect(errors).toStrictEqual([
      expect.stringMatching(
        new RegExp(String.raw`${recordFailure}${skipped}`, "u")
      ),
      expect.stringMatching(new RegExp(String.raw`${failure}${skipped}`, "u")),
    ]);

    expect(infos).toStrictEqual([
      "3 files checked: 0 errors, 0 warnings, 0 info.",
    ]);
  });
});
