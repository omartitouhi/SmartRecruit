import { Link } from 'react-router-dom';

/** FE-JOB-23 — mots-clés d'une offre ; chacun ouvre la recherche filtrée sur lui, en gardant les filtres de `search`. */
export function JobTags({ tags, search }: { tags: string[] | undefined; search?: URLSearchParams }) {
  if (!tags?.length) return null;
  const href = (tag: string) => {
    const params = new URLSearchParams(search);
    params.delete('page');
    params.set('tag', tag);
    return `/candidate/jobs?${params}`;
  };
  return (
    <ul className="job-tags" aria-label="Mots-clés">
      {tags.map((tag) => (
        <li key={tag}>
          <Link className="job-tags__link" to={href(tag)} aria-label={`Offres avec le mot-clé ${tag}`}>
            #{tag}
          </Link>
        </li>
      ))}
    </ul>
  );
}
