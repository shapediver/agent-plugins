// Antigravity routing evals: `node tools/evals/src/antigravity.ts` (npm run eval:antigravity).
//
// Stub: a non-interactive `agy` run is still to verify (M0 plan, WP9), and no
// `agy` CLI was available when the runners were written. Until then routing in
// Antigravity is checked by hand with the install matrix.

export const MESSAGE = "agy not installed; run the manual routing check in docs/testing/m0-install-matrix.md";

export function main(): number {
  console.error(MESSAGE);
  return 1;
}

if (import.meta.main) process.exitCode = main();
