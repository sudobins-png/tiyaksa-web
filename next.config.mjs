/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  experimental: {
    optimizeCss: true,
  },
  async redirects() {
    // Historical URLs reported by Webmaster. Only exact URLs with verified
    // canonical live destinations are redirected (no broad blog catch-all).
    return [
      { source: '/blog/fitolamp-dlya-kvartiry-kak-vybrat', destination: '/blog/fitolamp-dlya-kvartiry-kak-vybrat-2', permanent: true },
      { source: '/blog/gipsokartonne-osnovaniye-pola-ukladka-gvl/blog/shumoizolyaciya-sten-pri-remonte', destination: '/blog/shumoizolyaciya-sten-pri-remonte', permanent: true },
      { source: '/blog/napolnoe-pokrytie-dlya-kukhni/blog/kak-rasschitat-kolichestvo-laminata', destination: '/blog/kak-rasschitat-kolichestvo-laminata', permanent: true },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'tiyaksa.ru', pathname: '/blog/wp-content/**' },
    ],
  },
};

export default nextConfig;
