
const js = require("@eslint/js");
const globals = require("globals");

module.exports = [
  {
    ignores: [
      "node_modules/**",
      "coverage/**",
      "tests/**",
      "eslint.config.js"
    ]
  },
  {
    ...js.configs.recommended,

    files: ["**/*.js"],

    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: globals.node
    },

    rules: {
      ...js.configs.recommended.rules,

      // Medir complejidad ciclomática
      "no-unused-vars": "off",
      complexity: ["warn", 10]
    }
  }
];
