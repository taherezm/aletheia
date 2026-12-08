import type { NextConfig } from "next";
const pages = process.env.GITHUB_PAGES === "true";
const config: NextConfig = {
  devIndicators: false,
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || "",
  ...(pages ? {
    output: "export" as const,
    trailingSlash: true,
    // UI routes are .tsx. The server-only .ts API route stays in normal builds.
    pageExtensions: ["tsx", "jsx"],
  } : {}),
  env: { NEXT_PUBLIC_STATIC_EXPORT: pages ? "true" : "false" },
};
export default config;
