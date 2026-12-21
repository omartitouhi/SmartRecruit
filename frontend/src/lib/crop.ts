/** Recadrage carré : centre de la zone gardée, en pixels de l'image, et zoom (1 = le plus grand carré possible). */
export interface Crop {
  x: number;
  y: number;
  zoom: number;
}

export interface Size {
  width: number;
  height: number;
}

export const MAX_ZOOM = 4;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export const cropSide = (image: Size, zoom: number) => Math.min(image.width, image.height) / zoom;

export const centered = (image: Size): Crop => ({ x: image.width / 2, y: image.height / 2, zoom: 1 });

/** Garde le carré dans l'image, quels que soient le déplacement et le zoom demandés. */
export function clampCrop(image: Size, crop: Crop): Crop {
  const zoom = clamp(crop.zoom, 1, MAX_ZOOM);
  const half = cropSide(image, zoom) / 2;
  return { zoom, x: clamp(crop.x, half, image.width - half), y: clamp(crop.y, half, image.height - half) };
}
