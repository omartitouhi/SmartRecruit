package com.smartrecruit.user.campaign;

import com.smartrecruit.user.campaign.CampaignDtos.CampaignRequest;
import com.smartrecruit.user.campaign.CampaignDtos.CampaignResponse;
import com.smartrecruit.user.campaign.CampaignDtos.ReceivedMessage;
import com.smartrecruit.user.campaign.CampaignDtos.RecipientResponse;
import com.smartrecruit.user.campaign.CampaignDtos.ReplyRequest;
import com.smartrecruit.user.campaign.CampaignDtos.SentResponse;
import com.smartrecruit.user.security.AuthenticatedUser;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Messages to a list of the talent pool: the company writes and follows the answers, the candidate reads and answers. */
@RestController
@RequiredArgsConstructor
public class CampaignController {

    private static final String SENT = "/api/v1/users/talent-campaigns";
    private static final String RECEIVED = "/api/v1/users/candidates/me/company-messages";

    private final CampaignService campaigns;

    @GetMapping(SENT)
    @PreAuthorize("hasRole('RECRUITER')")
    public List<CampaignResponse> list(@AuthenticationPrincipal AuthenticatedUser user) {
        return campaigns.list(user);
    }

    @PostMapping(SENT)
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('RECRUITER')")
    public SentResponse send(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody CampaignRequest request) {
        return campaigns.send(user, request);
    }

    @GetMapping(SENT + "/{id}/recipients")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<RecipientResponse> recipients(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return campaigns.recipients(user, id);
    }

    @GetMapping(RECEIVED)
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<ReceivedMessage> received(@AuthenticationPrincipal AuthenticatedUser user) {
        return campaigns.received(user.id());
    }

    @PutMapping(RECEIVED + "/{id}/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('CANDIDATE')")
    public void read(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        campaigns.markRead(user.id(), id);
    }

    @PutMapping(RECEIVED + "/{id}/reply")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('CANDIDATE')")
    public void reply(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody ReplyRequest request) {
        campaigns.reply(user.id(), id, request);
    }
}
