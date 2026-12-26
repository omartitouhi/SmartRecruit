package com.smartrecruit.application.reference;

import com.smartrecruit.application.client.AccountDirectoryClient;
import com.smartrecruit.application.client.CandidateNamesClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient.JobSummary;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.mail.EmailSender;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.reference.JobReference.Answer;
import com.smartrecruit.application.reference.JobReference.Status;
import com.smartrecruit.application.reference.ReferenceDtos.AnswerRequest;
import com.smartrecruit.application.reference.ReferenceDtos.Form;
import com.smartrecruit.application.reference.ReferenceDtos.MyReference;
import com.smartrecruit.application.reference.ReferenceDtos.MyRequest;
import com.smartrecruit.application.reference.ReferenceDtos.RefereeRequest;
import com.smartrecruit.application.reference.ReferenceDtos.TeamReference;
import com.smartrecruit.application.reference.ReferenceDtos.TeamReferences;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.service.ApplicationStatusMailer;
import com.smartrecruit.application.service.NotificationService;
import com.smartrecruit.application.service.RecruiterNotifier;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.EnumSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * BE-REF-01 to 03: the company asks for references, the candidate names people and agrees that they are contacted, each
 * of them answers a short form through a link received by email, without an account. Only the company reads the answers.
 */
@Service
@RequiredArgsConstructor
public class ReferenceService {

    static final int MAX_REFERENCES = 5;
    static final Duration VALIDITY = Duration.ofDays(14);
    static final Duration REMIND_AFTER = Duration.ofDays(2);

    private static final String TYPE = "REFERENCES";
    /** Late enough for the candidate to be a serious one, and for an anonymous one to be known. */
    private static final Set<ApplicationStatus> USEFUL = EnumSet.of(ApplicationStatus.INTERVIEW, ApplicationStatus.ACCEPTED);
    private static final SecureRandom RANDOM = new SecureRandom();

    private final ReferenceRequestRepository requests;
    private final JobReferenceRepository references;
    private final ApplicationRepository applications;
    private final CompanyDirectoryClient companies;
    private final CandidateNamesClient names;
    private final AccountDirectoryClient accounts;
    private final JobDirectoryClient jobs;
    private final NotificationService notifications;
    private final RecruiterNotifier recruiterNotifier;
    private final ApplicationStatusMailer mailer;
    private final EmailSender emails;
    private final Clock clock;

    // --- Company ----------------------------------------------------------------------------------------------------

    public TeamReferences ofTeam(UUID recruiterId, UUID applicationId) {
        requireMember(recruiterId, find(applicationId));
        return team(applicationId);
    }

    /** Asking again only changes the number wanted; the candidate is told once. */
    public TeamReferences ask(UUID recruiterId, UUID applicationId, int wanted) {
        Application application = find(applicationId);
        CompanySummary company = requireMember(recruiterId, application);
        requireUseful(application);
        ReferenceRequest known = requests.findById(applicationId).orElse(null);
        if (known != null) {
            known.setWanted(wanted);
            requests.save(known);
            return team(applicationId);
        }
        requests.save(ReferenceRequest.builder().applicationId(applicationId).candidateId(application.getCandidateId()).requestedBy(recruiterId)
                .companyName(company.name()).wanted(wanted).requestedAt(clock.instant()).build());
        String sentence = company.name() + " aimerait parler à des personnes qui ont travaillé avec vous";
        String link = "/candidate/applications?id=" + applicationId;
        notifications.notify(application.getCandidateId(), TYPE, sentence, link);
        mailer.news(application.getCandidateId(), "Des références pour votre candidature", sentence, link);
        return team(applicationId);
    }

    private TeamReferences team(UUID applicationId) {
        Instant now = clock.instant();
        ReferenceRequest request = requests.findById(applicationId).orElse(null);
        return new TeamReferences(request == null ? null : request.getWanted(), request == null ? null : request.getRequestedAt(),
                references.findByApplicationIdOrderBySentAtAsc(applicationId).stream()
                        .map(r -> new TeamReference(r.getId(), r.getName(), r.getEmail(), r.getRelation(), r.getWorkedAt(), r.status(now),
                                r.getSentAt(), r.getAnsweredAt(), r.getAnswer())).toList());
    }

    // --- Candidate --------------------------------------------------------------------------------------------------

