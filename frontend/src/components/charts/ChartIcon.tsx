const PATHS = {
  briefcase: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  inbox: 'M4 13l3-8h10l3 8v6H4zM4 13h5l1 3h4l1-3h5',
  check: 'M20 12a8 8 0 1 1-4.5-7.2M8.5 11.5l3 3L20 6',
  percent: 'M6 18L18 6M8.5 7.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0M18.5 16.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  clock: 'M12 7v5l3 2M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3.5V7M16 3.5V7',
  hourglass: 'M7 4h10M7 20h10M8 4c0 5 8 6 8 16M16 4c0 5-8 6-8 16',
  users: 'M12 8.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0M3.5 19c0-3 2.4-5 5.5-5s5.5 2 5.5 5M15.5 5.8a3 3 0 0 1 0 5.4M17 14.4c2.1.6 3.5 2.3 3.5 4.6',
  gauge: 'M4.5 17a8.5 8.5 0 1 1 15 0M12 14l4-5',
  star: 'M12 4l2.4 5 5.6.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.6-.8z',
  heart: 'M12 19.5S4.5 15 4.5 9.6A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7.5 1.6C19.5 15 12 19.5 12 19.5z',
  send: 'M20 4L3.5 10.5l6.5 3 3 6.5zM10 13.5L20 4',
  reply: 'M4 5h16v11H11l-5 4v-4H4z',
  gift: 'M4 9h16v4H4zM5.5 13v7h13v-7M12 9v11M12 9S7 9 7 6.5 12 5 12 9M12 9s5 0 5-2.5S12 5 12 9',
  alert: 'M12 4.5L21 19.5H3zM12 10v4.5M12 17v.2',
} as const;

export type ChartIconName = keyof typeof PATHS;

export function ChartIcon({ name }: { name: ChartIconName }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
