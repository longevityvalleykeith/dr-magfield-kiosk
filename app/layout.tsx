import type { Metadata, Viewport } from 'next'
import { buildIdentity, buildStampText } from '@/lib/build-identity'
import './globals.css'

// The served page must be able to say which build it is, so a walk can tell
// "the fix is deployed" from "the fix is merged".
// Named literally so Next inlines the build-time commit; the runtime commit covers dynamic pages such as /scan.
const BUILD = buildIdentity({
  NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA,
  VERCEL_GIT_COMMIT_SHA: process.env.VERCEL_GIT_COMMIT_SHA,
  VERCEL_ENV: process.env.VERCEL_ENV,
})

export const metadata: Metadata = {
  metadataBase: new URL('https://dr-magfield-kiosk-krpm.vercel.app'),
  title: 'DR MAGfield',
  description: 'DR MAGfield',
  alternates: {
    canonical: 'https://dr-magfield-kiosk-krpm.vercel.app/',
  },
  openGraph: {
    siteName: 'DR MAGfield',
    title: 'DR MAGfield',
    description: 'DR MAGfield',
    url: 'https://dr-magfield-kiosk-krpm.vercel.app/',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: 'DR MAGfield',
    description: 'DR MAGfield',
  },
  manifest: '/manifest.json',
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'DR MAGfield' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#1A1A1A',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {/* No third-party fonts here: the consent route (/scan) must load none (10-19 P3). The standee links its own. */}
      <body>
        {children}
        <small
          data-build={buildStampText(BUILD)}
          data-build-sha12={BUILD.BUILD_SHA12}
          style={{
            position: 'fixed',
            right: 8,
            bottom: 6,
            zIndex: 50,
            fontFamily: "'Manrope', -apple-system, sans-serif",
            fontSize: 10,
            letterSpacing: '0.04em',
            color: 'rgba(113, 128, 150, 0.75)',
            pointerEvents: 'none',
          }}
        >
          {buildStampText(BUILD)}
        </small>
      </body>
    </html>
  )
}
