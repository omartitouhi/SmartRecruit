/** Variables d'un modèle (BE-COMP-04). Une valeur inconnue est retirée avec l'espace qui la précède : « Bonjour, ». */
export function fillTemplate(content: string, values: { prenom?: string | null; offre?: string | null }) {
  return content.replace(/\s?\{(prenom|offre)\}/gi, (match, name: string) => {
    const value = values[name.toLowerCase() as 'prenom' | 'offre'];
    return value ? match.replace(/\{.*\}/, () => value) : '';
  });
}
