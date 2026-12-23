/** @type {import('next').NextConfig} */
const nextConfig = {
  // Rewrites to support PostHog ingestion and assets
  async rewrites() {
    return [
      {
        source: '/ingest/static/:path*',
        destination: 'https://eu-assets.i.posthog.com/static/:path*',
      },
      {
        source: '/ingest/:path*',
        destination: 'https://eu.i.posthog.com/:path*',
      },
      {
        source: '/ingest/decide',
        destination: 'https://eu.i.posthog.com/decide',
      },
    ];
  },
  // This is required to support PostHog trailing slash API requests
  skipTrailingSlashRedirect: true,
  // Do not write an AGENTS.md on every `next dev`
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
