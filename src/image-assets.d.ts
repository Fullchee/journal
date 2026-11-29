// Metro resolves a bundled asset to a numeric module id.
declare module "*.png" {
  const source: number;
  export default source;
}
