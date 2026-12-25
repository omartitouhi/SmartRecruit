package com.smartrecruit.user.service;

import com.smartrecruit.user.audit.AuditAction;
import com.smartrecruit.user.audit.AuditEmitter;
import com.smartrecruit.user.dto.CompanyPatchRequest;
import com.smartrecruit.user.dto.CompanyPublicResponse;
import com.smartrecruit.user.dto.CompanyResponse;
import com.smartrecruit.user.dto.TestimonialRequest;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.model.CompanyRole;
import com.smartrecruit.user.repository.CompanyRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Company profiles (BE-COMP-01): a recruiter creates their company and becomes its first member.
 * One company per recruiter in the MVP.
 */
@Service
@RequiredArgsConstructor
public class CompanyService {

    static final String ALREADY_IN_COMPANY = "Vous appartenez déjà à une entreprise";

    private final CompanyRepository companyRepository;
    private final AuditEmitter audit;

    @Transactional
    public CompanyResponse create(UUID accountId, CompanyPatchRequest request) {
        if (companyRepository.findByMember(accountId).isPresent()) {
            throw new ApiException(HttpStatus.CONFLICT, ALREADY_IN_COMPANY);
        }
        Company company = Company.builder().id(UUID.randomUUID()).members(new ArrayList<>(List.of(accountId)))
                .owners(new HashSet<>(Set.of(accountId))).build();
        apply(company, request);
        if (company.getSlug() == null) {
            company.setSlug(freeSlug(company));
        }
        try {
            return CompanyResponse.from(companyRepository.saveAndFlush(company));
        } catch (DataIntegrityViolationException e) {
            // two concurrent creations by the same recruiter: the unique member column rejected the second
            throw new ApiException(HttpStatus.CONFLICT, ALREADY_IN_COMPANY);
        }
    }

