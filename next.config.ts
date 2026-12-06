import type { NextConfig } from 'next';

// Static export: the frontend is plain files (GitHub Pages); all logic lives in the Worker.
const nextConfig: NextConfig = {
  output: 'export',
  // GitHub Pages project sites live under /<repo>; the Pages workflow sets this.
  basePath: process.env.NEXT_BASE_PATH || '',
  // GitHub Pages serves dir/index.html reliably; avoids repo.html vs repo/ clashes.
  trailingSlash: true,
  images: { unoptimized: true },
};

export default nextConfig;
