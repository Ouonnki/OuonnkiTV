import type { ComponentProps } from 'react'
import { DetailStatePanel } from '@/features/media/components/tmdb-detail/DetailStatePanel'

export function PlayerErrorState(props: Omit<ComponentProps<typeof DetailStatePanel>, 'mode'>) {
  return <DetailStatePanel mode="error" {...props} />
}
