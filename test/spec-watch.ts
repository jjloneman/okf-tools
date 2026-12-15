/*
 * Fabricated upstream state for the spec watch's tests, with the fake `fetch`
 * from `./github.ts` passed on, so its tests import one module.
 *
 * - Every repo, SHA, and title here is made up.
 *
 * - An exported text built from other names is joined with `+`, so it keeps
 *   the `string` annotation `isolatedDeclarations` needs, which lint drops
 *   from a template.
 */

import type { SpecPin } from "../scripts/spec-watch/pin.ts";

import { API, type FakeRoute } from "./github.ts";

export {
  API,
  createFakeFetch,
  type FakeFetch,
  type FakeRequest,
  type FakeRoute,
} from "./github.ts";

/** The pinned commit of the fabricated spec. */
export const PIN_SHA = "1111111111111111111111111111111111111111";

/** A newer commit to the fabricated spec. */
export const HEAD_SHA = "2222222222222222222222222222222222222222";

/** A fabricated pin, as `spec/upstream.json` would hold it. */
export const PIN: SpecPin = {
  candidates: ["acme/next-home"],
  path: "okf/SPEC.md",
  repo: "acme/spec",
  sha: PIN_SHA,
  version: "0.2",
};

/** The URL of the first page of the fabricated spec's releases. */
export const RELEASES_URL: string =
  API + "/repos/acme/spec/releases?per_page=100&page=1";

/** The URL of the fabricated spec's owner's newest repos. */
export const SIBLINGS_URL: string =
  API + "/users/acme/repos?sort=created&direction=desc&per_page=100";

/** The URL of the first page of the fabricated spec's tags. */
export const TAGS_URL: string =
  API + "/repos/acme/spec/tags?per_page=100&page=1";

/** A fabricated secret ntfy topic. */
export const TOPIC = "fake-topic-0123";

/**
 * The routes that answer every read of a fabricated upstream.
 *
 * - The spec's commits are `headSha`, then `pinSha` when they differ; the spec
 *   at `headSha` reads `version`, and at `pinSha` the pin's `0.2`.
 *
 * - The READMEs never change, no pull request, release, or tag exists, the
 *   one candidate home is private, and the owner has no newer repo.
 */
export function createUpstreamRoutes({
  headSha,
  pinSha,
  version,
}: {
  /** The newest commit to the spec. */
  headSha: string;

  /** The SHA the run pins, which may be an override. */
  pinSha: string;

  /** The version line of the spec at `headSha`. */
  version: string;
}): FakeRoute[] {
  const commitShas = headSha === pinSha ? [headSha] : [headSha, pinSha];
  const specUrl = `${API}/repos/acme/spec/contents/okf/SPEC.md`;
  const folderReadmeUrl = `${API}/repos/acme/spec/readme/okf`;

  return [
    {
      body: { archived: false, full_name: "acme/spec" },
      url: `${API}/repos/acme/spec`,
    },
    {
      body: commitShas.map((sha) => ({
        commit: {
          author: { date: "2026-08-21T10:00:00Z" },
          committer: { date: "2026-08-21T10:00:00Z" },
          message: `Update the spec at ${sha.slice(0, 7)}`,
        },
        html_url: `https://github.com/acme/spec/commit/${sha}`,
        sha,
      })),
      url: `${API}/repos/acme/spec/commits?path=okf%2FSPEC.md&per_page=100`,
    },
    { body: `**Version ${version}**\n`, url: `${specUrl}?ref=${headSha}` },
    { body: "**Version 0.2**\n", url: `${specUrl}?ref=${pinSha}` },
    { body: "# Spec\n", url: `${API}/repos/acme/spec/readme` },
    { body: "# Spec\n", url: `${API}/repos/acme/spec/readme?ref=${pinSha}` },
    { body: "# Folder\n", url: folderReadmeUrl },
    { body: "# Folder\n", url: `${folderReadmeUrl}?ref=${pinSha}` },
    {
      body: [],
      url: `${API}/repos/acme/spec/releases?per_page=100&page=1`,
    },
    { body: [], url: `${API}/repos/acme/spec/tags?per_page=100&page=1` },
    {
      body: [],
      url: `${API}/users/acme/repos?sort=created&direction=desc&per_page=100`,
    },
    {
      body: [],
      url: `${API}/repos/acme/spec/pulls?state=open&per_page=100&page=1`,
    },
    { body: { private: true }, url: `${API}/repos/acme/next-home` },
  ];
}
