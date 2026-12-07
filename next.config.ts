import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  outputFileTracingRoot: process.cwd(),
  outputFileTracingIncludes: {
    '/api/toilets': ['./public/toilets-snapshot.geojson'],
  },
}

export default nextConfig