    /** Company of the connected recruiter, with its member list. */
    @Transactional(readOnly = true)
    public CompanyResponse getMine(UUID accountId) {
        return companyRepository.findByMember(accountId).map(CompanyResponse::from)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,
                        "Aucune entreprise : créez-la avec POST /api/v1/users/companies"));
    }

    /** Partial update reserved to the members of the company (BE-COMP-02): 404 if unknown, 403 otherwise. */
    @Transactional
    public CompanyResponse patch(UUID accountId, UUID companyId, CompanyPatchRequest request) {
        Company company = findForMember(accountId, companyId);
        if (request.has("jobApprovalRequired")) {
            requireOwner(accountId, company);
        }
        apply(company, request);
        try {
            return CompanyResponse.from(companyRepository.saveAndFlush(company));
        } catch (DataIntegrityViolationException e) {
            if (!request.has("slug")) {
                throw e;
            }
            throw slugTaken();
        }
    }

    /** BE-COMP-05: an owner makes another member OWNER or MEMBER; 409 for the last owner. */
    @Transactional
    public CompanyResponse changeRole(UUID ownerId, UUID companyId, UUID memberId, CompanyRole role) {
        Company company = lockForOwner(ownerId, companyId, memberId);
        if (company.isOwner(memberId) != (role == CompanyRole.OWNER)) {
            if (role == CompanyRole.OWNER) {
                company.getOwners().add(memberId);
            } else {
                removeOwner(company, memberId);
            }
            audit.emit(ownerId, AuditAction.COMPANY_MEMBER_ROLE_CHANGED, "ACCOUNT", memberId);
        }
        return CompanyResponse.from(companyRepository.saveAndFlush(company));
    }

    /** BE-COMP-05: an owner removes a member, or leaves; 409 for the last owner. */
    @Transactional
    public void removeMember(UUID ownerId, UUID companyId, UUID memberId) {
        Company company = lockForOwner(ownerId, companyId, memberId);
        if (company.isOwner(memberId)) {
            removeOwner(company, memberId);
        }
        company.getMembers().remove(memberId);
        companyRepository.saveAndFlush(company);
        audit.emit(ownerId, AuditAction.COMPANY_MEMBER_REMOVED, "ACCOUNT", memberId);
    }

    private Company lockForOwner(UUID ownerId, UUID companyId, UUID memberId) {
        Company company = lockForMember(ownerId, companyId);
        requireOwner(ownerId, company);
        if (!company.getMembers().contains(memberId)) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Ce compte n'est pas membre de votre entreprise");
        }
        company.nameOwners();
        return company;
    }

    private static void removeOwner(Company company, UUID memberId) {
        if (company.getOwners().size() == 1) {
            throw new ApiException(HttpStatus.CONFLICT, "Nommez d'abord un autre propriétaire : une entreprise en garde toujours un");
        }
        company.getOwners().remove(memberId);
    }

    private static void requireOwner(UUID accountId, Company company) {
        if (!company.isOwner(accountId)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Réservé aux propriétaires de l'entreprise");
        }
    }

    /** BE-COMP-17: from the name, followed by the start of the id when another company already uses it. */
    private String freeSlug(Company company) {
        String name = Normalizer.normalize(company.getName(), Normalizer.Form.NFD).replaceAll("\\p{M}", "")
                .toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("^-", "");
        String slug = (name.length() > 31 ? name.substring(0, 31) : name).replaceAll("-$", "");
        return slug.matches(CompanyPatchRequest.SLUG) && !companyRepository.existsBySlug(slug) ? slug
                : (slug + "-" + company.getId().toString().substring(0, 8)).replaceAll("^-", "");
    }

    private static ApiException slugTaken() {
        return new ApiException(HttpStatus.CONFLICT, "Cette adresse est déjà prise, choisissez-en une autre");
    }

    private void apply(Company company, CompanyPatchRequest request) {
        if (request.has("slug") && !request.slug().equals(company.getSlug())) {
            if (companyRepository.existsBySlug(request.slug())) {
                throw slugTaken();
            }
            company.setSlug(request.slug());
        }
        if (request.has("name")) {
            company.setName(request.name().trim());
        }
        if (request.has("sector")) {
            company.setSector(request.sector().trim());
        }
        if (request.has("description")) {
            company.setDescription(CandidateProfileService.blankToNull(request.description()));
        }
        if (request.has("logoUrl")) {
            company.setLogoUrl(CandidateProfileService.blankToNull(request.logoUrl()));
        }
        if (request.has("bannerUrl")) {
            company.setBannerUrl(CandidateProfileService.blankToNull(request.bannerUrl()));
        }
        if (request.has("benefits")) {
            replace(company.getBenefits(), request.benefits());
        }
        if (request.has("tagline")) {
            company.setTagline(CandidateProfileService.blankToNull(request.tagline()));
        }
        if (request.has("brandColor")) {
            company.setBrandColor(request.brandColor());
        }
        if (request.has("size")) {
            company.setSize(request.size());
        }
        if (request.has("foundedYear")) {
            company.setFoundedYear(request.foundedYear());
        }
        if (request.has("website")) {
            company.setWebsite(request.website());
        }
        if (request.has("socialLinks")) {
            company.getSocialLinks().clear();
            if (request.socialLinks() != null) {
                request.socialLinks().forEach((network, url) -> {
                    if (url != null && !url.isBlank()) {
                        company.getSocialLinks().put(network, url.strip());
                    }
                });
            }
        }
        if (request.has("videoUrl")) {
            company.setVideoUrl(request.videoUrl());
        }
        if (request.has("values")) {
            replace(company.getCoreValues(), request.values());
        }
        if (request.has("testimonials")) {
            replace(company.getTestimonials(), request.testimonials() == null ? null
                    : request.testimonials().stream().map(TestimonialRequest::toModel).toList());
        }
        if (request.has("jobApprovalRequired")) {
            company.setJobApprovalRequired(Boolean.TRUE.equals(request.jobApprovalRequired()));
        }
        if (request.has("technologies")) {
            replace(company.getTechnologies(), request.technologies());
        }
    }

    private static <T> void replace(List<T> target, List<T> values) {
        target.clear();
        if (values != null) {
            target.addAll(values);
        }
    }

    /** The company with the given id, provided the account is one of its members. */
    Company findForMember(UUID accountId, UUID companyId) {
        return requireMember(accountId, companyRepository.findById(companyId));
    }

    /** Same as {@link #findForMember}, locked: concurrent changes of its photos or sites wait for each other. */
    Company lockForMember(UUID accountId, UUID companyId) {
        return requireMember(accountId, companyRepository.findLockedById(companyId));
    }

    private static Company requireMember(UUID accountId, Optional<Company> found) {
        Company company = found.orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Entreprise introuvable"));
        if (!company.getMembers().contains(accountId)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Vous n'êtes pas membre de cette entreprise");
        }
        return company;
    }

    /** BE-COMP-17. */
    @Transactional(readOnly = true)
    public CompanyPublicResponse getBySlug(String slug) {
        return companyRepository.findBySlug(slug).map(CompanyPublicResponse::from)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Entreprise introuvable"));
    }

    @Transactional(readOnly = true)
    public CompanyPublicResponse getPublic(UUID id) {
        return companyRepository.findById(id).map(CompanyPublicResponse::from)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Entreprise introuvable"));
    }
}
