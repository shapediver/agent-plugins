// Which skills a correct route may load, following "Skills and routing" in the main plan:
//   - every request starts at `shapediver-router`, which hands over to exactly one skill;
//   - exception: install, connect and check requests may open `shapediver-setup` directly
//     (Codex opens it as its onboarding skill);
//   - `shapediver-appbuilder` is the routing-only entry of the App Builder family and may sit
//     between the router and one `shapediver-appbuilder-*` skill.
// Anything else that loads besides the expected skill is a misroute: an act request that also
// loads a build skill must fail, however the final answer looks.

export const ROUTER = "shapediver-router";
export const SETUP = "shapediver-setup";
export const APPBUILDER_FAMILY = "shapediver-appbuilder";

export interface Route {
  /** Skills that may load in a correct run (the expected skill included). */
  allowed: string[];
  /** Whether the router must load before the expected skill. */
  routerFirst: boolean;
}

export function routeFor(skill: string): Route {
  if (skill === ROUTER) return { allowed: [ROUTER], routerFirst: false };
  if (skill === SETUP) return { allowed: [ROUTER, SETUP], routerFirst: false };
  const allowed = [ROUTER, skill];
  if (skill.startsWith(`${APPBUILDER_FAMILY}-`)) allowed.splice(1, 0, APPBUILDER_FAMILY);
  return { allowed, routerFirst: true };
}

/**
 * Whether the plugin skills in `used` (in load order) form a correct route to `skill`:
 * the skill loaded, nothing outside its route loaded, and the router came first when required.
 */
export function followsRoute(skill: string, used: readonly string[], known: readonly string[]): boolean {
  const loaded = used.filter((name) => known.includes(name));
  if (!loaded.includes(skill)) return false;
  const route = routeFor(skill);
  if (loaded.some((name) => !route.allowed.includes(name))) return false;
  return !route.routerFirst || loaded[0] === ROUTER;
}
