import nextVitals from "eslint-config-next/core-web-vitals";

const config = [
  ...nextVitals,
  {
    // New with Next 16. They prepare code for the React Compiler, which this
    // app does not use, and flag patterns that predate them.
    rules: {
      "react-hooks/immutability": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/static-components": "warn",
    },
  },
  { ignores: [".next/**", "public/**", "next-env.d.ts"] },
];

export default config;
