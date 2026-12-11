import type { Metadata, Viewport } from 'next';
import './globals.css';
import '@/components/v2/tokens.css';
import '@/components/v2/home.css';
import '@/components/v2/moves.css';
import '@/components/v2/cards.css';
import '@/components/v2/parcels.css';
import '@/components/v2/analysis.css';
import '@/components/v2/profile.css';
import '@/components/v2/phase7.css';
import '@/components/v2/loading.css';
import ViewportGuard from '@/components/v2/ViewportGuard';

export const metadata: Metadata = {
  title: 'Settle',
  description: 'Receitas, faturas, parcelas e contas fixas — e o quanto dos próximos meses já está comprometido.',
  robots: { index: false, follow: false }, // painel privado: fora de buscadores
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // §8.9 tarefa 3: SEM maximumScale/userScalable de propósito. Travar
  // a escala impediria o pinch de acessibilidade (e o iOS moderno o
  // ignora para pinch de qualquer forma). O zoom involuntário é
  // eliminado nas causas: campo >=17px, touch-action manipulation
  // (sem double-tap), foco só após a animação de escala assentar e
  // blur/restauração ao fechar o teclado (ViewportGuard).
};

/**
 * Script anti-flash: aplica o tema salvo (localStorage/cookie) antes da
 * primeira pintura. Padrão: dark (visual futurista do modelo original).
 */
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('df-theme')||(document.cookie.match(/(?:^|; )df-theme=([^;]*)/)||[])[1]||'dark';if(t!=='light')t='dark';document.documentElement.setAttribute('data-theme',t);document.documentElement.style.colorScheme=t;}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" data-theme="dark" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600;700&family=Inter:wght@400;500;600;700;800;900&family=Sora:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen"><ViewportGuard />{children}</body>
    </html>
  );
}
