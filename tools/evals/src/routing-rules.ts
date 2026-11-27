// Which skills a correct route may load, following "Skills and routing" in the main plan:
//   - `shapediver-router` may load first for any request; it is required only where it is the
//     expected skill (account requests and unclear ones). Clear requests may open their skill
//     directly (decided 2026-11-27: Claude skips the router for about 40% of them);
//   - install, connect and check requests may open `shapediver-setup` directly;
//   - `shapediver-appbuilder` is the routing-only entry of the App Builder family and may sit
//     before one `shapediver-appbuilder-*` skill; a request expected there may also open one
//     family skill directly;
//   - a router query (`shapediver-router/eval_queries.json`, unclear requests) may hand over:
//     besides the router, the skills of one other route may load;
//   - `shapediver-platform-geometry-workflows` may read both backend skills after it.
// Anything else that loads besides the expected skill is a misroute: an act request that also
// loads a build skill must fail, however the final answer looks.

export const ROUTER = "shapediver-router";
export const SETUP = "shapediver-setup";
export const APPBUILDER_FAMILY = "shapediver-appbuilder";
export const WORKFLOWS = "shapediver-platform-geometry-workflows";
export const WORKFLOW_PARTS = ["shapediver-platform-backend", "shapediver-geometry-backend"];

export interface Route {
  /** Skills that may load in a correct run (the expected skill included). */
  allowed: string[];
}

export function routeFor(skill: string): Route {
  if (skill === ROUTER) return { allowed: [ROUTER] };
  const allowed = [ROUTER, skill];
  if (skill.startsWith(`${APPBUILDER_FAMILY}-`)) allowed.splice(1, 0, APPBUILDER_FAMILY);
  if (skill === WORKFLOWS) allowed.push(...WORKFLOW_PARTS);
  return { allowed };
}

/**
 * Whether the plugin skills in `used` form a correct route to `skill`: the skill loaded and
 * nothing outside its route loaded. The order is not checked. With `handoff`, the router may
 * hand over to one other route.
 */
export function followsRoute(skill: string, used: readonly string[], known: readonly string[], handoff = false): boolean {
  const loaded = used.filter((name) => known.includes(name));
  if (skill === APPBUILDER_FAMILY) {
    const members = loaded.filter((name) => name.startsWith(`${APPBUILDER_FAMILY}-`));
    if (members.length > 1 || (!loaded.includes(skill) && members.length === 0)) return false;
    return loaded.every((name) => name === ROUTER || name === skill || members.includes(name));
  }
  if (!loaded.includes(skill)) return false;
  if (handoff && skill === ROUTER) {
    const others = loaded.filter((name) => name !== ROUTER);
    return others.length === 0 || others.some((target) => others.every((name) => routeFor(target).allowed.includes(name)));
  }
  const route = routeFor(skill);
  return loaded.every((name) => route.allowed.includes(name));
}
