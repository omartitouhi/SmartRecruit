package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.model.CompanyRole;

import java.util.UUID;

/** Company of a recruiter with their role in it (BE-COMP-05), for the other services. */
public record MembershipResponse(UUID id, String name, String logoUrl, CompanyRole role, boolean jobApprovalRequired,
                                 String plan) {

    public static MembershipResponse of(Company company, UUID accountId) {
        return new MembershipResponse(company.getId(), company.getName(), company.getLogoUrl(),
                company.isOwner(accountId) ? CompanyRole.OWNER : CompanyRole.MEMBER,
                Boolean.TRUE.equals(company.getJobApprovalRequired()), company.currentPlan());
    }
}
