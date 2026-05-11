/** @type {import('next').NextConfig} */
const basePath = process.env.NEXT_BASE_PATH || '';

const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  ...(basePath ? { basePath } : {}),
  allowedDevOrigins: ['187.124.77.143', '127.0.0.1', 'localhost'],
  serverExternalPackages: [
    '@se-platform/database',
    '@prisma/client',
    '.prisma/client',
    'bcryptjs',
  ],
  turbopack: {},
};
export default nextConfig;
