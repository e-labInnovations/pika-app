import type { CodegenConfig } from "@graphql-codegen/cli";
require("dotenv").config();

const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3333";

const config: CodegenConfig = {
  overwrite: true,
  // GRAPHQL_SCHEMA_FILE: a printed schema file (e.g. from the backend's
  // `payload-graphql generate:schema`) to generate before the backend is deployed.
  schema: process.env.GRAPHQL_SCHEMA_FILE ?? `${apiUrl}/api/graphql`,
  documents: "src/services/gql/**/*.{gql,graphql}",
  generates: {
    "./src/services/gql/types/": {
      preset: "client",
      plugins: [],
      presetConfig: {
        fragmentMasking: false,
      },
      config: {
        namingConvention: "keep",
      },
    },
  },
};

export default config;
