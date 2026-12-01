import type { Metadata } from 'next';
import { Literata, Onest } from 'next/font/google';
import './globals.css';
import { Providers } from './providers';
import { Shell } from '@/components/Shell';

const literata = Literata({ subsets: ['latin'], variable: '--font-literata', weight: ['500', '600', '700'] });
const onest = Onest({ subsets: ['latin'], variable: '--font-onest', weight: ['400', '500', '600', '700'] });

export const metadata: Metadata = {
  title: 'Customer 360 and Next Best Action',
  description: 'One view of every customer and household, with churn and propensity scores and a ranked next best offer. Synthetic data.',
};

// The theme script runs before paint so dark mode doesn't flash.
const themeScript = `try{var t=localStorage.getItem('c360-theme');document.documentElement.dataset.theme=t||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${literata.variable} ${onest.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body><Providers><Shell>{children}</Shell></Providers></body>
    </html>
  );
}
