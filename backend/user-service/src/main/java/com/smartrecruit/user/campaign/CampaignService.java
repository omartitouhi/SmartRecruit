package com.smartrecruit.user.campaign;

import com.smartrecruit.user.campaign.CampaignDtos.CampaignRequest;
import com.smartrecruit.user.campaign.CampaignDtos.CampaignResponse;
import com.smartrecruit.user.campaign.CampaignDtos.ReceivedMessage;
import com.smartrecruit.user.campaign.CampaignDtos.RecipientResponse;
import com.smartrecruit.user.campaign.CampaignDtos.ReplyRequest;
import com.smartrecruit.user.campaign.CampaignDtos.SentResponse;
import com.smartrecruit.user.campaign.CampaignRecipient.Reply;
import com.smartrecruit.user.dto.CandidateSearchResult;
import com.smartrecruit.user.dto.TalentPoolDtos.TalentResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.model.TalentList;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.repository.TalentListRepository;
import com.smartrecruit.user.security.AuthenticatedUser;
import com.smartrecruit.user.service.AnonymousHiringGuard;
import com.smartrecruit.user.service.CandidateSearchService;
import com.smartrecruit.user.service.TalentPoolService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * A company writes to a whole list of its talent pool (BE-CAMP-01) and each candidate says whether they are interested
 * (BE-CAMP-02). A candidate hears from the same company at most once every seven days.
 */
@Service
@RequiredArgsConstructor
public class CampaignService {

    static final Duration QUIET_PERIOD = Duration.ofDays(7);

    private final TalentCampaignRepository campaigns;
    private final CampaignRecipientRepository recipients;
    private final TalentListRepository lists;
    private final CompanyRepository companies;
    private final CandidateProfileRepository profiles;
    private final TalentPoolService pool;
    private final CandidateSearchService search;
    private final AnonymousHiringGuard anonymousHiring;
    private final CampaignNotifier notifier;
    private final TransactionTemplate transaction;
    private final Clock clock;

    private record Sent(SentResponse response, String company, List<UUID> candidates) {
    }

    /** 409 when nobody is left to write to. The notifications leave once the message is saved. */
    public SentResponse send(AuthenticatedUser user, CampaignRequest request) {
        Sent sent = transaction.execute(status -> save(user, request));
        notifier.notify(sent.candidates(), "COMPANY_MESSAGE", sent.company() + " vous a écrit : " + request.subject().strip(),
                "/candidate/company-messages");
        return sent.response();
    }

