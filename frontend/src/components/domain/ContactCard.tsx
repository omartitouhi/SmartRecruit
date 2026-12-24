import { recruiterName, recruitersApi } from '../../api/recruiters';
import { useAsync } from '../../lib/useAsync';
import { Avatar } from '../ui/Avatar';

/** FE-JOB-19 : le recruteur à contacter ; rien tant qu'il n'a pas de profil. */
export function ContactCard({ recruiterId }: { recruiterId: string }) {
  const contact = useAsync(() => recruitersApi.get(recruiterId).catch(() => null), [recruiterId]).data;
  if (!contact) return null;
  const name = recruiterName(contact);
  return (
    <section className="detail-section" aria-labelledby="contact-title">
      <h2 className="section-title" id="contact-title">
        Votre contact
      </h2>
      <div className="member">
        <Avatar name={name} photoUrl={contact.photoUrl} />
        <span className="member__who">
          <span className="cell-strong">{name}</span>
          {contact.jobTitle && <span className="muted">{contact.jobTitle}</span>}
          {contact.linkedinUrl && (
            <a className="text-link" href={contact.linkedinUrl} target="_blank" rel="noopener noreferrer">
              LinkedIn
            </a>
          )}
        </span>
      </div>
    </section>
  );
}
