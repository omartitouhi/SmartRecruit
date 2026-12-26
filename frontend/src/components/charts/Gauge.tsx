/** Un pourcentage en anneau. `labelledBy` : le titre qui dit ce qui est mesuré. */
export function Gauge({ percent, labelledBy }: { percent: number; labelledBy: string }) {
  return (
    <div className="gauge" role="meter" aria-labelledby={labelledBy} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className="gauge__track" cx="60" cy="60" r="51" />
        {percent > 0 && <circle className="gauge__fill" cx="60" cy="60" r="51" pathLength={100} strokeDasharray={`${percent} 100`} />}
      </svg>
      <span className="gauge__value" aria-hidden="true">
        {percent}
        <small> %</small>
      </span>
    </div>
  );
}
