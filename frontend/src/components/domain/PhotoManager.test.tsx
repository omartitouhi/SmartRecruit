import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import type { CompanyPhoto } from '../../types';
import { PhotoManager } from './PhotoManager';

const PHOTOS = '/users/companies/company-1/photos';
const [a, b, c] = ['a', 'b', 'c'].map((id): CompanyPhoto => ({ id, url: `/api/v1/photos/${id}` }));
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);

function Host({ initial }: { initial: CompanyPhoto[] }) {
  const [photos, setPhotos] = useState(initial);
  return <PhotoManager companyId="company-1" photos={photos} onChange={setPhotos} />;
}
const show = (initial = [a, b, c]) => renderAt(<Host initial={initial} />);
const order = () => screen.getAllByRole('listitem').map((li) => li.dataset.photo);
const button = (name: string) => screen.getByRole('button', { name });
const pick = (...files: File[]) => fireEvent.change(screen.getByLabelText('Ajouter des photos'), { target: { files } });
const png = (name: string, type = 'image/png') => new File(['x'], name, { type });
const dataTransfer = { setData: () => undefined, effectAllowed: '' };

beforeEach(() => {
  routes = {};
  calls = mockHttp((config) => routes[`${config.method} ${config.url}`] ?? { status: 404 });
});

describe('company photos (FE-COMP-15)', () => {
  it('moves a photo with its buttons, announces it and keeps the focus on a working button', async () => {
    routes[`put ${PHOTOS}/order`] = { data: [b, a, c] };
    show();
    expect(button('Avancer la photo 1')).toBeDisabled();
    expect(button('Reculer la photo 3')).toBeDisabled();
    fireEvent.click(button('Avancer la photo 2'));
    expect(await screen.findByText('Photo déplacée en position 1 sur 3.')).toBeInTheDocument();
    expect(sentBody(sent('put', `${PHOTOS}/order`)[0])).toEqual({ photoIds: ['b', 'a', 'c'] });
    expect(order()).toEqual(['b', 'a', 'c']);
    await waitFor(() => expect(button('Reculer la photo 1')).toHaveFocus());

    routes[`put ${PHOTOS}/order`] = { data: [b, c, a] };
    fireEvent.click(button('Reculer la photo 2'));
    expect(await screen.findByText('Photo déplacée en position 3 sur 3.')).toBeInTheDocument();
    await waitFor(() => expect(button('Avancer la photo 3')).toHaveFocus());
  });

  it('goes back to the saved order when the move is refused', async () => {
    routes[`put ${PHOTOS}/order`] = { status: 503, data: { message: 'Ordre non enregistré.' } };
    show();
    fireEvent.click(button('Reculer la photo 1'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ordre non enregistré.');
    expect(order()).toEqual(['a', 'b', 'c']);
  });

  it('reorders by dragging, and saves nothing when the photo is dropped elsewhere or in place', async () => {
    routes[`put ${PHOTOS}/order`] = { data: [b, c, a] };
    show();
    const list = screen.getByRole('list');
    const item = (id: string) => screen.getAllByRole('listitem').find((li) => li.dataset.photo === id)!;
    fireEvent.dragOver(item('b')); // not one of our photos
    fireEvent.drop(list);

    fireEvent.dragStart(item('a'), { dataTransfer });
    fireEvent.dragOver(item('c'));
    expect(order()).toEqual(['b', 'c', 'a']);
    fireEvent.dragEnd(item('a'));
    expect(order()).toEqual(['a', 'b', 'c']);

    fireEvent.dragStart(item('a'), { dataTransfer });
    fireEvent.drop(list);
    expect(sent('put', `${PHOTOS}/order`)).toHaveLength(0);

    fireEvent.dragStart(item('a'), { dataTransfer });
    fireEvent.dragOver(item('c'));
    fireEvent.drop(list);
    fireEvent.dragEnd(item('a'));
    expect(await screen.findByText('Photo déplacée en position 3 sur 3.')).toBeInTheDocument();
    expect(sentBody(sent('put', `${PHOTOS}/order`)[0])).toEqual({ photoIds: ['b', 'c', 'a'] });
  });

  it('adds several photos, and names the file it refuses', async () => {
    routes[`post ${PHOTOS}`] = { data: [a, b] };
    show([a]);
    pick();
    pick(png('1.png'), png('2.png'));
    expect(await screen.findByText('2 photos ajoutées.')).toBeInTheDocument();
    expect(sent('post', PHOTOS)).toHaveLength(2);
    expect((sent('post', PHOTOS)[0].data as FormData).get('file')).toHaveProperty('name', '1.png');
    pick(png('3.png'));
    expect(await screen.findByText('Photo ajoutée.')).toBeInTheDocument();
    pick(png('cv.pdf', 'application/pdf'));
    expect(await screen.findByRole('alert')).toHaveTextContent('« cv.pdf » : Choisissez une image PNG, JPEG ou WebP.');
    expect(sent('post', PHOTOS)).toHaveLength(3);
  });

  it('deletes a photo, and refuses more than 10', async () => {
    routes[`delete ${PHOTOS}/p0`] = {};
    show(Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, url: `/p${i}` })));
    expect(screen.getByLabelText('Ajouter des photos')).toBeDisabled();
    expect(screen.getByText(/La galerie est complète/)).toBeInTheDocument();
    fireEvent.click(button('Supprimer la photo 1'));
    expect(await screen.findByText('Photo supprimée.')).toBeInTheDocument();
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(9);
    expect(screen.getByLabelText('Ajouter des photos')).toBeEnabled();
  });
});
