/** « Chrome sur Windows » à partir de l'en-tête User-Agent ; approximatif, pour reconnaître ses appareils. */
export function deviceName(userAgent: string | null): string {
  if (!userAgent) return 'Appareil inconnu';
  // Order matters: Edge and Opera also say "Chrome", which also says "Safari".
  const browser = [
    ['Edg', 'Edge'],
    ['OPR', 'Opera'],
    ['Firefox', 'Firefox'],
    ['Chrome', 'Chrome'],
    ['Safari', 'Safari'],
  ].find(([key]) => userAgent.includes(key))?.[1];
  const system = [
    ['Android', 'Android'],
    ['iPhone', 'iPhone'],
    ['iPad', 'iPad'],
    ['Windows', 'Windows'],
    ['Mac OS', 'macOS'],
    ['Linux', 'Linux'],
  ].find(([key]) => userAgent.includes(key))?.[1];
  if (!browser && !system) return 'Appareil inconnu';
  return [browser ?? 'Navigateur', system].filter(Boolean).join(' sur ');
}
