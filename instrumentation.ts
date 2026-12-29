// Runs once when the Next.js server boots (not during `next build`).
// The work lives in instrumentation-node.ts. Importing it inside this exact NEXT_RUNTIME check lets Next
// drop it from the edge build, which cannot resolve node: modules (an early return is not enough in dev).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerNode } = await import("./instrumentation-node");
    await registerNode();
  }
}
