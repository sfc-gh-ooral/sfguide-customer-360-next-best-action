import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  // The app reads localStorage and the DOM after hydration and resets loading state when inputs change;
  // it doesn't use the React Compiler, so this compiler-advisory rule is off.
  { rules: { "react-hooks/set-state-in-effect": "off" } },
  globalIgnores([".next/**", "out/**", "docs/try/**", "next-env.d.ts", ".api-parked/**"]),
]);
