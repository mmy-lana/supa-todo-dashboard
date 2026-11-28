/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // SEC-003: stop advertising the framework on every response.
  poweredByHeader: false,
  // SEC-003: browser security headers on every application response.
  // `frame-ancestors 'none'` ships as a single-directive CSP so CSP-capable
  // browsers enforce the framing restriction; `X-Frame-Options: DENY` covers
  // older agents. The rest closes MIME sniffing and referrer leakage.
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/object/**' },
    ],
    dangerouslyAllowSVG: false,
  },
};

export default nextConfig;