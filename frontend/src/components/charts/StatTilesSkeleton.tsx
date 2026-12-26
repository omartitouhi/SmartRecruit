import { Skeleton } from '../ui/States';

/** Quatre chiffres clés en cours de chargement. */
export function StatTilesSkeleton() {
  return Array.from({ length: 4 }, (_, i) => (
    <div className="panel tile stat" key={i}>
      <Skeleton width={40} height={40} />
      <div className="stat__body">
        <Skeleton width="60%" />
        <Skeleton width="40%" height={32} style={{ marginTop: 12 }} />
      </div>
    </div>
  ));
}