    private Sent save(AuthenticatedUser user, CampaignRequest request) {
        Company company = companyOf(user);
        // The company row is locked, so that two members sending at once do not write twice to the same candidate.
        companies.findLockedById(company.getId());
        TalentList list = lists.findByIdAndCompanyId(request.listId(), company.getId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Liste introuvable"));
        String tag = request.tag() == null || request.tag().isBlank() ? null : request.tag().strip();
        List<UUID> chosen = pool.candidates(user, list.getId()).stream()
                .filter(talent -> tag == null || talent.tags().stream().anyMatch(tag::equalsIgnoreCase))
                .map(TalentResponse::candidate).map(CandidateSearchResult::id).toList();
        Instant now = clock.instant();
        Set<UUID> recent = recipients.findByCampaignIdIn(campaigns.findByCompanyIdAndSentAtAfter(company.getId(), now.minus(QUIET_PERIOD))
                .stream().map(TalentCampaign::getId).toList()).stream().map(CampaignRecipient::getCandidateId).collect(Collectors.toSet());
        List<UUID> kept = chosen.stream().filter(id -> !recent.contains(id)).toList();
        if (kept.isEmpty()) {
            throw new ApiException(HttpStatus.CONFLICT, chosen.isEmpty() ? "Aucun candidat dans cette sélection"
                    : "Vous avez déjà écrit à ces candidats il y a moins de sept jours");
        }
        TalentCampaign campaign = campaigns.save(TalentCampaign.builder().id(UUID.randomUUID()).companyId(company.getId())
                .createdBy(user.id()).listName(list.getName()).tag(tag).jobId(request.jobId()).subject(request.subject().strip())
                .message(request.message().strip()).sentAt(now).build());
        List<CampaignRecipient> saved = recipients.saveAll(kept.stream().map(candidate -> CampaignRecipient.builder()
                .id(UUID.randomUUID()).campaignId(campaign.getId()).candidateId(candidate).build()).toList());
        return new Sent(new SentResponse(response(campaign, saved), chosen.size() - kept.size()), company.getName(), kept);
    }

    /** The 100 latest messages of the company. */
    @Transactional(readOnly = true)
    public List<CampaignResponse> list(AuthenticatedUser user) {
        List<TalentCampaign> mine = campaigns.findTop100ByCompanyIdOrderBySentAtDesc(companyOf(user).getId());
        Map<UUID, List<CampaignRecipient>> byCampaign = recipients.findByCampaignIdIn(mine.stream().map(TalentCampaign::getId).toList())
                .stream().collect(Collectors.groupingBy(CampaignRecipient::getCampaignId));
        return mine.stream().map(campaign -> response(campaign, byCampaign.getOrDefault(campaign.getId(), List.of()))).toList();
    }

    /** The interested candidates first, then those who declined, then the others. */
    @Transactional(readOnly = true)
    public List<RecipientResponse> recipients(AuthenticatedUser user, UUID campaignId) {
        if (campaigns.findByIdAndCompanyId(campaignId, companyOf(user).getId()).isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Message introuvable");
        }
        List<CampaignRecipient> all = recipients.findByCampaignIdIn(List.of(campaignId));
        Map<UUID, CandidateSearchResult> visible = search.findable(all.stream().map(CampaignRecipient::getCandidateId).toList(),
                anonymousHiring.hiddenFrom(user)).stream().collect(Collectors.toMap(CandidateSearchResult::id, Function.identity()));
        return all.stream()
                .sorted(Comparator.comparing(CampaignRecipient::getReply, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(CampaignRecipient::getReadAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .map(r -> new RecipientResponse(r.getId(), visible.get(r.getCandidateId()), r.getReadAt(), r.getReply(), r.getReplyText(),
                        r.getRepliedAt())).toList();
    }

    @Transactional(readOnly = true)
    public List<ReceivedMessage> received(UUID candidateId) {
        List<CampaignRecipient> mine = recipients.findByCandidateId(candidateId);
        Map<UUID, TalentCampaign> sent = campaigns.findAllById(mine.stream().map(CampaignRecipient::getCampaignId).toList()).stream()
                .collect(Collectors.toMap(TalentCampaign::getId, Function.identity()));
        Map<UUID, String> names = companies.findAllById(sent.values().stream().map(TalentCampaign::getCompanyId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(Company::getId, Company::getName));
        String firstName = profiles.findById(candidateId).map(CandidateProfile::getFirstName).orElse("");
        return mine.stream().map(r -> {
            TalentCampaign campaign = sent.get(r.getCampaignId());
            return new ReceivedMessage(r.getId(), campaign.getCompanyId(), names.get(campaign.getCompanyId()), campaign.getSubject(),
                    campaign.getMessage().replace("{prenom}", firstName), campaign.getJobId(), campaign.getSentAt(), r.getReadAt(),
                    r.getReply(), r.getReplyText(), r.getRepliedAt());
        }).sorted(Comparator.comparing(ReceivedMessage::sentAt).reversed()).toList();
    }

    @Transactional
    public void markRead(UUID candidateId, UUID messageId) {
        CampaignRecipient mine = require(candidateId, messageId);
        if (mine.getReadAt() == null) {
            mine.setReadAt(clock.instant());
        }
    }

    /** The candidate may change their answer; the recruiter who wrote is told each time the answer changes. */
    public void reply(UUID candidateId, UUID messageId, ReplyRequest request) {
        record Answered(TalentCampaign campaign, String name, boolean changed) {
        }
        Answered answered = transaction.execute(status -> {
            CampaignRecipient mine = require(candidateId, messageId);
            boolean changed = mine.getReply() != request.reply();
            Instant now = clock.instant();
            mine.setReply(request.reply());
            mine.setReplyText(request.text() == null || request.text().isBlank() ? null : request.text().strip());
            mine.setRepliedAt(now);
            if (mine.getReadAt() == null) {
                mine.setReadAt(now);
            }
            TalentCampaign campaign = campaigns.findById(mine.getCampaignId()).orElseThrow();
            Company company = companies.findById(campaign.getCompanyId()).orElseThrow();
            // Same rule as recipients(): no name once the company may no longer find the candidate.
            String name = search.findable(List.of(candidateId), anonymousHiring.hiddenFrom(company.getId())).stream().findFirst()
                    .map(c -> c.firstName() + " " + c.lastName()).orElse("Un candidat");
            return new Answered(campaign, name, changed && company.getMembers().contains(campaign.getCreatedBy()));
        });
        if (answered.changed()) {
            notifier.notify(List.of(answered.campaign().getCreatedBy()), "CAMPAIGN_REPLY", answered.name()
                    + (request.reply() == Reply.INTERESTED ? " est partant·e : " : " ne donne pas suite : ") + answered.campaign().getSubject(),
                    "/recruiter/campaigns?id=" + answered.campaign().getId());
        }
    }

    private CampaignRecipient require(UUID candidateId, UUID messageId) {
        return recipients.findByIdAndCandidateId(messageId, candidateId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Message introuvable"));
    }

    private Company companyOf(AuthenticatedUser user) {
        return companies.findByMember(user.id())
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Rattachez-vous d'abord à une entreprise"));
    }

    private static CampaignResponse response(TalentCampaign campaign, List<CampaignRecipient> all) {
        return new CampaignResponse(campaign.getId(), campaign.getListName(), campaign.getTag(), campaign.getJobId(), campaign.getSubject(),
                campaign.getMessage(), campaign.getSentAt(), all.size(), all.stream().filter(r -> r.getReadAt() != null).count(),
                all.stream().filter(r -> r.getReply() == Reply.INTERESTED).count(),
                all.stream().filter(r -> r.getReply() == Reply.DECLINED).count());
    }
}