    public List<MyRequest> mine(UUID candidateId) {
        Map<UUID, List<MyReference>> byApplication = references.findByCandidateIdOrderBySentAtAsc(candidateId).stream()
                .collect(Collectors.groupingBy(JobReference::getApplicationId, Collectors.mapping(this::mine, Collectors.toList())));
        return requests.findByCandidateIdOrderByRequestedAtDesc(candidateId).stream()
                .map(r -> new MyRequest(r.getApplicationId(), r.getCompanyName(), r.getWanted(), r.getRequestedAt(),
                        byApplication.getOrDefault(r.getApplicationId(), List.of()))).toList();
    }

    /** Writes to the person at once: the candidate has just agreed to it. */
    public MyReference add(UUID candidateId, UUID applicationId, RefereeRequest request) {
        ReferenceRequest asked = askedTo(candidateId, applicationId);
        requireUseful(find(applicationId));
        String email = request.email().strip().toLowerCase(Locale.ROOT);
        if (accounts.activeEmail(candidateId).filter(email::equalsIgnoreCase).isPresent()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Indiquez l'e-mail d'une autre personne que vous");
        }
        if (references.findByApplicationIdOrderBySentAtAsc(applicationId).size() >= MAX_REFERENCES) {
            throw new ApiException(HttpStatus.CONFLICT, "%d références au plus par candidature".formatted(MAX_REFERENCES));
        }
        String token = newToken();
        Instant now = clock.instant();
        JobReference reference;
        try {
            reference = references.saveAndFlush(JobReference.builder().id(UUID.randomUUID()).applicationId(applicationId).candidateId(candidateId)
                    .name(request.name().strip()).email(email).relation(request.relation()).workedAt(request.workedAt().strip())
                    .tokenHash(hash(token)).sentAt(now).expiresAt(now.plus(VALIDITY)).build());
        } catch (DataIntegrityViolationException e) {
            throw new ApiException(HttpStatus.CONFLICT, "Vous avez déjà donné cette adresse");
        }
        write(asked, reference, token);
        return mine(reference);
    }

    /** A new link, the previous one stops working. */
    public MyReference remind(UUID candidateId, UUID applicationId, UUID id) {
        ReferenceRequest asked = askedTo(candidateId, applicationId);
        requireUseful(find(applicationId));
        JobReference reference = unanswered(applicationId, id);
        Instant now = clock.instant();
        if (reference.getSentAt().isAfter(now.minus(REMIND_AFTER))) {
            throw new ApiException(HttpStatus.CONFLICT, "Laissez deux jours à cette personne avant de la relancer");
        }
        String token = newToken();
        reference.setTokenHash(hash(token));
        reference.setSentAt(now);
        reference.setExpiresAt(now.plus(VALIDITY));
        references.save(reference);
        write(asked, reference, token);
        return mine(reference);
    }

    /** The link stops working. An answer already given stays: the company may have read it. */
    public void remove(UUID candidateId, UUID applicationId, UUID id) {
        askedTo(candidateId, applicationId);
        references.delete(unanswered(applicationId, id));
    }

    private MyReference mine(JobReference r) {
        return new MyReference(r.getId(), r.getName(), r.getEmail(), r.getRelation(), r.getWorkedAt(), r.status(clock.instant()), r.getSentAt());
    }

    /** Right to be forgotten (BE-SEC-02). */
    @Transactional
    public void eraseCandidate(UUID candidateId) {
        references.deleteByCandidateId(candidateId);
        requests.deleteByCandidateId(candidateId);
    }

    // --- Referee ----------------------------------------------------------------------------------------------------

    public Form form(String token) {
        JobReference reference = references.findByTokenHash(hash(token)).orElseThrow(ReferenceService::dead);
        Application application = requireOpen(reference);
        String company = requests.findById(reference.getApplicationId()).map(ReferenceRequest::getCompanyName).orElse(null);
        String title;
        try {
            title = jobs.find(application.getJobId()).map(JobSummary::title).orElse(null);
        } catch (ApiException e) {
            title = null;
        }
        return new Form(reference.getName(), candidateName(reference.getCandidateId()), company, title, reference.getRelation(),
                reference.getWorkedAt(), reference.getExpiresAt());
    }

