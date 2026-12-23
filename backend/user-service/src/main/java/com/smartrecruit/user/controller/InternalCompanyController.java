package com.smartrecruit.user.controller;

import com.smartrecruit.user.dto.CompanySiteResponse;
import com.smartrecruit.user.dto.CompanySummaryResponse;
import com.smartrecruit.user.dto.MembershipResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.service.CompanySiteService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Backend-to-backend endpoints. {@code /internal/**} is not routed by the api-gateway and requires
 * a signed {@code SERVICE} identity.
 */
@RestController
@RequestMapping("/internal/v1/companies")
@PreAuthorize("hasRole('SERVICE')")
@RequiredArgsConstructor
public class InternalCompanyController {

    static final int MAX_IDS = 100;

    private final CompanyRepository companyRepository;
    private final CompanySiteService siteService;

    /** Batch lookup used by job-service to enrich offers (BE-REC-01). Unknown ids are skipped. */
    @GetMapping
    @Transactional(readOnly = true)
    public List<CompanySummaryResponse> findByIds(@RequestParam("ids") Set<UUID> ids) {
        if (ids.size() > MAX_IDS) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "100 entreprises maximum par requête");
        }
        return companyRepository.findAllById(ids).stream().map(CompanySummaryResponse::from).toList();
    }

    /** Company of a recruiter, used by dashboard-service and job-service; 404 if the account has none. */
    @GetMapping("/by-member/{accountId}")
    @Transactional(readOnly = true)
    public MembershipResponse findByMember(@PathVariable UUID accountId) {
        return companyRepository.findByMember(accountId).map(company -> MembershipResponse.of(company, accountId))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Aucune entreprise pour ce compte"));
    }

    /**
     * Ids of the companies offering a benefit, compared ignoring case (BE-COMP-14): job-service matches the
     * offers that inherit the benefits of their company.
     */
    @GetMapping("/by-benefit")
    public List<UUID> findByBenefit(@RequestParam("benefit") String benefit) {
        return companyRepository.findIdsOffering(benefit.strip().toLowerCase(Locale.ROOT));
    }

    /** Recruiter accounts of a company, notified by application-service when a candidate confirms an interview (BE-INT-02). */
    @GetMapping("/{id}/members")
    @Transactional(readOnly = true)
    public List<UUID> members(@PathVariable UUID id) {
        return companyRepository.findById(id).map(company -> List.copyOf(company.getMembers()))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Entreprise introuvable"));
    }

    /** Accounts deciding on the offers waiting for an approval (BE-JOB-15). */
    @GetMapping("/{id}/owners")
    @Transactional(readOnly = true)
    public List<UUID> owners(@PathVariable UUID id) {
        return companyRepository.findById(id)
                .map(company -> company.getMembers().stream().filter(company::isOwner).toList())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Entreprise introuvable"));
    }

    /** Site chosen for an offer by job-service (BE-COMP-13); 404 when it is not one of this company. */
    @GetMapping("/{id}/sites/{siteId}")
    public CompanySiteResponse site(@PathVariable UUID id, @PathVariable UUID siteId) {
        return siteService.find(id, siteId);
    }
}
