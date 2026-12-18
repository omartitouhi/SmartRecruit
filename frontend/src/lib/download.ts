/** Propose un fichier au téléchargement depuis le navigateur. */
export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Nom de fichier d'un en-tête `Content-Disposition: attachment; filename="…"`, sinon null. */
export function filenameFromDisposition(header: string | null | undefined) {
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header ?? '');
  return match ? decodeURIComponent(match[1].trim()) : null;
}
