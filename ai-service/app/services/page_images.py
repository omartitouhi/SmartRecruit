"""Pages d'un PDF ou photo JPEG (entrée standard) vers des images que Tesseract lit (sortie standard).

Lancé par ocr_service dans son propre processus : pdfium est du code natif, un fichier piégé peut l'arrêter net, et le
service doit y survivre. Chaque image est précédée de sa taille en octets (32 bits, gros-boutiste).
"""

import io
import struct
import sys

import pypdfium2 as pdfium

MAX_PAGES = 5
MAX_PIXELS = 40_000_000
# Côté le plus long de l'image lue : en dessous Tesseract manque de détails, au-dessus il ralentit sans mieux lire.
MIN_SIDE, MAX_SIDE, SCAN_SIDE = 2000, 3500, 3000
TOO_LARGE = 3


class TooLargeError(Exception):
    """Plus de `MAX_PIXELS` pixels."""


def render(page: pdfium.PdfPage, side: float) -> bytes:
    """Page en niveaux de gris (format PGM), `side` pixels sur son plus grand côté."""
    bitmap = page.render(scale=side / max(page.get_size()), grayscale=True)
    pixels, stride = bytes(bitmap.buffer), bitmap.stride
    rows = b"".join(pixels[y * stride:y * stride + bitmap.width] for y in range(bitmap.height))
    return b"P5 %d %d 255\n" % (bitmap.width, bitmap.height) + rows


def rotation(jpeg: bytes) -> int:
    """Degrés pour redresser la photo, d'après l'orientation notée par le téléphone (Exif) ; 0 si elle manque."""
    start = jpeg.find(b"Exif\x00\x00", 0, 65536) + 6
    if start < 6:
        return 0
    order = "<" if jpeg[start:start + 2] == b"II" else ">"
    try:
        entries = start + struct.unpack_from(order + "I", jpeg, start + 4)[0]
        for k in range(struct.unpack_from(order + "H", jpeg, entries)[0]):
            tag, _, _, value = struct.unpack_from(order + "HHIH", jpeg, entries + 2 + 12 * k)
            if tag == 0x0112:
                return {3: 180, 6: 90, 8: 270}.get(value, 0)
    except struct.error:
        pass
    return 0


def jpeg_page(data: bytes, document: pdfium.PdfDocument) -> bytes:
    """Photo posée sur une page : pdfium la décode, la redresse et la ramène à une taille raisonnable."""
    image = pdfium.PdfImage.new(document)
    image.load_jpeg(io.BytesIO(data), inline=True)
    width, height = image.get_px_size()
    if not width or not height:
        raise ValueError("photo illisible")
    if width * height > MAX_PIXELS:
        raise TooLargeError
    image.set_matrix(pdfium.PdfMatrix().scale(width, height))
    page = document.new_page(width, height)
    page.insert_obj(image)
    page.gen_content()
    page.set_rotation(rotation(data))
    return render(page, min(max(width, height, MIN_SIDE), MAX_SIDE))


def images(data: bytes) -> list[bytes]:
    if data.startswith(b"%PDF-"):
        with pdfium.PdfDocument(data) as document:
            return [render(document[i], SCAN_SIDE) for i in range(min(len(document), MAX_PAGES))]
    with pdfium.PdfDocument.new() as document:
        return [jpeg_page(data, document)]


def main() -> int:
    try:
        for image in images(sys.stdin.buffer.read()):
            sys.stdout.buffer.write(struct.pack(">I", len(image)) + image)
    except TooLargeError:
        return TOO_LARGE
    return 0


if __name__ == "__main__":
    sys.exit(main())
