package com.smartrecruit.application.offer;

import com.smartrecruit.application.client.AccountDirectoryClient;
import com.smartrecruit.application.client.AuditClient;
import com.smartrecruit.application.client.CandidateNamesClient;
import com.smartrecruit.application.client.CandidateNamesClient.CandidateName;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.offer.OfferDtos.ApprovalRequest;
import com.smartrecruit.application.offer.OfferDtos.CreateRequest;
import com.smartrecruit.application.offer.OfferDtos.LetterRequest;
import com.smartrecruit.application.offer.OfferDtos.MyLetter;
import com.smartrecruit.application.offer.OfferDtos.NegotiationRequest;
import com.smartrecruit.application.offer.OfferDtos.SignatureRequest;
import com.smartrecruit.application.offer.OfferDtos.TeamLetter;
import com.smartrecruit.application.offer.OfferLetter.Sent;
import com.smartrecruit.application.offer.OfferLetter.Status;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.service.ApplicationStatusMailer;
import com.smartrecruit.application.service.NotificationService;
import com.smartrecruit.application.service.RecruiterNotifier;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;

/**
 * BE-OFFER-01 to 03: an offer letter goes from the recruiter to an owner of the company, then to the candidate, who
 * accepts, declines or negotiates it, and signs it.
 */
@Service
@RequiredArgsConstructor
public class OfferLetterService {

    private static final String TYPE = "OFFER_LETTER";

    private final OfferLetterRepository letters;
    private final ApplicationRepository applications;
    private final CompanyDirectoryClient companies;
    private final CandidateNamesClient names;
    private final AccountDirectoryClient accounts;
    private final HiringDocuments documents;
    private final OnboardingService onboardings;
    private final NotificationService notifications;
    private final RecruiterNotifier recruiterNotifier;
    private final ApplicationStatusMailer mailer;
    private final AuditClient audit;
    private final TransactionTemplate transaction;
    private final Clock clock;

    // ---- Company ----

    /** Letters of the recruiter's company, latest change first; {@code applicationId} null for all. */
    List<TeamLetter> ofCompany(UUID recruiterId, UUID applicationId) {
        return companies.findByMember(recruiterId).map(company -> letters.findByCompanyIdOrderByUpdatedAtDesc(company.id())).orElse(List.of())
                .stream().filter(letter -> applicationId == null || applicationId.equals(letter.getApplicationId()))
                .map(this::forTeam).toList();
    }

