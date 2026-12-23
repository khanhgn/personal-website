import { ThemeProvider } from '@/app/providers'
import { Container } from '@/components/Container'
import { EmbossedPaper } from '@/components/EmbossedPaper'
import { Navigation } from '@/components/Navigation'
import ThemeSwitch from '@/components/ThemeSwitch'
import { WEBSITE_HOST_URL } from '@/lib/constants'
import type { Metadata } from 'next'
import localFont from 'next/font/local'
import './global.css'
import './images.css'

// Same files Google Fonts serves, kept in the repo. Fetching them at build time broke deploys
// whenever Google answered with a font URL this Next version can't parse.
const serif = localFont({
  src: [
    { path: './fonts/libre-baskerville-normal-400-700.woff2', weight: '400', style: 'normal' },
    { path: './fonts/libre-baskerville-normal-400-700.woff2', weight: '700', style: 'normal' },
    { path: './fonts/libre-baskerville-italic-400-700.woff2', weight: '400', style: 'italic' },
    { path: './fonts/libre-baskerville-italic-400-700.woff2', weight: '700', style: 'italic' },
  ],
  variable: '--font-serif',
  display: 'swap',
  adjustFontFallback: 'Times New Roman',
})

const mono = localFont({
  src: [
    { path: './fonts/roboto-mono-normal-400-500.woff2', weight: '400', style: 'normal' },
    { path: './fonts/roboto-mono-normal-400-500.woff2', weight: '500', style: 'normal' },
  ],
  variable: '--font-mono',
  display: 'swap',
})

const meta = {
  title: 'Gia Khanh Nguyen',
  description:
    'Gia Khanh Nguyen — surfing gradients // drunk on apophenia. Product at insightfactory.ai, building agentic AI, and researcher at the Australian Institute for Machine Learning, Adelaide.',
}

export const metadata: Metadata = {
  metadataBase: new URL(WEBSITE_HOST_URL),
  title: {
    default: meta.title,
    template: '%s | Gia Khanh Nguyen',
  },
  description: meta.description,
  openGraph: {
    title: meta.title,
    description: meta.description,
    siteName: meta.title,
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    creator: '@khanhcore',
    images: '/opengraph-image',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${serif.variable} ${mono.variable}`} suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
          <EmbossedPaper />
          <header className="site-header">
            <Container className="site-header-inner">
              <Navigation />
              <ThemeSwitch />
            </Container>
          </header>
          <main className="pt-10">
            <Container>{children}</Container>
          </main>
          <footer className="pt-12 pb-10">
            <Container>
              <hr />
              <p className="mono">
                surfing gradients // drunk on apophenia
                <br />
                Last updated October 2026.
              </p>
            </Container>
          </footer>
        </ThemeProvider>
      </body>
    </html>
  )
}
