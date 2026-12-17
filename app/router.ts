import type { iAppRouteState } from "@aio-ui/core";

/**
 * Single-page router.
 *
 * `AioApp` requires a router slot even for a one-page app, so this filler answers
 * that contract without pulling `@aio-ui/router`.
 */
export class SinglePageRouter {
  static readonly slot = "router" as const;

  parseUrlHash(): iAppRouteState {
    return { route: "home", theme: null, fragment: "" };
  }

  navigate(): void {}
  updateValidRoutes(): void {}
  destroy(): void {}
}
