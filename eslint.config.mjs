import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

const eslintConfig = defineConfig([
  ...nextVitals,
  {
    rules: {
      // Esta regla marca el patrón "cargar datos al montar" (useEffect que
      // llama a una función que hace setLoading/setDatos). Es un aviso de
      // rendimiento, no un bug: se deja como advertencia hasta migrar la
      // carga de datos a Server Components. No ocultar otros errores aquí.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
