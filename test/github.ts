/*
 * A fake `fetch` for the tests of the scripts' GitHub client and the scripts
 * that use it.
 *
 * - The fake answers only the requests a test lists, and throws for any other,
 *   so a test can never reach the real network.
 */

/** A fake `fetch`, with the requests it received. */
export type FakeFetch = {
  /**
   * The `fetch` to inject.
   *
   * @example `createGitHubClient({ fetch: fake.fetch, token: "t" })`
   */
  fetch: typeof fetch;

  /**
   * Every request received, in order.
   *
   * @example `[{ method: "GET", url: "https://api.github.com/repos/a/b" }]`
   */
  requests: FakeRequest[];
};

/** One request the fake `fetch` received. */
export type FakeRequest = {
  /**
   * The request's body, when it sent a string.
   *
   * @example `'{"title":"t"}'`
   */
  body: string | undefined;

  /**
   * The request's headers, with lowercase names.
   *
   * @example `{ accept: "application/vnd.github+json" }`
   */
  headers: Record<string, string>;

  /**
   * The request method.
   *
   * @example "GET"
   */
  method: string;

  /**
   * The full URL requested.
   *
   * @example "https://api.github.com/repos/acme/spec"
   */
  url: string;
};

/** One answer the fake `fetch` gives, to the request it matches. */
export type FakeRoute = {
  /**
   * The body to answer with: a string as it is, anything else as JSON.
   *
   * @example `{ full_name: "acme/spec" }`
   */
  body?: unknown;

  /**
   * An error to throw instead of answering, as a network failure would.
   *
   * @example `new Error("socket hang up")`
   */
  error?: Error;

  /**
   * The request method it matches.
   *
   * @example "POST"
   */
  method?: "GET" | "POST";

  /**
   * The status to answer with.
   *
   * @example 404
   */
  status?: number;

  /**
   * The full URL it matches.
   *
   * @example "https://api.github.com/repos/acme/spec"
   */
  url: string;
};

/** The GitHub REST API's root, which every client path is joined to. */
export const API = "https://api.github.com";

/** Build a fake `fetch` that answers only the given routes. */
export function createFakeFetch(routes: FakeRoute[]): FakeFetch {
  const requests: FakeRequest[] = [];

  /** Answer one request from the first route that matches it. */
  function fakeFetch(
    ...[input, init]: Parameters<typeof fetch>
  ): Promise<Response> {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? "GET";

    requests.push({
      body: typeof init?.body === "string" ? init.body : undefined,
      headers: Object.fromEntries(new Headers(init?.headers)),
      method,
      url,
    });

    const route = routes.find(
      (candidate) =>
        candidate.url === url && (candidate.method ?? "GET") === method
    );

    if (route === undefined) {
      return Promise.reject(new Error(`No fake route for ${method} ${url}`));
    }

    if (route.error !== undefined) {
      return Promise.reject(route.error);
    }

    const text =
      typeof route.body === "string" ? route.body : JSON.stringify(route.body);

    return Promise.resolve(new Response(text, { status: route.status ?? 200 }));
  }

  return { fetch: fakeFetch, requests };
}
