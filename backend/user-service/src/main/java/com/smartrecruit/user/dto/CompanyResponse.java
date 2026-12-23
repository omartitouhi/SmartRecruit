package com.smartrecruit.user.dto;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import com.smartrecruit.user.model.Company;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Company as seen by its own recruiters: the public view plus the accounts attached to it.
 */
public record CompanyResponse(@JsonUnwrapped CompanyPublicResponse company, List<UUID> members, List<UUID> owners,
                              boolean jobApprovalRequired, String plan, Instant planSince) {

    public static CompanyResponse from(Company company) {
        return new CompanyResponse(CompanyPublicResponse.from(company), List.copyOf(company.getMembers()),
                company.getMembers().stream().filter(company::isOwner).toList(),
                Boolean.TRUE.equals(company.getJobApprovalRequired()), company.currentPlan(), company.getPlanSince());
    }
}
