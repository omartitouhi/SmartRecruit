import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { LOCALE } from '../../i18n/lang';
import { formatDay, formatTime } from '../../lib/format';
import { byDate, localDay, monthWeeks, type CalendarEntry } from '../../lib/tracker';
import { Button } from '../ui/Button';

const monthName = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' });
const weekday = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });
const weekdayLong = new Intl.DateTimeFormat(LOCALE, { weekday: 'long' });
// 4 January 2027 is a Monday.
const WEEK = Array.from({ length: 7 }, (_, i) => new Date(2027, 0, 4 + i));

/** FE-TRACK-03 : le mois en grille ; sur un petit écran, seulement les jours qui ont quelque chose. */
export function TrackerCalendar({ entries }: { entries: CalendarEntry[] }) {
  const now = new Date();
  const [shown, setShown] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const today = localDay(now);
  const byDay = useMemo(() => {
    const days = new Map<string, CalendarEntry[]>();
    for (const entry of [...entries].sort(byDate)) days.set(entry.day, [...(days.get(entry.day) ?? []), entry]);
    return days;
  }, [entries]);
  const go = (offset: number) => {
    const target = new Date(shown.year, shown.month + offset, 1);
    setShown({ year: target.getFullYear(), month: target.getMonth() });
  };
  const month = `${shown.year}-${String(shown.month + 1).padStart(2, '0')}`;
  const empty = ![...byDay.keys()].some((day) => day.startsWith(month));

  return (
    <section className="panel" aria-labelledby="calendar-title">
      <div className="calendar__head">
        <h2 className="panel__title calendar__title" id="calendar-title" aria-live="polite">
          {monthName.format(new Date(shown.year, shown.month, 1))}
        </h2>
        <div className="detail-actions">
          <Button variant="ghost" aria-label="Mois précédent" onClick={() => go(-1)}>
            <Arrow d="M15 6l-6 6 6 6" />
          </Button>
          <Button variant="ghost" onClick={() => setShown({ year: now.getFullYear(), month: now.getMonth() })}>
            Aujourd’hui
          </Button>
          <Button variant="ghost" aria-label="Mois suivant" onClick={() => go(1)}>
            <Arrow d="M9 6l6 6-6 6" />
          </Button>
        </div>
      </div>
      <table className="calendar" aria-labelledby="calendar-title">
        <thead>
          <tr>
            {WEEK.map((d) => (
              <th key={d.getDay()} scope="col" abbr={weekdayLong.format(d)}>
                {weekday.format(d)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(shown.year, shown.month).map((week) => (
            <tr key={localDay(week[0])}>
              {week.map((date) => {
                const day = localDay(date);
                const found = byDay.get(day) ?? [];
                const outside = date.getMonth() !== shown.month;
                return (
                  <td key={day} data-outside={outside || undefined} data-empty={!found.length || undefined} aria-current={day === today ? 'date' : undefined}>
                    <span className="calendar__day" aria-hidden="true">{date.getDate()}</span>
                    <span className="calendar__day-long">{formatDay(day)}</span>
                    {found.length > 0 && (
                      <ul className="calendar__entries">
                        {found.map((entry) => (
                          <li key={entry.key}>
                            <Link className="calendar__entry" data-kind={entry.kind} to={entry.to} title={entry.about}>
                              {entry.startsAt && <span className="calendar__time">{formatTime(entry.startsAt)}</span>}
                              <span className="calendar__what">{entry.title}</span>
                              <span className="calendar__about">{entry.about}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {empty && <p className="muted calendar__none">Rien de prévu ce mois-ci. Ajoutez un entretien ou une relance depuis la fiche d’une offre.</p>}
    </section>
  );
}

function Arrow({ d }: { d: string }) {
  return (
    <svg className="flip-rtl" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
