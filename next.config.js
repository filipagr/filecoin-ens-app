/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Synapse SDK + viem are browser-safe; mark as transpiled if bundler complains.
  transpilePackages: ["@filoz/synapse-sdk"],
};
module.exports = nextConfig;
