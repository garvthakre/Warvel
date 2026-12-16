import type { Metadata } from 'next';
import {
  Big_Shoulders,
  IBM_Plex_Mono,
  IBM_Plex_Sans,
} from 'next/font/google';
import { Analytics } from '@vercel/analytics/next';
import './globals.css';

const bigShoulders = Big_Shoulders({
  weight: '800',
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-big-shoulders',
});

const ibmSans = IBM_Plex_Sans({
  weight: ['400', '500', '600', '700'],
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-ibm-sans',
});

const ibmMono = IBM_Plex_Mono({
  weight: ['400', '600', '700'],
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-ibm-mono',
});

function resolveMetadataBase(): URL {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
    process.env.VERCEL_URL?.trim() ||
    'http://localhost:3000';

  const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    return new URL(normalized);
  } catch {
    return new URL('http://localhost:3000');
  }
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: 'Warvel',
  description:
    'Pick a side, draft four cards, and battle a live rival—or the bot—in four stat rounds.',
  icons: {
    icon: '/warvel-logo.svg',
    apple: '/warvel-logo.svg',
  },
  openGraph: {
    type: 'website',
    title: 'Warvel — Pick a side. Find a rival.',
    description:
      'Team Avengers vs Team Doom. Draft four cards and battle a live rival—or the bot—in four stat rounds.',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'Warvel — Team Avengers vs Team Doom',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Warvel — Pick a side. Find a rival.',
    description:
      'Team Avengers vs Team Doom. Draft four cards and battle a live rival—or the bot—in four stat rounds.',
    images: ['/og-image.png'],
  },
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      className={`${bigShoulders.variable} ${ibmSans.variable} ${ibmMono.variable} h-full`}
    >
      <body className="min-h-full bg-surface text-ink-light antialiased">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
