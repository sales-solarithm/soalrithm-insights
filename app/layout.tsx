import type { Metadata } from 'next';
import './globals.css';
import { OwnerAuthProvider } from '@/src/context/OwnerAuthContext';
import { ThemeProvider } from '@/src/context/ThemeContext';
import OwnerAuthGuard from '@/src/components/OwnerAuthGuard';
import { DataCacheProvider } from '@/src/components/DataCacheContext';

export const metadata: Metadata = {
  title: 'Solarithm Universe',
  description: 'Solarithm Universe · Enterprise Operational & Financial Command Center',
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/solarithm-app-icon.svg', type: 'image/svg+xml' }
    ],
    shortcut: '/favicon.svg',
    apple: '/solarithm-app-icon.svg',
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
