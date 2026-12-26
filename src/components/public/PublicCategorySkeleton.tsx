import { ListSkeleton } from '../list/ListSkeleton'
import { Skeleton } from '../Skeleton'

export function PublicCategorySkeleton() {
  return (
    <>
      <Skeleton className="h-24 w-full rounded-lg phone:h-20" />
      <div className="pt-6">
        <ListSkeleton detail="tiles" count={8} denseTiles />
      </div>
    </>
  )
}
