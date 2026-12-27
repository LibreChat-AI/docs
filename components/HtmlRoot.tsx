'use client'

import { useParams } from 'next/navigation'
import type { ComponentPropsWithoutRef } from 'react'
import { contentLanguage } from '@/lib/i18n'

/**
 * The `<html>` element, in the language of the route below it. The root layout cannot
 * see route params, and reading headers or cookies there would make every page dynamic.
 * Params are known at prerender time, so static pages keep the right `lang` in their HTML.
 */
export function HtmlRoot(props: ComponentPropsWithoutRef<'html'>) {
  const { lang } = useParams<{ lang?: string }>()
  return <html {...props} lang={contentLanguage(lang)} />
}
