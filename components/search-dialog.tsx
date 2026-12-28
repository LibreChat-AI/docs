'use client'

import type { HighlightedText } from 'fumadocs-core/search'
import { cleanSearchText, searchHighlighter, type DocsResult } from '@/lib/search-excerpt'
import { useI18n } from 'fumadocs-ui/contexts/i18n'
import { useDocsSearch } from 'fumadocs-core/search/client'
import { i18n } from '@/lib/i18n'
import { createDocsSearchClient } from '@/lib/search-client'
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogFooter,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogListItem,
  SearchDialogOverlay,
  type SharedProps,
} from 'fumadocs-ui/components/dialog/search'

// Keep index text out of the default Markdown renderer, which accepts raw HTML.
function highlights(parts: HighlightedText[]) {
  return parts.map(({ content, styles }, i) =>
    styles?.highlight ? (
      <mark key={i} className="bg-transparent text-fd-primary underline">
        {content}
      </mark>
    ) : (
      content
    ),
  )
}

export default function StaticSearchDialog(props: SharedProps) {
  const { locale } = useI18n()
  const lang = locale ?? i18n.defaultLanguage
  // Created inline (like fumadocs' DefaultSearchDialog); useDocsSearch re-queries
  // when the client's `deps` ([locale]) change, and the downloaded index is
  // cached module-side per locale, so this stays cheap across renders.
  const client = createDocsSearchClient(lang)
  const { search, setSearch, query } = useDocsSearch({ client })

  const highlighter = searchHighlighter(search, lang)

  return (
    <SearchDialog search={search} onSearchChange={setSearch} isLoading={query.isLoading} {...props}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList
          className="[&>div]:max-h-[min(460px,calc(100dvh-7rem))]"
          items={query.data === 'empty' ? null : query.data}
          Item={({ item, onClick }) => {
            const { section, excerpt } = item as DocsResult
            return (
              <SearchDialogListItem
                item={
                  item.type === 'action' || !excerpt
                    ? item
                    : { ...item, breadcrumbs: item.breadcrumbs?.slice(-2) }
                }
                onClick={onClick}
                className="wrap-anywhere"
                renderMarkdown={(title) => (
                  <>
                    {highlights(highlighter.highlight(cleanSearchText(title)))}
                    {section && (
                      <> › {highlights(highlighter.highlight(cleanSearchText(section)))}</>
                    )}
                    {excerpt && (
                      <span className="mt-1 line-clamp-2 text-sm font-normal text-fd-muted-foreground">
                        {highlights(excerpt)}
                      </span>
                    )}
                  </>
                )}
              />
            )
          }}
        />
      </SearchDialogContent>
      <SearchDialogFooter />
    </SearchDialog>
  )
}