    /** Once: the answer cannot be changed afterwards. */
    @Transactional
    public void answer(AnswerRequest request) {
        JobReference reference = references.lockByTokenHash(hash(request.token())).orElseThrow(ReferenceService::dead);
        Application application = requireOpen(reference);
        reference.setAnswer(new Answer(request.ratings(), blankToNull(request.strengths()), blankToNull(request.improvements()), request.workAgain()));
        reference.setAnsweredAt(clock.instant());
        references.save(reference);
        tell(application, reference.getName() + " a répondu à votre demande de référence");
    }

    @Transactional
    public void refuse(String token) {
        JobReference reference = references.lockByTokenHash(hash(token)).orElseThrow(ReferenceService::dead);
        Application application = requireOpen(reference);
        reference.setRefusedAt(clock.instant());
        references.save(reference);
        tell(application, reference.getName() + " ne souhaite pas donner de référence");
        notifications.notify(reference.getCandidateId(), TYPE, reference.getName() + " ne souhaite pas donner de référence",
                "/candidate/applications?id=" + reference.getApplicationId());
    }

    private void tell(Application application, String sentence) {
        requests.findById(application.getId()).ifPresent(r -> recruiterNotifier.notify(List.of(r.getRequestedBy()), TYPE, sentence,
                "/recruiter/jobs/" + application.getJobId() + "/candidates?id=" + application.getId()));
    }

    /** 404 for a link that is unknown, expired or already used: nothing is said about which. */
    private Application requireOpen(JobReference reference) {
        if (reference.status(clock.instant()) != Status.WAITING) {
            throw dead();
        }
        return applications.findById(reference.getApplicationId()).filter(a -> USEFUL.contains(a.getStatus())).orElseThrow(ReferenceService::dead);
    }

    private static ApiException dead() {
        return new ApiException(HttpStatus.NOT_FOUND, "Ce lien n'est plus valable : la réponse est déjà donnée, ou n'est plus attendue");
    }

    private void write(ReferenceRequest asked, JobReference reference, String token) {
        String candidate = candidateName(reference.getCandidateId());
        emails.send(reference.getEmail(), candidate + " vous a cité comme référence", """
                Bonjour %s,

                %s postule chez %s et vous a cité comme référence, pour votre travail commun chez %s.

                Répondre prend trois minutes, sans créer de compte : %s

                Seule l'entreprise lira vos réponses. Vous pouvez aussi refuser depuis cette page. Le lien est valable 14 jours.

                Vous ne connaissez pas cette personne ? Ignorez cet e-mail.

                L'équipe SmartRecruit

                --
                Cet e-mail a été envoyé automatiquement, merci de ne pas y répondre.
                """.formatted(reference.getName(), candidate, asked.getCompanyName(), reference.getWorkedAt(),
                emails.properties().link("/reference?token=" + token)));
    }

    // ----------------------------------------------------------------------------------------------------------------

    private Application find(UUID applicationId) {
        return applications.findById(applicationId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Candidature introuvable"));
    }

    private CompanySummary requireMember(UUID recruiterId, Application application) {
        return companies.findByMember(recruiterId).filter(company -> company.id().equals(application.getCompanyId()))
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Cette candidature n'appartient pas à votre entreprise"));
    }

    private static void requireUseful(Application application) {
        if (!USEFUL.contains(application.getStatus())) {
            throw new ApiException(HttpStatus.CONFLICT, "Les références se demandent à partir de l'entretien");
        }
    }

    private ReferenceRequest askedTo(UUID candidateId, UUID applicationId) {
        return requests.findById(applicationId).filter(r -> r.getCandidateId().equals(candidateId))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Aucune référence demandée pour cette candidature"));
    }

    private JobReference unanswered(UUID applicationId, UUID id) {
        JobReference reference = references.findById(id).filter(r -> r.getApplicationId().equals(applicationId))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Référence introuvable"));
        if (reference.getAnsweredAt() != null || reference.getRefusedAt() != null) {
            throw new ApiException(HttpStatus.CONFLICT, "Cette personne a déjà répondu");
        }
        return reference;
    }

    private String candidateName(UUID candidateId) {
        try {
            return names.find(candidateId).map(n -> (n.firstName() + " " + n.lastName()).strip()).orElse("Un candidat");
        } catch (ApiException e) {
            return "Un candidat";
        }
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
