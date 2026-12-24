import Script from 'next/script'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import type { ReactNode } from 'react'
import type { Metadata } from 'next'
import { Banner } from 'fumadocs-ui/components/banner'
import { HtmlRoot } from '@/components/HtmlRoot'
import { Provider } from '@/components/provider'
import { AskAILoader } from '@/components/ai/AskAILoader'
import { CoreWebVitalsMonitor } from '@/components/analytics/CoreWebVitalsMonitor'
import { ReoAnalyticsConsent } from '@/components/analytics/ReoAnalyticsConsent'
import { WebMCPRegistration } from '@/components/WebMCPRegistration'
import { ogImageUrl } from '@/lib/og'
import './global.css'

const DEFAULT_CWV_ENDPOINT = ''
const DEFAULT_CWV_PROJECT_ID = '64ddab45-756f-474b-a8c9-266d264c93d8'
const DEFAULT_CWV_SAMPLE_RATE = 0.5
const DEFAULT_REO_CLIENT_ID = '38b2e79cdb32fa7'

export const metadata: Metadata = {
  title: {
    default: 'LibreChat',
    template: '%s | LibreChat',
  },
  description: 'The Open-Source AI Platform',
  metadataBase: new URL('https://www.librechat.ai'),
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'LibreChat',
    images: [ogImageUrl()],
  },
  twitter: {
    card: 'summary_large_image',
  },
  icons: {
    icon: [
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
}

function normalizeCwvEndpoint(endpoint: string) {
  const trimmedEndpoint = endpoint.trim()
  if (!trimmedEndpoint) return ''

  const endpointUrl = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmedEndpoint)
    ? trimmedEndpoint
    : `https://${trimmedEndpoint}`

  try {
    const url = new URL(endpointUrl)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : ''
  } catch {
    return ''
  }
}

export default function RootLayout({ children }: { children: ReactNode }) {
  // Restrict the Reo.dev client ID to its documented identifier characters
  // before the client component interpolates it into the script URL.
  const rawReoClientId = process.env.NEXT_PUBLIC_REO_CLIENT_ID ?? DEFAULT_REO_CLIENT_ID
  const reoClientId = /^[\w-]+$/.test(rawReoClientId) ? rawReoClientId : ''
  const askAIEnabled = Boolean(
    process.env.OPENROUTER_API_KEY && process.env.WEB_BOT_AUTH_PRIVATE_JWK,
  )
  const plausibleEnabled = process.env.NODE_ENV === 'production'

  const cwvProjectId = process.env.NEXT_PUBLIC_CWV_PROJECT_ID?.trim() || DEFAULT_CWV_PROJECT_ID
  const cwvEndpoint = normalizeCwvEndpoint(
    process.env.NEXT_PUBLIC_CWV_ENDPOINT || DEFAULT_CWV_ENDPOINT,
  )
  const cwvEnabled = /^[\w-]+$/.test(cwvProjectId) && cwvEndpoint !== ''
  const cwvSampleRateRaw = Number(process.env.NEXT_PUBLIC_CWV_SAMPLE_RATE)
  const cwvSampleRate =
    Number.isFinite(cwvSampleRateRaw) && cwvSampleRateRaw >= 0 && cwvSampleRateRaw <= 1
      ? cwvSampleRateRaw
      : DEFAULT_CWV_SAMPLE_RATE

  return (
    <HtmlRoot className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <body className="flex min-h-screen flex-col antialiased">
        <a href="#main-content" className="skip-to-content">
          Skip to main content
        </a>
        {/* Site announcement / release notice. Update the id when the message
            changes so previously-dismissed visitors see the new banner. */}
        <Banner
          id="clickhouse-agentic-data-stack"
          className="site-announcement"
          height="var(--announcement-height)"
        >
          <p>
            LibreChat is joining ClickHouse
            <span className="hidden md:inline">
              {' '}
              to power the open-source Agentic Data Stack
            </span>.{' '}
            <a
              href="https://clickhouse.com/blog/librechat-open-source-agentic-data-stack"
              target="_blank"
              rel="noopener noreferrer"
            >
              Learn more <span aria-hidden="true">↗</span>
            </a>
          </p>
        </Banner>
        <Provider>{children}</Provider>
        <WebMCPRegistration />
        {askAIEnabled && <AskAILoader />}
        {plausibleEnabled && (
          <>
            {/* Privacy-friendly analytics by Plausible */}
            <Script
              id="plausible-init"
              strategy="beforeInteractive"
              dangerouslySetInnerHTML={{
                __html: `
                  window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)},plausible.init=plausible.init||function(i){plausible.o=i||{}};
                  plausible.init()
                `,
              }}
            />
            <Script
              async
              id="plausible-script"
              src="/js/pa-AxQn4zbc0KTWDDkxjlFGs.js"
              data-api="/api/e"
              strategy="afterInteractive"
            />
          </>
        )}
        {cwvEnabled && (
          <CoreWebVitalsMonitor
            projectId={cwvProjectId}
            endpoint={cwvEndpoint}
            sampleRate={cwvSampleRate}
          />
        )}
        {/* Reo.dev is loaded client-side only after explicit performance
            analytics consent. The consent component also provides withdrawal
            controls and clears Reo's first-party cookies on withdrawal. */}
        {reoClientId && <ReoAnalyticsConsent clientId={reoClientId} />}
      </body>
    </HtmlRoot>
  )
}
