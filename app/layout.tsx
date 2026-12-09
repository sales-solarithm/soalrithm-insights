import type { Metadata } from 'next';
import './globals.css';
import { OwnerAuthProvider } from '@/src/context/OwnerAuthContext';
import { ThemeProvider } from '@/src/context/ThemeContext';
import OwnerAuthGuard from '@/src/components/OwnerAuthGuard';

export const metadata: Metadata = {
  title: 'Solarithm Universe',
  description: 'Executive Project & Financial Management Console',
  icons: {
    icon: '/solarithm-app-icon.svg',
    shortcut: '/solarithm-app-icon.svg',
    apple: '/solarithm-app-icon.svg',
  },
  openGraph: {
    title: 'Solarithm Universe',
    description: 'Executive Project & Financial Management Console',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Solarithm Universe',
    description: 'Executive Project & Financial Management Console',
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
            <OwnerAuthGuard>{children}</OwnerAuthGuard>
          </OwnerAuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
