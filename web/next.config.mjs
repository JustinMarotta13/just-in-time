/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config, { dev }) => {
    if (dev) {
      config.watchOptions = {
        ...config.watchOptions,
        aggregateTimeout: 300,
        ...(process.env.WATCHPACK_POLLING ? { poll: 1000 } : {}),
      };
    }
    return config;
  },
};

export default nextConfig;
