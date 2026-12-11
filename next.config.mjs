/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  async headers() {
    const csp = [
      "default-src 'self'",
      // Scripts: apenas do próprio domínio (o SDK do widget da Pluggy é
      // empacotado localmente via react-pluggy-connect — nenhum script
      // externo é carregado).
      "script-src 'self' 'unsafe-inline'",
      // Estilos: próprio domínio + Google Fonts (Outfit / JetBrains Mono /
      // Inter / Sora).
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      // Imagens: próprio domínio + data/blob (logos embutidos, foto).
      "img-src 'self' data: blob:",
      // Chamadas de API: próprio domínio + API da Pluggy (server-side) e o
      // domínio do widget Pluggy Connect (o SDK no navegador fala com ele).
      "connect-src 'self' https://api.pluggy.ai https://connect.pluggy.ai",
      // O widget Pluggy Connect abre em iframe de connect.pluggy.ai.
      "frame-src https://connect.pluggy.ai",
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
            // Nada de câmera/microfone/localização/pagamento/USB: o app
            // não usa nenhum deles (o mini-mapa de caixas que pedia a
            // posição foi removido em 2026-12-11).
            value:
              'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
