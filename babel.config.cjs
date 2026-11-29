const { lucideIconImports } = require("./tools/babel/lucide-icon-imports.ts");

module.exports = function babelConfig(api) {
  api.cache(true);

  return {
    presets: ["babel-preset-expo"],
    plugins: [
      // Inlines `ENV.*` from .env.schema at bundle time.
      require("@varlock/expo-integration/babel-plugin"),
      lucideIconImports,
    ],
  };
};
