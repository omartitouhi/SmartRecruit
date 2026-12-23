import { messagesApi } from '../../api/messages';
import { fillTemplate } from '../../lib/messageTemplate';
import { useAsync } from '../../lib/useAsync';
import { SelectField } from '../ui/Field';

/** FE-COMP-04 : préremplit un message avec un modèle de l'entreprise ; rien sans modèle. */
export function TemplatePicker({ values, onPick }: { values: { prenom?: string | null; offre?: string | null }; onPick: (text: string) => void }) {
  const templates = useAsync(() => messagesApi.templates().catch(() => []), []).data;
  if (!templates?.length) return null;
  return (
    <SelectField
      label="Partir d’un modèle"
      placeholder="Choisir un modèle"
      value=""
      onChange={(e) => {
        const template = templates.find((t) => t.id === e.target.value);
        if (template) onPick(fillTemplate(template.content, values));
      }}
      options={templates.map((t) => ({ value: t.id, label: t.name }))}
    />
  );
}
