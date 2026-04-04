import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    'llamaindex',
    '@llamaindex/core',
    '@llamaindex/openai',
    '@llamaindex/readers',
    '@llamaindex/env',
    '@llamaindex/node-parser',
    '@llamaindex/workflow',
  ],
};

export default nextConfig;
