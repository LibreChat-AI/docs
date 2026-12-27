'use client'

import { I18nProvider } from 'fumadocs-ui/contexts/i18n'
import { usePathname, useRouter } from 'next/navigation'
import type { ReactNode } from 'react'
import { localesForSlug, type LocaleAvailability } from '@/lib/docs-client-data'
import { i18n, LOCALE_NAMES, rememberLocale } from '@/lib/i18n'
import { uiI18n } from '@/lib/ui-i18n'

const allLocales = i18n.languages.map((locale) => ({
  locale,
  name: LOCALE_NAMES[locale] ?? locale,
}))

/**
 * Wraps Fumadocs' I18nProvider with two changes to the language switcher:
 *
 * 1. Custom `onLocaleChange`: Fumadocs' default does `router.push()` AND
 *    `router.refresh()`. The refresh wipes the client Router Cache and forces a
 *    second, full server round-trip on every switch. It also always prefixes the
 *    locale, producing `/en/docs/...` for the default language — a non-canonical
 *    duplicate of the prefix-less English URL that isn't edge-cached. This
 *    handler does a single `push` and routes the default language back to its
 *    canonical, prefix-less URL.
 *
 * 2. Per-page locale list: only offer locales that actually have a translation
 *    for the page being viewed (`availableLocales`, looked up by slug-path), plus the
 *    current locale as a safety net. Without this the switcher lists every
 *    language and most pages are untranslated, so the choice just bounces the
 *    reader straight back to English.
 *
 * Translations are spread from `uiI18n.provider(locale)` so the chrome inside the
 * docs subtree (TOC, pagination, sidebar/aria-labels) stays localized; the search
 * dialog reads the root provider in components/provider.tsx.
 */
export function DocsI18nProvider({
  locale,
  availableLocales,
  children,
}: {
  locale: string
  availableLocales: LocaleAvailability
  children: ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()

  // Slug-path of the current page: drop the locale prefix (when present) and the
  // leading `docs` segment. A docs slug never starts with a locale code, so the
  // first segment is a prefix only when it matches a configured language.
  const segments = pathname.split('/').filter(Boolean)
  if (i18n.languages.includes(segments[0])) segments.shift()
  const slug = segments.slice(1).join('/')

  const available = localesForSlug(availableLocales, slug, i18n.languages, i18n.defaultLanguage)
  const locales = allLocales.filter(
    (item) => available.includes(item.locale) || item.locale === locale,
  )

  const onLocaleChange = (next: string) => {
    // Record the explicit choice so the `/` auto-detect honors it next time.
    rememberLocale(next)
    const segs = pathname.split('/').filter(Boolean)
    if (i18n.languages.includes(segs[0])) segs.shift()
    const rest = segs.join('/')
    router.push(next === i18n.defaultLanguage ? `/${rest}` : `/${next}/${rest}`)
  }

  return (
    <I18nProvider {...uiI18n.provider(locale)} locales={locales} onLocaleChange={onLocaleChange}>
      {children}
    </I18nProvider>
  )
}
