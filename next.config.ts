import type { NextConfig } from 'next';

// Static export: the frontend is plain files (Cloudflare Pages); all logic lives in the Worker.
const nextConfig: NextConfig = {
  output: 'export',
  // GitHub Pages serves dir/index.html reliably; avoids repo.html vs repo/ clashes.
  trailingSlash: true,
  images: { unoptimized: true },
};

export default nextConfig;
