import type { NextConfig } from 'next';

// Static export: the frontend is plain files (Cloudflare Pages); all logic lives in the Worker.
const nextConfig: NextConfig = {
  output: 'export',
  images: { unoptimized: true },
};

export default nextConfig;
