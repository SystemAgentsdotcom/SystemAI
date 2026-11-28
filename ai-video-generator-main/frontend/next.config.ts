import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Build to static files in ./out; the FastAPI server serves them in production.
  output: "export",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
