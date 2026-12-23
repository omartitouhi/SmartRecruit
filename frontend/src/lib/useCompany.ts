import { companiesApi } from '../api/companies';
import { recruiterName, recruitersApi } from '../api/recruiters';
import { toUiError } from './errors';
import { useAsync } from './useAsync';

/** Entreprise du recruteur connecté ; `null` (et non une erreur) tant qu'il n'en a pas créé. */
export function useMyCompany() {
  return useAsync(
    () => companiesApi.getMine().catch((e) => (toUiError(e).status === 404 ? null : Promise.reject(e))),
    [],
  );
}

/** Members of a company with their name, « Recruteur·se » without a profile. */
export function useTeam(members: string[] = []) {
  return useAsync(
    () =>
      Promise.all(
        members.map((id) =>
          recruitersApi.get(id).then(
            (p) => ({ id, name: recruiterName(p) }),
            () => ({ id, name: `Recruteur·se ${id.slice(0, 8)}` }),
          ),
        ),
      ),
    [members.join(',')],
  );
}
