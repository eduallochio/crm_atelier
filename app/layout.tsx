import type { Metadata } from "next";
import { Cormorant_Garamond } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";
import { Toaster } from "sonner";
import { CookieConsentBanner } from "@/components/cookie-consent-banner";

// Separado em duas declarações (normal/italic) para contornar um bug do
// Turbopack no Next.js 16.1 com next/font/google: múltiplos weight + múltiplos
// style juntos quebram o build com "next/font/google queries have exactly one entry"
const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  style: ["normal"],
  variable: "--font-cormorant",
});

const cormorantItalic = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  style: ["italic"],
  variable: "--font-cormorant-italic",
});
// nudge para invalidar cache de build da Vercel com módulo de fonte Turbopack obsoleto

export const metadata: Metadata = {
  title: "Meu Atelier - Sistema de Gestão para Ateliês de Costura e Artesanato",
  description: "Sistema completo de gestão para ateliês: controle de clientes, ordens de serviço, financeiro e muito mais. Grátis para começar, sem cartão de crédito.",
  keywords: [
    "CRM para ateliê",
    "gestão de ateliê",
    "sistema para costura",
    "controle de ordens de serviço",
    "gestão de clientes",
    "software para costureira",
    "gestão financeira ateliê",
    "sistema para artesanato",
    "relatório de lucro por serviço",
    "relatório de desempenho para ateliê",
    "exportar dados do ateliê",
    "backup de dados para ateliê",
    "contrato de prestação de serviço para ateliê",
    "contrato de costura em PDF",
    "calculadora de precificação para ateliê",
    "como precificar costura"
  ],
  authors: [{ name: "Meu Atelier" }],
  creator: "Meu Atelier",
  publisher: "Meu Atelier",
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  metadataBase: new URL('https://meuateliersistema.com.br'),
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: "Meu Atelier - Sistema de Gestão para Ateliês",
    description: "Sistema completo de gestão para ateliês: controle de clientes, ordens de serviço, financeiro e muito mais. Grátis para começar.",
    url: 'https://meuateliersistema.com.br',
    siteName: 'Meu Atelier',
    locale: 'pt_BR',
    type: 'website',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'Meu Atelier — sistema de gestão para ateliês de costura e artesanato',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: "Meu Atelier - Sistema de Gestão para Ateliês",
    description: "Sistema completo de gestão para ateliês: controle de clientes, ordens de serviço, financeiro e muito mais.",
    images: ['/og-image.png'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/favicon.svg',        type: 'image/svg+xml' },
      { url: '/favicon-16x16.png',  sizes: '16x16',   type: 'image/png' },
      { url: '/favicon-32x32.png',  sizes: '32x32',   type: 'image/png' },
      { url: '/logo-192.png',       sizes: '192x192', type: 'image/png' },
      { url: '/logo-512.png',       sizes: '512x512', type: 'image/png' },
    ],
    apple: { url: '/logo-192.png', sizes: '180x180', type: 'image/png' },
    shortcut: '/favicon.svg',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content="#c8714a" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Meu Atelier" />
        <script dangerouslySetInnerHTML={{
          __html: `
            if ('serviceWorker' in navigator) {
              window.addEventListener('load', function() {
                navigator.serviceWorker.register('/sw.js');
              });
            }
          `
        }} />
      </head>
      <body className={`${cormorant.variable} ${cormorantItalic.variable} font-sans antialiased bg-background text-foreground`}>
        <Providers>
          {children}
          <Toaster position="top-right" richColors />
          <CookieConsentBanner />
        </Providers>
      </body>
    </html>
  );
}
