package com.smartrecruit.user.gdpr;

import com.smartrecruit.user.campaign.CampaignService;
import com.smartrecruit.user.dto.CandidateProfileResponse;
import com.smartrecruit.user.dto.PortfolioDto;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.PortfolioRepository;
import com.smartrecruit.user.service.TalentPoolService;
import com.smartrecruit.user.tracing.TraceFilter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Function;

/**
 * Right of access and portability (BE-USER-05): gathers everything SmartRecruit holds about a candidate into
 * one JSON archive. The other services are read in parallel; a section whose service does not answer is
 * replaced by {@code {"unavailable": true}} instead of failing the whole export. Only data the candidate can
 * already see is included (the other services leave out team notes, ratings and recruiter identifiers).
 */
@Slf4j
@Service
public class PersonalDataExportService {

    /** Marker of a section whose service is unavailable (documented in API_CONTRACTS.md). */
    public static final Map<String, Boolean> UNAVAILABLE = Map.of("unavailable", true);

    private static final String[] APPLICATION_SECTIONS = {"applications", "messages", "interviews", "notifications", "reviews",
            "conversations", "events", "pendingApplications", "humanReviews", "offerLetters", "onboardings",
            "firstInterviews", "trackedApplications", "mentoringSessions", "references", "interviewNotes"};
    private static final String[] JOB_SECTIONS = {"savedJobs", "skillBadges", "alerts", "technicalTests", "jobReports", "jobInvitations"};
    private static final String[] AI_SECTIONS = {"practiceReports", "careerPath"};
    private static final String[] SUPPORT_SECTIONS = {"supportRequests"};
    private static final String[] ACCOUNT_FIELDS = {"email", "role", "emailVerified", "createdAt"};

    private final CandidateProfileRepository profiles;
    private final PortfolioRepository portfolios;
    private final TalentPoolService talentPool;
    private final CampaignService campaigns;
    private final PersonalDataExportClient client;
    private final Clock clock;

    public PersonalDataExportService(CandidateProfileRepository profiles, PortfolioRepository portfolios,
                                     TalentPoolService talentPool, CampaignService campaigns, PersonalDataExportClient client, Clock clock) {
        this.profiles = profiles;
        this.portfolios = portfolios;
        this.talentPool = talentPool;
        this.campaigns = campaigns;
        this.client = client;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> export(UUID candidateId) {
        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            CompletableFuture<JsonNode> account = fetch(executor, "auth-service", client::account, candidateId);
            CompletableFuture<JsonNode> ai = fetch(executor, "ai-service", client::aiData, candidateId);
            CompletableFuture<JsonNode> jobs = fetch(executor, "job-service", client::jobData, candidateId);
            CompletableFuture<JsonNode> applications = fetch(executor, "application-service", client::applicationData,
                    candidateId);
            CompletableFuture<JsonNode> support = fetch(executor, "dashboard-service", client::supportData, candidateId);
            CandidateProfile profile = profiles.findById(candidateId).orElse(null);

            Map<String, Object> archive = new LinkedHashMap<>();
            archive.put("exportedAt", Instant.now(clock));
            archive.put("candidateId", candidateId);
            archive.put("account", account(account.join()));
            archive.put("profile", profile == null ? null : CandidateProfileResponse.from(profile));
            archive.put("portfolio", portfolios.findById(candidateId).map(PortfolioDto::from).orElse(null));
            archive.put("talentPools", talentPool.export(candidateId));
            archive.put("companyMessages", campaigns.received(candidateId));
            archive.put("cv", cv(profile, ai.join()));
            sections(archive, ai.join(), AI_SECTIONS);
            sections(archive, applications.join(), APPLICATION_SECTIONS);
            sections(archive, jobs.join(), JOB_SECTIONS);
            sections(archive, support.join(), SUPPORT_SECTIONS);
            return archive;
        }
    }

    /** Null result = the service failed (already logged). */
    private static CompletableFuture<JsonNode> fetch(ExecutorService executor, String service,
                                                     Function<UUID, JsonNode> call, UUID candidateId) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                return call.apply(candidateId);
            } catch (RuntimeException e) {
                log.warn("Export RGPD : {} indisponible, section marquée unavailable ({})", service,
                        e.getClass().getSimpleName());
                return null;
            }
        }, task -> executor.execute(TraceFilter.carry(task)));
    }

    private static Object account(JsonNode account) {
        if (account == null || !account.isObject()) {
            return UNAVAILABLE;
        }
        Map<String, Object> section = new LinkedHashMap<>();
        for (String field : ACCOUNT_FIELDS) {
            section.put(field, account.get(field));
        }
        return section;
    }

    private static Map<String, Object> cv(CandidateProfile profile, JsonNode ai) {
        Map<String, Object> section = new LinkedHashMap<>();
        section.put("uploaded", profile != null && profile.getCvStorageKey() != null);
        section.put("analysisStatus", profile == null ? null : profile.analysisStatus());
        section.put("analysedAt", profile == null ? null : profile.getCvParsedAt());
        section.put("extractedData", ai == null || !ai.isObject() ? UNAVAILABLE : ai.get("parsedCv"));
        return section;
    }

    private static void sections(Map<String, Object> archive, JsonNode source, String[] names) {
        for (String name : names) {
            JsonNode value = source == null ? null : source.get(name);
            archive.put(name, value == null || value.isNull() ? UNAVAILABLE : value);
        }
    }
}
