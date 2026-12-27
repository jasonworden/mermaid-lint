// What wrangler.jsonc's `rules` make of the files `docs-mcp:build` writes.
declare module '*.txt' {
  const text: string;
  export default text;
}
declare module '*.bin' {
  const data: ArrayBuffer;
  export default data;
}
