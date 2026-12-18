import { afterEach, describe, expect, test, vi } from "vitest";

import { useTestRepo } from "#test/repo";

import { suggestDisplayName } from "./display-name-suggest.ts";
import { GH_MISSING, type GhRun } from "./gh.ts";

/** The current test's scratch repo, whose git user is `Test`. */
const { repo } = useTestRepo();

/** The actor who signs in these tests. */
const ACTOR = "human:TrazomGnagflow1756";

/** The git email the scratch repo sets. */
const GIT_EMAIL = "test@example.com";

/** The git name the scratch repo sets. */
const GIT_NAME = "Test";

/** The name the other sources give, unlike the git name. */
const NAME = "Wolfgang Amadeus Mozart";

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A fake `gh` that answers every call with the outcome given. */
function fakeGh(outcome: Awaited<ReturnType<GhRun>>): GhRun {
  return vi.fn<GhRun>(() => Promise.resolve(outcome));
}

/** A fake `gh` that fails, as one that isn't installed does. */
const MISSING_GH = fakeGh({ isOk: false, reason: GH_MISSING });

/** Suggest a name in the scratch repo, with the `gh` given. */
async function suggest(gh: GhRun = MISSING_GH): Promise<string> {
  return suggestDisplayName({ actor: ACTOR, gh, repoRoot: repo.root });
}

/** Write `package.json` with the fields given, and nothing else. */
function writeManifest(fields: Record<string, unknown>): void {
  repo.write("package.json", `${JSON.stringify(fields, undefined, 2)}\n`);
}

describe("suggestDisplayName", () => {
  test("suggests the GitHub profile name of the signer's account first", async () => {
    // Given - gh signed in as the actor, whose profile has a name
    const gh = fakeGh({ isOk: true, value: `TrazomGnagflow1756\t${NAME}\n` });

    writeManifest({ author: `Someone Else <${GIT_EMAIL}>` });

    // When - a name is suggested
    const name = await suggest(gh);

    // Then - it's the profile's name, asked for with no prompt and a limit
    expect(name).toBe(NAME);

    expect(gh).toHaveBeenCalledWith({
      args: ["api", "user", "--jq", String.raw`.login + "\t" + (.name // "")`],
      timeout: 2000,
    });
  });

  test("matches the GitHub login to the actor ignoring case", async () => {
    // Given - gh signed in as the actor, its login cased another way
    const gh = fakeGh({ isOk: true, value: `trazomgnagflow1756\t${NAME}\n` });

    // When - a name is suggested
    const name = await suggest(gh);

    // Then - it's the profile's name
    expect(name).toBe(NAME);
  });

  test.each([
    { description: "gh isn't installed", gh: MISSING_GH },
    {
      description: "gh is signed out",
      gh: fakeGh({ isOk: false, reason: "To get started, run gh auth login" }),
    },
    {
      description: "gh is slow or offline",
      gh: fakeGh({ isOk: false, reason: "Command failed: gh api user" }),
    },
    {
      description: "the profile has no name",
      gh: fakeGh({ isOk: true, value: "TrazomGnagflow1756\t\n" }),
    },
    {
      description: "gh is signed in as someone else",
      gh: fakeGh({ isOk: true, value: `someone-else\t${NAME}\n` }),
    },
    {
      description: "the profile's name is one a record can't hold",
      gh: fakeGh({ isOk: true, value: "TrazomGnagflow1756\tMo\u0007zart\n" }),
    },
  ])("moves on to git's name when $description", async ({ gh }) => {
    // Given - no package.json person matches either

    // When - a name is suggested
    const name = await suggest(gh);

    // Then - it's git's user.name
    expect(name).toBe(GIT_NAME);
  });

  test.each([
    {
      author: `${NAME} <${GIT_EMAIL}> (https://example.com)`,
      description: "the string form, with a URL",
    },
    {
      author: `${NAME} <${GIT_EMAIL.toUpperCase()}>`,
      description: "the string form, the email cased another way",
    },
    {
      author: { email: GIT_EMAIL, name: NAME, url: "https://example.com" },
      description: "the object form",
    },
  ])(
    "suggests package.json's author whose email is git's, in $description",
    async ({ author }) => {
      // Given - an author with git's email, and no gh
      writeManifest({ author });

      // When - a name is suggested
      const name = await suggest();

      // Then - it's the author's name
      expect(name).toBe(NAME);
    }
  );

  test("suggests a contributor whose email is git's", async () => {
    // Given - an author with another email, and a matching contributor
    writeManifest({
      author: "Someone Else <else@example.com>",
      contributors: [
        null,
        "No Email",
        { name: "No Email Either" },
        `${NAME} <${GIT_EMAIL}>`,
      ],
    });

    // When - a name is suggested
    const name = await suggest();

    // Then - it's the contributor's name
    expect(name).toBe(NAME);
  });

  test.each([
    {
      description: "an author with another email",
      text: JSON.stringify({ author: `${NAME} <else@example.com>` }),
    },
    {
      description: "an author with no email",
      text: JSON.stringify({ author: NAME }),
    },
    {
      description: "an author with git's email and no name",
      text: JSON.stringify({ author: { email: GIT_EMAIL, name: 1 } }),
    },
    { description: "a package.json that isn't JSON", text: "{ not json" },
    { description: "a package.json that's a list", text: "[]" },
  ])("moves on to git's name with $description", async ({ text }) => {
    // Given - that package.json
    repo.write("package.json", text);

    // When - a name is suggested
    const name = await suggest();

    // Then - it's git's user.name
    expect(name).toBe(GIT_NAME);
  });

  test("moves on to git's name when there's no package.json", async () => {
    // Given - no package.json
    repo.git("rm", "--quiet", "package.json");

    // When - a name is suggested
    const name = await suggest();

    // Then - it's git's user.name
    expect(name).toBe(GIT_NAME);
  });

  test("skips package.json when git has no email", async () => {
    // Given - an author whose email is git's, then no email in git at all
    writeManifest({ author: `${NAME} <${GIT_EMAIL}>` });
    repo.git("config", "--unset", "user.email");
    vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");

    // When - a name is suggested
    const name = await suggest();

    // Then - it's git's user.name
    expect(name).toBe(GIT_NAME);
  });

  test("suggests nothing when no source gives a name", async () => {
    // Given - no gh, no package.json person, and no git name or email
    repo.git("config", "--unset", "user.email");
    repo.git("config", "--unset", "user.name");
    vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");

    // When - a name is suggested
    const name = await suggest();

    // Then - the field starts empty
    expect(name).toBe("");
  });
});
