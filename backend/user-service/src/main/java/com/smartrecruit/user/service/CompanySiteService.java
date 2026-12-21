package com.smartrecruit.user.service;

import com.smartrecruit.user.dto.CompanySiteRequest;
import com.smartrecruit.user.dto.CompanySiteResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.job.SiteUsageClient;
import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.model.CompanySite;
import com.smartrecruit.user.repository.CompanyRepository;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.UUID;

/**
 * Sites of a company (BE-COMP-13), managed by its members. An offer copies the address of its site when the
 * site is chosen: changing a site afterwards does not rewrite the offers.
 */
@Service
@RequiredArgsConstructor
public class CompanySiteService {

    static final int MAX_SITES = 50;

    private final CompanyService companyService;
    private final CompanyRepository companies;
    private final SiteUsageClient siteUsage;
    private final TransactionTemplate transaction;
    private final EntityManager entityManager;

    public CompanySiteResponse add(UUID accountId, UUID companyId, CompanySiteRequest request) {
        return transaction.execute(status -> {
            Company company = companyService.lockForMember(accountId, companyId);
            if (company.getSites().size() >= MAX_SITES) {
                throw new ApiException(HttpStatus.CONFLICT, "50 sites au plus par entreprise");
            }
            CompanySite site = new CompanySite();
            site.setId(UUID.randomUUID());
            fill(site, request);
            company.getSites().add(site);
            return CompanySiteResponse.from(site);
        });
    }

    public CompanySiteResponse update(UUID accountId, UUID companyId, UUID siteId, CompanySiteRequest request) {
        return transaction.execute(status -> {
            CompanySite site = siteOf(companyService.lockForMember(accountId, companyId), siteId);
            fill(site, request);
            return CompanySiteResponse.from(site);
        });
    }

    /** 409 while a published offer refers to the site; job-service is asked outside of the transaction. */
    public void delete(UUID accountId, UUID companyId, UUID siteId) {
        transaction.executeWithoutResult(status -> {
            Company company = companyService.findForMember(accountId, companyId);
            siteOf(company, siteId);
            entityManager.detach(company); // read again under the lock: its sites may change in the meantime
        });
        if (siteUsage.publishedOffersAt(siteId) > 0) {
            throw new ApiException(HttpStatus.CONFLICT,
                    "Ce site est utilisé par une offre publiée : changez le lieu de l'offre ou clôturez-la d'abord");
        }
        transaction.executeWithoutResult(status -> companyService.lockForMember(accountId, companyId).getSites()
                .removeIf(site -> site.getId().equals(siteId)));
    }

    /** Site of a company for the other services; 404 when it belongs to another one. */
    public CompanySiteResponse find(UUID companyId, UUID siteId) {
        return transaction.execute(status -> companies.findById(companyId)
                .map(company -> CompanySiteResponse.from(siteOf(company, siteId)))
                .orElseThrow(CompanySiteService::notFound));
    }

    private static void fill(CompanySite site, CompanySiteRequest request) {
        site.setName(request.name().strip());
        site.setAddress(request.address().strip());
        site.setCity(request.city().strip());
    }

    private static CompanySite siteOf(Company company, UUID siteId) {
        return company.getSites().stream().filter(site -> site.getId().equals(siteId)).findFirst()
                .orElseThrow(CompanySiteService::notFound);
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "Site introuvable");
    }
}
