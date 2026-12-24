import { useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { canGo, destinations, mainMoves, placeOf, type Place } from '../../lib/pipeline';
import { Alert } from '../ui/States';
import type { Application } from '../../types';

const DRAG_TYPE = 'application/x-smartrecruit-application';

interface Props<T extends { application: Application }> {
  items: T[];
  /** Colonnes, dans l'ordre : les statuts fixes et les étapes de l'offre (BE-PIPE-01). */
  places: Place[];
  selectedId?: string;
  onSelect: (applicationId: string) => void;
  /** Asks for a move (the page confirms it before calling the API). Only allowed moves are ever requested. */
  onMove: (applicationId: string, to: Place) => void;
  renderCard: (item: T) => ReactNode;
}

/**
 * Pipeline Kanban d'une offre (EXT-FE) : une colonne par étape. Glisser-déposer une carte vers une colonne
 * autorisée, ou utiliser les boutons de la carte (clavier, écran tactile).
 */
export function KanbanBoard<T extends { application: Application }>({ items, places, selectedId, onSelect, onMove, renderCard }: Props<T>) {
  const [dragged, setDragged] = useState<Application | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);

  function onDrop(e: DragEvent, to: Place) {
    e.preventDefault();
    const id = e.dataTransfer.getData(DRAG_TYPE) || dragged?.id;
    const application = items.find((i) => i.application.id === id)?.application;
    setDragged(null);
    setOver(null);
    setRefused(null);
    if (!application) return;
    const from = placeOf(places, application);
    if (!from || from.id === to.id) return;
    if (canGo(places, application, to)) {
      onMove(application.id, to);
      return;
    }
    const possible = destinations(places, application).map((p) => `« ${p.label} »`);
    setRefused(
      `Une candidature « ${from.label} » ne peut pas passer à « ${to.label} ». ` +
        (possible.length ? `Étapes possibles : ${possible.join(', ')}.` : 'Cette étape est définitive.'),
    );
  }

  return (
    <>
      {refused && <Alert tone="warning">{refused}</Alert>}
      <div className="board" role="list" aria-label="Pipeline des candidatures" style={{ '--columns': places.length } as CSSProperties}>
        {places.map((place) => {
          const allowed = dragged ? canGo(places, dragged, place) : false;
          const cards = items.filter((i) => placeOf(places, i.application) === place);
          return (
            <section
              key={place.id}
              role="listitem"
              className="board__column"
              aria-labelledby={`board-${place.id}`}
              data-drop={dragged ? (allowed ? (over === place.id ? 'over' : 'allowed') : 'blocked') : undefined}
              onDragOver={(e) => {
                if (!dragged) return;
                // A forbidden column takes the drop too, to say why it is refused.
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (allowed) setOver(place.id);
              }}
              onDragLeave={() => setOver((current) => (current === place.id ? null : current))}
              onDrop={(e) => onDrop(e, place)}
            >
              <h3 className="board__title" id={`board-${place.id}`}>
                {place.label}
                <span className="segmented__count">{cards.length}</span>
              </h3>
              <ul className="board__cards">
                {cards.map((item) => {
                  const { application } = item;
                  const moves = mainMoves(places, application);
                  return (
                    <li
                      key={application.id}
                      className="board__card"
                      aria-current={application.id === selectedId || undefined}
                      draggable={moves.length > 0}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(DRAG_TYPE, application.id);
                        e.dataTransfer.effectAllowed = 'move';
                        setDragged(application);
                      }}
                      onDragEnd={() => {
                        setDragged(null);
                        setOver(null);
                      }}
                    >
                      <button type="button" className="board__open" onClick={() => onSelect(application.id)}>
                        {renderCard(item)}
                      </button>
                      {moves.length > 0 && (
                        <span className="board__moves">
                          {moves.map((to) => (
                            <button key={to.id} type="button" className="board__move" onClick={() => onMove(application.id, to)}>
                              {to.action}
                            </button>
                          ))}
                        </span>
                      )}
                    </li>
                  );
                })}
                {cards.length === 0 && <li className="board__empty muted">Aucune candidature</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
