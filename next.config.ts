import type { NextConfig } from "next";

// `npm run build:example` sets NEXT_PUBLIC_HOSTED_EXAMPLE=true to export the no-account example to docs/try/.
const hostedExample = process.env.NEXT_PUBLIC_HOSTED_EXAMPLE === "true";
const basePath = hostedExample ? "/sfguide-customer-360-next-best-action/try" : "";

const nextConfig: NextConfig = hostedExample
  ? { output: "export", basePath, trailingSlash: true, images: { unoptimized: true }, env: { NEXT_PUBLIC_BASE_PATH: basePath } }
  : { serverExternalPackages: ["snowflake-sdk"], devIndicators: false, env: { NEXT_PUBLIC_BASE_PATH: "" } };

export default nextConfig;
