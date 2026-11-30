// Stand-in for the `re2js` package (~150 KB, ~35 KB gzip), which the Firestore SDK bundles only to
// evaluate regex/LIKE expressions of *Pipeline* queries on the client. The app never uses Pipelines,
// so a thin native-RegExp version keeps those code paths working in principle while keeping
// ~12 % of the startup JavaScript off phones. Aliased in vite.config.ts.
export const RE2JS = {
  compile(pattern: string) {
    const contains = new RegExp(pattern, 'u');
    const whole = new RegExp(`^(?:${pattern})$`, 'u');
    return {
      test: (s: string) => contains.test(s),
      matches: (s: string) => whole.test(s),
    };
  },
};
export default { RE2JS };
