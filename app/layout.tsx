import type { Metadata } from 'next';
import './globals.css';
import { OwnerAuthProvider } from '@/src/context/OwnerAuthContext';
import { ThemeProvider } from '@/src/context/ThemeContext';
import OwnerAuthGuard from '@/src/components/OwnerAuthGuard';
import { DataCacheProvider } from '@/src/components/DataCacheContext';

export const metadata: Metadata = {
  title: 'Solarithm Universe',
  description: 'Solarithm Universe · Enterprise Operational & Financial Command Center',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Solarithm Universe',
  },
  icons: {
    icon: [
      { url: '/favicon.svg?v=2', type: 'image/svg+xml' },
      { url: '/pwa-192x192.png?v=2', sizes: '192x192', type: 'image/png' },
      { url: '/pwa-512x512.png?v=2', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/favicon.svg?v=2',
    apple: [
      { url: '/apple-touch-icon.png?v=2', sizes: '180x180', type: 'image/png' },
      { url: '/solarithm-app-icon.svg?v=2', type: 'image/svg+xml' },
    ],
  },
  openGraph: {
    title: 'Solarithm Universe',
    description: 'Solarithm Universe · Enterprise Operational & Financial Command Center',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Solarithm Universe',
    description: 'Solarithm Universe · Enterprise Operational & Financial Command Center',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className="dark">
      <body
        className="bg-white text-gray-900 dark:bg-[#121212] dark:text-white min-h-screen font-sans antialiased transition-colors"
        suppressHydrationWarning
      >
        <ThemeProvider>
          <OwnerAuthProvider>
            <OwnerAuthGuard>
              <DataCacheProvider>
                {children}
              </DataCacheProvider>
            </OwnerAuthGuard>
          </OwnerAuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
