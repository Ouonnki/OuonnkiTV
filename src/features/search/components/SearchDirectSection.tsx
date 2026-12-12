import { useDirectSearch } from '../hooks/useDirectSearch'
import { SearchResultsGrid } from './SearchResultsGrid'

interface SearchDirectSectionProps {
  query: string
}

export function SearchDirectSection({ query }: SearchDirectSectionProps) {
  const search = useDirectSearch(query)
  if (!query) return null
  return (
    <section>
      <SearchResultsGrid
        key={query}
        mode="direct"
        search={search}
        loading={!search || search.progress.some(entry => entry.status === 'pending')}
      />
    </section>
  )
}
