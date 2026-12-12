import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  /**
   * ffmpeg.wasm's multi-threaded core needs SharedArrayBuffer, which needs
   * cross-origin isolation. We use the single-threaded core instead, so no
   * special headers are required and the demo works on any static host.
   */
  async headers() {
    return [
      {
        source: '/fonts/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ];
  },
};

export default nextConfig;
