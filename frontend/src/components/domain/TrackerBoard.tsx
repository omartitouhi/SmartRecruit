import { useState, type CSSProperties, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import type { TrackedStatus, TrackedSummary } from '../../api/tracker';
import { deadlineLabel, formatDayShort } from '../../lib/format';
import { BOARD, STATUS_OPTIONS, TRACKED_STATUS } from '../../lib/tracker';
import { Alert } from '../ui/States';
import { Tag } from '../ui/Tag';

const DRAG_TYPE = 'application/x-smartrecruit-tracked';

/** FE-TRACK-02 : une colonne par statut. Glisser une carte, ou choisir le statut dans la carte (clavier, écran tactile). */
export function TrackerBoard({ items, onMove }: { items: TrackedSummary[]; onMove: (id: string, status: TrackedStatus) => void }) {
  const [over, setOver] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);

  function drop(e: DragEvent, statuses: TrackedStatus[]) {
    e.preventDefault();
    setOver(null);
    const item = items.find((t) => t.id === e.dataTransfer.getData(DRAG_TYPE));
    if (!item || statuses.includes(item.status)) return;
    // Accepted, refused or given up: only the candidate knows.
    setEnding(statuses.length > 1);
    if (statuses.length === 1) onMove(item.id, statuses[0]);
  }

  return (
    <>
      {ending && <Alert tone="info">Pour terminer une candidature, choisissez « Acceptée », « Refusée » ou « Abandonnée » dans sa carte.</Alert>}
      <div className="board tracker-board" role="list" aria-label="Candidatures par statut" style={{ '--columns': BOARD.length } as CSSProperties}>
        {BOARD.map(({ id, label, statuses }) => {
          const cards = items.filter((t) => statuses.includes(t.status));
          return (
            <section
              key={id}
              role="listitem"
              className="board__column"
              aria-labelledby={`tracked-${id}`}
              data-drop={over === id ? 'over' : undefined}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
                e.preventDefault();
                setOver(id);
              }}
              onDragLeave={() => setOver((current) => (current === id ? null : current))}
              onDrop={(e) => drop(e, statuses)}
            >
              <h3 className="board__title" id={`tracked-${id}`}>
                {label}
                <span className="segmented__count">{cards.length}</span>
              </h3>
              <ul className="board__cards">
                {cards.map((t) => (
                  <li
                    key={t.id}
                    className="board__card"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DRAG_TYPE, t.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                  >
                    <Link className="board__name tracker-card__title" to={`/candidate/tracker/${t.id}`} draggable={false}>
                      {t.title}
                    </Link>
                    <span className="muted">{[t.company, t.location].filter(Boolean).join(' · ') || 'Entreprise non précisée'}</span>
                    <TrackedFacts item={t} outcome />
                    <select className="select tracker-card__status" aria-label={`Statut de ${t.title}`} value={t.status}
                      onChange={(e) => onMove(t.id, e.target.value as TrackedStatus)}>
                      {STATUS_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
                {cards.length === 0 && <li className="board__empty muted">Aucune offre</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

/** Ce qui aide à choisir la prochaine action. `outcome` : dit aussi comment la candidature s'est terminée. */
export function TrackedFacts({ item, outcome }: { item: TrackedSummary; outcome?: boolean }) {
  const deadline = item.status === 'TO_APPLY' ? deadlineLabel(item.deadline) : null;
  const status = TRACKED_STATUS[item.status];
  return (
    <span className="board__meta">
      {deadline && <Tag tone={deadline.tone}>{deadline.label}</Tag>}
      {outcome && (item.status === 'ACCEPTED' || item.status === 'REJECTED') && <Tag tone={status.tone}>{status.label}</Tag>}
      {item.appliedOn && <span className="muted">{`Envoyée le ${formatDayShort(item.appliedOn)}`}</span>}
    </span>
  );
}
