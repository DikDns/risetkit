import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_SERVER } from "next/constants";

export default async function config(phase: string): Promise<NextConfig> {
  if (phase === PHASE_DEVELOPMENT_SERVER || phase === PHASE_PRODUCTION_SERVER) {
    await import("./src/env.js");
  }

  return {
    agentRules: false,
    poweredByHeader: false,
    experimental: {
      optimizePackageImports: ["lucide-react", "radix-ui"],
    },
  };
}
