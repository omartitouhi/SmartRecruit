package com.smartrecruit.user.service;

import com.smartrecruit.user.application.CandidateIdentityClient;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.util.Set;
import java.util.UUID;

/**
 * BE-APP-09 — anonymous hiring: until the INTERVIEW stage a recruiter sees neither the identity, the photo nor
 * the CV of a candidate who applied to an anonymous offer of their company. Admins and the candidate are not concerned.
 */
@Component
@RequiredArgsConstructor
public class AnonymousHiringGuard {

    private final CompanyRepository companies;
    private final CandidateIdentityClient identities;

    @Value("${anonymous-hiring.enabled:true}")
    private boolean enabled;

    public boolean hides(AuthenticatedUser viewer, UUID candidateId) {
        return enabled && "RECRUITER".equals(viewer.role())
                && companies.findByMember(viewer.id())
                .map(company -> identities.hiddenFrom(company.getId(), candidateId)).orElse(false);
    }

    /** The candidates left out of the viewer's talent search: a row without a name would still give the id and the city away. */
    public Set<UUID> hiddenFrom(AuthenticatedUser viewer) {
        return !enabled || !"RECRUITER".equals(viewer.role()) ? Set.of()
                : companies.findByMember(viewer.id()).map(company -> hiddenFrom(company.getId())).orElse(Set.of());
    }

    public Set<UUID> hiddenFrom(UUID companyId) {
        return enabled ? identities.hiddenFrom(companyId) : Set.of();
    }

    /** @throws ApiException 403 while the identity is hidden */
    public void requireVisible(AuthenticatedUser viewer, UUID candidateId) {
        if (hides(viewer, candidateId)) {
            throw new ApiException(HttpStatus.FORBIDDEN,
                    "Recrutement anonyme : l'identité et le CV sont accessibles à partir de l'entretien");
        }
    }
}
