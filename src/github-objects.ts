/*
 * The GitHub call that reads git objects' IDs by revision expression, such
 * as `<commit>:<path>`, for `okf sign-off`, through GraphQL, with no clone.
 *
 * - A file answers its blob's ID, a folder its tree's, and a path or commit
 *   GitHub doesn't have answers nothing, with no error, as probed on
 *   2026-12-10.
 *
 * - Each expression is a variable, never written into the query, since a
 *   path comes from a record's own text.
 */

import type { Session } from "./github-client.ts";

import { readPath } from "./json.ts";

/**
 * How many expressions one query reads, so a pull request citing many files
 * takes a few queries, not one GitHub might refuse as too large: six cost
 * one rate-limit point when probed on 2026-12-10, and a hundred is assumed
 * to stay within GitHub's query limits, not checked.
 */
const EXPRESSIONS_PER_QUERY = 100;

/**
 * Read the ID of the object each expression names, or `undefined` for one
 * GitHub doesn't have.
 *
 * @returns each expression's object ID, by the expression.
 */
export async function readObjectIds(params: {
  /**
   * Revision expressions, such as a commit or `<commit>:<path>`.
   *
   * @example ["e8da3644c0b1…", "e8da3644c0b1…:src/a.ts"]
   */
  expressions: readonly string[];

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<Map<string, string | undefined>> {
  const { expressions, session } = params;
  const { owner, repo } = session.target;
  const unique = [...new Set(expressions)];
  const ids = new Map<string, string | undefined>();

  for (let start = 0; start < unique.length; start += EXPRESSIONS_PER_QUERY) {
    const chunk = unique.slice(start, start + EXPRESSIONS_PER_QUERY);
    const variables = Object.fromEntries(
      chunk.map((expression, index) => [`e${index}`, expression])
    );
    const answer = await session.octokit.graphql<unknown>(
      buildObjectsQuery(chunk.length),
      { ...variables, name: repo, owner }
    );

    const repository = readPath({ keys: ["repository"], value: answer });

    if (typeof repository !== "object" || repository === null) {
      throw new TypeError(
        `GitHub answered with no repository ${owner}/${repo}, as for a token that can't read it`
      );
    }

    for (const [index, expression] of chunk.entries()) {
      const object = readPath({ keys: [`o${index}`], value: repository });
      const oid = readPath({ keys: ["oid"], value: object });

      if (object !== null && typeof oid !== "string") {
        throw new TypeError(
          `GitHub answered without the object for ${expression}`
        );
      }

      ids.set(expression, typeof oid === "string" ? oid : undefined);
    }
  }

  return ids;
}

/** Build the query that reads `count` objects, one alias each. */
function buildObjectsQuery(count: number): string {
  const indexes = Array.from({ length: count }, (_, index) => index);
  const declared = indexes.map((index) => `$e${index}: String!`).join(", ");
  const fields = indexes
    .map((index) => `o${index}: object(expression: $e${index}) { oid }`)
    .join("\n    ");

  return `query ObjectIds($owner: String!, $name: String!, ${declared}) {
  repository(owner: $owner, name: $name) {
    ${fields}
  }
}`;
}
