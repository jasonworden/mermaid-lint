# @mermaid-lint/eslint-plugin

**Experimental.** An ESLint plugin that lints [Mermaid](https://mermaid.js.org/)
diagrams with your project's own mermaid 13. It needs mermaid 13 installed in
the project; a project on mermaid 12 gets an error from `preload()`.

```js
// eslint.config.mjs
import markdown from "@eslint/markdown";
import mermaidLint from "@mermaid-lint/eslint-plugin";

await mermaidLint.preload();

export default [
  { files: ["**/*.md"], plugins: { markdown }, language: "markdown/gfm" },
  ...mermaidLint.configs.recommended,
];
```
