/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  async headers() {
    const csp = [
      "default-src 'self'",
      // Scripts: apenas do próprio domínio (o SDK do widget da Pluggy é
      // empacotado localmente via react-pluggy-connect — nenhum script
      // externo é carregado), + os CDNs do Leaflet (mapa de ATMs da v2,
      // carregado sob demanda só na tela de Cartões).
      "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com",
      // Estilos: próprio domínio + Google Fonts (Outfit / JetBrains Mono /
      // Inter) + CDNs do Leaflet.
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net https://unpkg.com",
      "font-src 'self' https://fonts.gstatic.com",
      // Imagens: próprio domínio + data/blob + tiles escuros do ArcGIS
      // (mapa de ATMs da v2).
      "img-src 'self' data: blob: https://server.arcgisonline.com",
      // Chamadas de API: próprio domínio + API da Pluggy (server-side) e o
      // domínio do widget Pluggy Connect (o SDK no navegador fala com ele)
      // + Overpass (busca de ATMs próximos, mapa da v2).
      "connect-src 'self' https://api.pluggy.ai https://connect.pluggy.ai https://overpass-api.de https://overpass.kumi.systems https://overpass.private.coffee",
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
            // Geolocalização liberada para o próprio app: o mini-mapa de
            // ATMs da tela de Cartões (Fase 3) pede a posição do usuário
            // ao abrir a tela — sem isto o navegador bloqueia o pedido e
            // o mapa cai sempre em "localização negada". Todo o resto
            // continua bloqueado.
            value:
              'camera=(), microphone=(), geolocation=(self), payment=(), usb=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
