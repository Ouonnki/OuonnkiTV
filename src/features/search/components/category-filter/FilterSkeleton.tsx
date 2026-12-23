import { Skeleton } from '@/shared/components/ui/skeleton'

export function FilterSkeleton() {
  return (
    <div role="status" aria-label="正在加载筛选条件" className="space-y-2 md:space-y-3">
      {[3, 7].map(count => (
        <div key={count} className="flex gap-3">
          <Skeleton className="h-6 w-8 shrink-0 md:w-12" />
          <div className="flex flex-1 flex-wrap gap-2 max-md:[&>:nth-child(n+5)]:hidden">
            {Array.from({ length: count }, (_, index) => (
              <Skeleton key={index} className="h-8 w-12 rounded-full" />
            ))}
          </div>
        </div>
      ))}
      <div className="flex justify-center gap-3 pt-1">
        <Skeleton className="h-8 w-20 rounded-full" />
        <Skeleton className="h-8 w-20 rounded-full" />
      </div>
    </div>
  )
}