    /** 409 unless the application is accepted, and while another letter is under way. */
    TeamLetter create(UUID recruiterId, CreateRequest request) {
        Application application = applications.findById(request.applicationId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Candidature introuvable"));
        requireMember(recruiterId, application.getCompanyId());
        if (application.getStatus() != ApplicationStatus.ACCEPTED) {
            throw conflict("Acceptez d'abord la candidature");
        }
        if (letters.findByApplicationIdOrderByCreatedAtDesc(application.getId()).stream().anyMatch(letter -> !letter.getStatus().over())) {
            throw alreadyOpen();
        }
        Instant now = clock.instant();
        try {
            return forTeam(letters.saveAndFlush(OfferLetter.builder().id(UUID.randomUUID()).applicationId(application.getId())
                    .jobId(application.getJobId()).companyId(application.getCompanyId()).candidateId(application.getCandidateId())
                    .status(Status.DRAFT).revision(1).terms(request.terms()).content(request.content().strip()).history(List.of())
                    .createdBy(recruiterId).createdAt(now).updatedAt(now).build()));
        } catch (DataIntegrityViolationException e) {
            throw alreadyOpen(); // created twice at the same time
        }
    }

    /** Back to a draft, to approve and send again; the candidate keeps reading the last one sent. 409 once agreed. */
    TeamLetter edit(UUID recruiterId, UUID id, LetterRequest request) {
        OfferLetter letter = ofTeam(recruiterId, id);
        require(letter, "Cette proposition ne peut plus être modifiée", Status.DRAFT, Status.PENDING_APPROVAL, Status.SENT, Status.NEGOTIATING);
        letter.setTerms(request.terms());
        letter.setContent(request.content().strip());
        letter.setRevision(letter.getRevision() + 1);
        letter.setStatus(Status.DRAFT);
        letter.setUpdatedAt(clock.instant());
        return forTeam(letters.save(letter));
    }

    /** Only a letter the candidate never saw; the others are withdrawn. */
    void delete(UUID recruiterId, UUID id) {
        OfferLetter letter = ofTeam(recruiterId, id);
        if (letter.getSent() != null) {
            throw conflict("Le candidat a déjà reçu cette proposition : retirez-la");
        }
        letters.delete(letter);
    }

    /** An owner sends it at once, a member asks an owner. */
    TeamLetter submit(UUID recruiterId, UUID id, int revision) {
        OfferLetter letter = letter(id);
        CompanySummary company = requireMember(recruiterId, letter.getCompanyId());
        require(letter, "Seul un brouillon peut être envoyé", Status.DRAFT);
        requireRevision(letter.getRevision(), revision);
        if (company.isOwner()) {
            return send(letter, company, recruiterId, OfferEvent.Type.SENT, null);
        }
        complete(letter, company); // told now rather than to the owner
        letter.moveTo(Status.PENDING_APPROVAL, OfferEvent.Type.SUBMITTED, clock.instant(), recruiterId, null);
        OfferLetter saved = letters.save(letter);
        recruiterNotifier.notify(companies.owners(company.id()), TYPE, "Une proposition d'embauche attend votre validation", teamLink(saved));
        return forTeam(saved);
    }

    /** BE-OFFER-01: internal approval by an owner; the letter then leaves in their name, or goes back to its author. */
    TeamLetter approve(UUID recruiterId, UUID id, ApprovalRequest request) {
        OfferLetter letter = letter(id);
        CompanySummary company = requireMember(recruiterId, letter.getCompanyId());
        if (!company.isOwner()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Seul un propriétaire de l'entreprise peut valider une proposition");
        }
        require(letter, "Cette proposition n'attend pas de validation", Status.PENDING_APPROVAL);
        requireRevision(letter.getRevision(), request.revision());
        if (request.approved()) {
            return send(letter, company, recruiterId, OfferEvent.Type.APPROVED, blankToNull(request.message()));
        }
        letter.moveTo(Status.DRAFT, OfferEvent.Type.RETURNED, clock.instant(), recruiterId, request.message().strip());
        OfferLetter saved = letters.save(letter);
        recruiterNotifier.notify(List.of(saved.getCreatedBy()), TYPE, "Une proposition d'embauche est à corriger avant envoi", teamLink(saved));
        return forTeam(saved);
    }

    private TeamLetter send(OfferLetter letter, CompanySummary company, UUID recruiterId, OfferEvent.Type type, String note) {
        String signatory = names.findRecruiter(recruiterId).map(OfferLetterService::fullName)
                .orElseThrow(() -> conflict("Complétez d'abord votre profil : votre nom figure sur la proposition"));
        OfferText.requirePrintable(signatory);
        String text = complete(letter, company);
        Instant now = clock.instant();
        boolean first = letter.getSent() == null;
        letter.setSent(new Sent(letter.getRevision(), letter.getTerms(), text, now, recruiterId, signatory, company.name(),
                candidateName(letter)));
        if (type != OfferEvent.Type.SENT) {
            letter.moveTo(Status.SENT, type, now, recruiterId, note);
        }
        letter.moveTo(Status.SENT, OfferEvent.Type.SENT, now, recruiterId, null);
        OfferLetter saved = letters.save(letter);
        audit.record(recruiterId, "OFFER_LETTER_SENT", "APPLICATION", saved.getApplicationId());
        tellCandidate(saved, first ? "Vous avez reçu une proposition d'embauche de " + company.name()
                : company.name() + " vous a envoyé une nouvelle version de sa proposition d'embauche");
        if (type == OfferEvent.Type.APPROVED) {
            recruiterNotifier.notify(List.of(saved.getCreatedBy()), TYPE, "Votre proposition d'embauche est validée et envoyée", teamLink(saved));
        }
        return forTeam(saved);
    }

    /** The candidate negotiates, the company keeps its terms: they can still accept or decline. */
    TeamLetter maintain(UUID recruiterId, UUID id, String message) {
        OfferLetter letter = ofTeam(recruiterId, id);
        require(letter, "Le candidat ne négocie pas cette proposition", Status.NEGOTIATING);
        letter.moveTo(Status.SENT, OfferEvent.Type.MAINTAINED, clock.instant(), recruiterId, message.strip());
        OfferLetter saved = letters.save(letter);
        tellCandidate(saved, saved.getSent().companyName() + " a répondu à votre demande sur la proposition d'embauche");
        return forTeam(saved);
    }

    /** At any moment before the signature, with an explanation. */
    TeamLetter withdraw(UUID recruiterId, UUID id, String message) {
        OfferLetter letter = ofTeam(recruiterId, id);
        if (letter.getSent() == null) {
            throw conflict("Le candidat n'a pas reçu cette proposition : supprimez-la");
        }
        requireOpen(letter);
        letter.moveTo(Status.WITHDRAWN, OfferEvent.Type.WITHDRAWN, clock.instant(), recruiterId, message.strip());
        OfferLetter saved = letters.save(letter);
        audit.record(recruiterId, "OFFER_LETTER_WITHDRAWN", "APPLICATION", saved.getApplicationId());
        tellCandidate(saved, saved.getSent().companyName() + " a retiré sa proposition d'embauche");
        return forTeam(saved);
    }

    // ---- Candidate ----

    public List<MyLetter> mine(UUID candidateId) {
        return letters.findByCandidateIdOrderByCreatedAtDesc(candidateId).stream().filter(letter -> letter.getSent() != null)
                .map(this::forCandidate).toList();
    }

    MyLetter accept(UUID candidateId, UUID id, int revision) {
        OfferLetter letter = ofCandidate(candidateId, id);
        requireAnswerable(letter, revision);
        return answer(letter, Status.ACCEPTED, event(letter, OfferEvent.Type.ACCEPTED, null), "OFFER_LETTER_ACCEPTED",
                "Un candidat a accepté votre proposition d'embauche, il lui reste à la signer");
    }

    /** Also between the agreement and the signature, and while the company writes another version. */
    MyLetter decline(UUID candidateId, UUID id, String message) {
        OfferLetter letter = ofCandidate(candidateId, id);
        requireOpen(letter);
        return answer(letter, Status.DECLINED, event(letter, OfferEvent.Type.DECLINED, blankToNull(message)), "OFFER_LETTER_DECLINED",
                "Un candidat a décliné votre proposition d'embauche");
    }

    MyLetter negotiate(UUID candidateId, UUID id, NegotiationRequest request) {
        OfferLetter letter = ofCandidate(candidateId, id);
        requireAnswerable(letter, request.revision());
        return answer(letter, Status.NEGOTIATING, new OfferEvent(OfferEvent.Type.NEGOTIATED, clock.instant(), candidateId,
                        letter.getSent().revision(), request.message().strip(), request.salary(), request.startDate()),
                "OFFER_LETTER_NEGOTIATED", "Un candidat souhaite discuter de votre proposition d'embauche");
    }

    private MyLetter answer(OfferLetter letter, Status next, OfferEvent event, String action, String news) {
        letter.moveTo(next, event);
        OfferLetter saved = letters.save(letter);
        audit.record(saved.getCandidateId(), action, "APPLICATION", saved.getApplicationId());
        tellTeam(saved, news);
        return forCandidate(saved);
    }

    /**
     * BE-OFFER-03: simple electronic signature. The PDF holds the letter and its proof (who, when, from which account, and the
     * hash of the text); it is kept encrypted, and the checklist of the first day starts (BE-OFFER-04).
     */
    MyLetter sign(UUID candidateId, UUID id, SignatureRequest request) {
        OfferLetter letter = ofCandidate(candidateId, id);
        require(letter, "Acceptez la proposition avant de la signer", Status.ACCEPTED);
        Sent sent = letter.getSent();
        requireRevision(sent.revision(), request.revision());
        String name = request.fullName().strip();
        OfferText.requirePrintable(name);
        String email = accounts.activeEmail(candidateId).orElseThrow(() -> conflict("Votre compte n'est plus actif"));
        Instant now = clock.instant();
        Instant acceptedAt = letter.getHistory().stream().filter(event -> event.type() == OfferEvent.Type.ACCEPTED)
                .reduce((first, last) -> last).map(OfferEvent::at).orElse(now);
        byte[] pdf = OfferPdf.write(id, sent, new OfferPdf.Signature(name, email, candidateId, now, acceptedAt,
                HiringDocuments.sha256(sent.text().getBytes(StandardCharsets.UTF_8))));
        letter.setSignedAt(now);
        letter.setSignerName(name);
        letter.setDocumentHash(HiringDocuments.sha256(pdf));
        letter.moveTo(Status.SIGNED, OfferEvent.Type.SIGNED, now, candidateId, null);
        List<OnboardingItem> tasks = onboardings.prepare(letter);
        transaction.executeWithoutResult(status -> {
            letters.save(letter);
            documents.store(id, candidateId, new HiringDocuments.File("application/pdf", pdf));
            onboardings.open(letter, tasks);
        });
        audit.record(candidateId, "OFFER_LETTER_SIGNED", "APPLICATION", letter.getApplicationId());
        tellTeam(letter, "Un candidat a signé votre proposition d'embauche");
        onboardings.tellAssignees(letter.getApplicationId(), tasks);
        mailer.offerNews(candidateId, "Votre proposition d'embauche est signée",
                "Vous avez signé la proposition d'embauche de " + sent.companyName()
                        + ". Vous pouvez la télécharger et préparer votre arrivée depuis votre espace", candidateLink(letter));
        return forCandidate(letter);
    }

    /** The signed document, or a copy marked as such before the signature; for the candidate and the company. */
    byte[] pdf(AuthenticatedUser user, UUID id) {
        OfferLetter letter = "CANDIDATE".equals(user.role()) ? ofCandidate(user.id(), id) : ofTeam(user.id(), id);
        if (letter.getStatus() == Status.SIGNED) {
            return documents.read(id).content();
        }
        if (letter.getSent() == null) {
            throw conflict("Cette proposition n'a pas encore été envoyée");
        }
        return OfferPdf.write(id, letter.getSent(), null);
    }

    // ---- Rules ----

    private OfferLetter letter(UUID id) {
        return letters.findById(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Proposition introuvable"));
    }

    private OfferLetter ofTeam(UUID recruiterId, UUID id) {
        OfferLetter letter = letter(id);
        requireMember(recruiterId, letter.getCompanyId());
        return letter;
    }

    /** 404 as well for a letter the candidate has not received: they must not learn that one is being written. */
    private OfferLetter ofCandidate(UUID candidateId, UUID id) {
        return letters.findById(id).filter(letter -> letter.getCandidateId().equals(candidateId) && letter.getSent() != null)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Proposition introuvable"));
    }

    private CompanySummary requireMember(UUID recruiterId, UUID companyId) {
        return companies.findByMember(recruiterId).filter(company -> company.id().equals(companyId))
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Cette candidature n'appartient pas à votre entreprise"));
    }

    private static void require(OfferLetter letter, String message, Status... expected) {
        if (!Arrays.asList(expected).contains(letter.getStatus())) {
            throw conflict(message);
        }
    }

    private static final Set<Status> FINISHED = EnumSet.of(Status.SIGNED, Status.DECLINED, Status.WITHDRAWN);

    private static void requireOpen(OfferLetter letter) {
        if (FINISHED.contains(letter.getStatus())) {
            throw conflict("Cette proposition est terminée");
        }
    }

    private static void requireRevision(int current, int read) {
        if (current != read) {
            throw conflict("La proposition a changé depuis votre lecture : rechargez la page");
        }
    }

    private void requireAnswerable(OfferLetter letter, int revision) {
        if (letter.getStatus() == Status.DRAFT || letter.getStatus() == Status.PENDING_APPROVAL) {
            throw conflict("L'entreprise prépare une nouvelle version de sa proposition");
        }
        require(letter, "Vous avez déjà répondu à cette proposition", Status.SENT, Status.NEGOTIATING);
        requireRevision(letter.getSent().revision(), revision);
        if (letter.expired(today())) {
            throw conflict("Le délai de réponse est dépassé : écrivez à l'entreprise");
        }
    }

    /** The text to send; 400 when it cannot be, 409 when it is too late for its own deadline. */
    private String complete(OfferLetter letter, CompanySummary company) {
        if (letter.getTerms().answerBy().isBefore(today())) {
            throw conflict("La date limite de réponse est passée : changez-la");
        }
        return OfferText.complete(letter.getContent(), letter.getTerms(), candidateName(letter), company.name());
    }

    private String candidateName(OfferLetter letter) {
        return names.find(letter.getCandidateId()).map(OfferLetterService::fullName)
                .orElseThrow(() -> conflict("Ce candidat a supprimé son compte"));
    }

    private static String fullName(CandidateName name) {
        return name.firstName() + " " + name.lastName();
    }

    private OfferEvent event(OfferLetter letter, OfferEvent.Type type, String message) {
        return new OfferEvent(type, clock.instant(), letter.getCandidateId(), letter.getSent().revision(), message, null, null);
    }

    private LocalDate today() {
        return LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
    }

    private TeamLetter forTeam(OfferLetter letter) {
        return TeamLetter.from(letter, today());
    }

    private MyLetter forCandidate(OfferLetter letter) {
        return MyLetter.from(letter, today());
    }

    private void tellCandidate(OfferLetter letter, String news) {
        notifications.notify(letter.getCandidateId(), TYPE, news, candidateLink(letter));
        mailer.offerNews(letter.getCandidateId(), "Votre proposition d'embauche", news, candidateLink(letter));
    }

    private void tellTeam(OfferLetter letter, String news) {
        recruiterNotifier.notify(Stream.of(letter.getCreatedBy(), letter.getSent().by()).distinct().toList(), TYPE, news, teamLink(letter));
    }

    private static String candidateLink(OfferLetter letter) {
        return "/candidate/offers/" + letter.getApplicationId();
    }

    private static String teamLink(OfferLetter letter) {
        return "/recruiter/offers/" + letter.getApplicationId();
    }

    private static String blankToNull(String text) {
        return text == null || text.isBlank() ? null : text.strip();
    }

    private static ApiException alreadyOpen() {
        return conflict("Une proposition est déjà en cours pour cette candidature");
    }

    private static ApiException conflict(String message) {
        return new ApiException(HttpStatus.CONFLICT, message);
    }
}
