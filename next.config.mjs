/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  async headers() {
    const csp = [
      "default-src 'self'",
      // Scripts: apenas do próprio domínio (o widget da Pluggy, quando for
      // ligado, exige adicionar o domínio do SDK aqui — ver README).
      "script-src 'self' 'unsafe-inline'",
      // Estilos: próprio domínio + Google Fonts (Outfit / JetBrains Mono).
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob:",
      // Chamadas de API: próprio domínio + API da Pluggy (server-side, mas
      // o widget no navegador também fala com ela quando for ligado).
      "connect-src 'self' https://api.pluggy.ai",
      "frame-src 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "upgrade-insecure-requests",
    ].join('; ');

    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value:
              'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
