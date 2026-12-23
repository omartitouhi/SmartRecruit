package com.smartrecruit.user.controller;

import com.smartrecruit.user.dto.AcceptInvitationRequest;
import com.smartrecruit.user.dto.CompanyPublicResponse;
import com.smartrecruit.user.dto.CompanyResponse;
import com.smartrecruit.user.dto.InvitationRequest;
import com.smartrecruit.user.dto.InvitationResponse;
import com.smartrecruit.user.dto.MemberRoleRequest;
import com.smartrecruit.user.security.AuthenticatedUser;
import com.smartrecruit.user.service.CompanyInvitationService;
import com.smartrecruit.user.service.CompanyPatchParser;
import com.smartrecruit.user.service.CompanyService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

import java.util.List;
import java.util.UUID;

/**
 * Company profile of recruiters (BE-COMP-01..03).
 */
@RestController
@RequestMapping("/api/v1/users/companies")
@RequiredArgsConstructor
public class CompanyController {

    private final CompanyService companyService;
    private final CompanyPatchParser patchParser;
    private final CompanyInvitationService invitationService;

    /** Creates the recruiter's company; they become its first member — BE-COMP-01. */
    @PostMapping
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.CREATED)
    public CompanyResponse create(@AuthenticationPrincipal AuthenticatedUser user,
                                  @RequestBody JsonNode body) {
        return companyService.create(user.id(), patchParser.parseNew(body));
    }

    @GetMapping("/me")
    @PreAuthorize("hasRole('RECRUITER')")
    public CompanyResponse getMine(@AuthenticationPrincipal AuthenticatedUser user) {
        return companyService.getMine(user.id());
    }

    /** Partial update (JSON Merge Patch) by a member of the company — BE-COMP-02. */
    @PatchMapping("/{id}")
    @PreAuthorize("hasRole('RECRUITER')")
    public CompanyResponse patch(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                 @RequestBody JsonNode body) {
        return companyService.patch(user.id(), id, patchParser.parse(body));
    }

    /** Invites a recruiter by email; the token is only delivered through the notifier — BE-COMP-03. */
    @PostMapping("/{id}/invitations")
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.CREATED)
    public InvitationResponse invite(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                     @Valid @RequestBody InvitationRequest request) {
        return invitationService.invite(user.id(), id, request);
    }

    @GetMapping("/{id}/invitations")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<InvitationResponse> invitations(@AuthenticationPrincipal AuthenticatedUser user,
                                                @PathVariable UUID id) {
        return invitationService.list(user.id(), id);
    }

    /** Changes the role of a member, reserved to the owners — BE-COMP-05. */
    @PatchMapping("/{id}/members/{memberId}")
    @PreAuthorize("hasRole('RECRUITER')")
    public CompanyResponse changeRole(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                      @PathVariable UUID memberId, @Valid @RequestBody MemberRoleRequest request) {
        return companyService.changeRole(user.id(), id, memberId, request.role());
    }

    /** Removes a member, reserved to the owners — BE-COMP-05. */
    @DeleteMapping("/{id}/members/{memberId}")
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removeMember(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                             @PathVariable UUID memberId) {
        companyService.removeMember(user.id(), id, memberId);
    }

    /** The invited recruiter joins the inviting company with the token of the link — BE-COMP-03. */
    @PostMapping("/invitations/accept")
    @PreAuthorize("hasRole('RECRUITER')")
    public CompanyResponse acceptInvitation(@AuthenticationPrincipal AuthenticatedUser user,
                                            @Valid @RequestBody AcceptInvitationRequest request) {
        return invitationService.accept(user.id(), request.token());
    }

    /** Public view (no member ids), also for visitors without an account (BE-JOB-08). */
    @GetMapping("/{id}")
    public CompanyPublicResponse getPublic(@PathVariable UUID id) {
        return companyService.getPublic(id);
    }
}
