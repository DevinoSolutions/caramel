import path from 'path';

/** @type {import('next').NextConfig} */
const nextConfig = {
    outputFileTracingRoot: path.join(process.cwd(), '../../'),
    turbopack: {
        root: path.join(process.cwd(), '../../'),
    },
    images: {
        remotePatterns: [
            {
                protocol: 'https',
                hostname: 'www.google.com',
                port: '',
                pathname: '/s2/favicons/**',
            },
        ],
    },
}

export default nextConfig
