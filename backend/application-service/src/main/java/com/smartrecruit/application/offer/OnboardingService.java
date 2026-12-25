package com.smartrecruit.application.offer;

import com.smartrecruit.application.client.AuditClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.offer.OfferDtos.ItemRequest;
import com.smartrecruit.application.offer.OfferDtos.ItemResponse;
import com.smartrecruit.application.offer.OfferDtos.OnboardingResponse;
import com.smartrecruit.application.offer.OnboardingItem.Kind;
import com.smartrecruit.application.offer.OnboardingItem.Status;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.security.HtmlSanitizer;
import com.smartrecruit.application.service.ApplicationStatusMailer;
import com.smartrecruit.application.service.NotificationService;
import com.smartrecruit.application.service.RecruiterNotifier;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/** BE-OFFER-04: documents to collect and tasks to do around the first day. */
@Service
@RequiredArgsConstructor
public class OnboardingService {

    private static final String TYPE = "ONBOARDING";
    private static final int MAX_ITEMS = 60;
    private static final int MAX_FILE = 5 * 1024 * 1024;

    private final OnboardingRepository onboardings;
    private final OnboardingItemRepository items;
    private final OfferTemplateService templates;
    private final HiringDocuments documents;
    private final CompanyDirectoryClient companies;
    private final NotificationService notifications;
    private final RecruiterNotifier recruiterNotifier;
    private final ApplicationStatusMailer mailer;
    private final AuditClient audit;
    private final TransactionTemplate transaction;
    private final Clock clock;

    // ---- Opening, with the signature ----

    /** The checklist of the company, dated; a task without assignee, or whose assignee left, goes to the author of the offer. */
    List<OnboardingItem> prepare(OfferLetter letter) {
        List<OnboardingTemplate.Item> checklist = templates.checklistOf(letter.getCompanyId());
        Set<UUID> members = checklist.stream().allMatch(item -> item.assigneeId() == null) ? Set.of()
                : Set.copyOf(companies.members(letter.getCompanyId()));
        return checklist.stream().map(item -> OnboardingItem.builder().id(UUID.randomUUID()).onboardingId(letter.getId())
                .kind(item.kind()).title(item.title()).description(item.description())
                .assigneeId(item.forCandidate() ? null : item.assigneeId() != null && members.contains(item.assigneeId())
                        ? item.assigneeId() : letter.getCreatedBy())
                .dueOn(letter.getSent().terms().startDate().plusDays(item.dueDays())).status(Status.TODO).build()).toList();
    }

    /** To call in the transaction of the signature. */
    void open(OfferLetter letter, List<OnboardingItem> checklist) {
        onboardings.save(Onboarding.builder().id(letter.getId()).applicationId(letter.getApplicationId()).jobId(letter.getJobId())
                .companyId(letter.getCompanyId()).candidateId(letter.getCandidateId()).responsibleId(letter.getCreatedBy())
                .jobTitle(letter.getSent().terms().jobTitle()).startDate(letter.getSent().terms().startDate())
                .createdAt(clock.instant()).build());
        items.saveAll(checklist);
    }

    void tellAssignees(UUID applicationId, List<OnboardingItem> checklist) {
        checklist.stream().filter(item -> item.getAssigneeId() != null)
                .collect(Collectors.groupingBy(OnboardingItem::getAssigneeId, Collectors.counting()))
                .forEach((assignee, count) -> tellTeam(assignee, count == 1 ? "Une tâche d'accueil vous est confiée"
                        : count + " tâches d'accueil vous sont confiées", applicationId));
    }

    // ---- Lists ----

    /** Arrivals of the recruiter's company, latest first day first; {@code applicationId} null for all. */
    List<OnboardingResponse> ofCompany(UUID recruiterId, UUID applicationId) {
        CompanySummary company = companies.findByMember(recruiterId).orElse(null);
        if (company == null) {
            return List.of();
        }
        List<Onboarding> found = onboardings.findByCompanyIdOrderByStartDateDesc(company.id()).stream()
                .filter(onboarding -> applicationId == null || applicationId.equals(onboarding.getApplicationId())).toList();
        Map<UUID, List<OnboardingItem>> byOnboarding = itemsOf(found);
        return found.stream().map(onboarding -> response(onboarding, byOnboarding.getOrDefault(onboarding.getId(), List.of()),
                mayRead(recruiterId, company, onboarding))).toList();
    }

    /** What the candidate has to do: the tasks of the team stay internal. */
    public List<OnboardingResponse> mine(UUID candidateId) {
        List<Onboarding> found = onboardings.findByCandidateIdOrderByStartDateDesc(candidateId);
        Map<UUID, List<OnboardingItem>> byOnboarding = itemsOf(found);
        return found.stream().map(onboarding -> response(onboarding, byOnboarding.getOrDefault(onboarding.getId(), List.of()).stream()
                .filter(item -> item.getAssigneeId() == null).toList(), true)).toList();
    }

    // ---- Company ----

    /** 400 for an assignee of another company. */
    ItemResponse add(UUID recruiterId, UUID onboardingId, ItemRequest request) {
        Onboarding onboarding = onboardings.findById(onboardingId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Arrivée introuvable"));
        requireMember(recruiterId, onboarding);
        if (items.countByOnboardingId(onboardingId) >= MAX_ITEMS) {
            throw conflict("Une arrivée a " + MAX_ITEMS + " éléments au plus");
        }
        boolean forCandidate = request.forCandidate() || request.kind() == Kind.DOCUMENT;
        UUID assignee = forCandidate ? null : request.assigneeId() == null ? recruiterId : request.assigneeId();
        if (assignee != null && !assignee.equals(recruiterId) && !companies.members(onboarding.getCompanyId()).contains(assignee)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Cette personne n'est pas dans l'entreprise");
        }
        OnboardingItem item = items.save(OnboardingItem.builder().id(UUID.randomUUID()).onboardingId(onboardingId).kind(request.kind())
                .title(request.title().strip()).description(request.description()).assigneeId(assignee).dueOn(request.dueOn())
                .status(Status.TODO).build());
        if (forCandidate) {
            tellCandidate(onboarding, "Votre future équipe a ajouté « " + item.getTitle() + " » à la préparation de votre arrivée");
        } else if (!assignee.equals(recruiterId)) {
            tellTeam(assignee, "Une tâche d'accueil vous est confiée", onboarding.getApplicationId());
        }
        return ItemResponse.from(item);
    }

    /** With its document: a company keeps the papers of its employees in its own files, not here. */
    void remove(UUID recruiterId, UUID itemId) {
        OnboardingItem item = item(itemId);
        Onboarding onboarding = onboarding(item);
        CompanySummary company = requireMember(recruiterId, onboarding);
        if (item.getFileName() != null && !mayRead(recruiterId, company, onboarding)) {
            throw notInCharge();
        }
        transaction.executeWithoutResult(status -> {
            documents.delete(itemId);
            items.delete(item);
        });
    }

    /** A task: by any recruiter of the company for the team, by the candidate for theirs. */
    ItemResponse complete(AuthenticatedUser user, UUID itemId, boolean done) {
        OnboardingItem item = item(itemId);
        Onboarding onboarding = onboarding(item);
        boolean candidate = "CANDIDATE".equals(user.role());
        if (candidate) {
            requireMine(user.id(), item, onboarding);
        } else {
            requireMember(user.id(), onboarding);
        }
        if (item.getKind() != Kind.TASK || candidate != (item.getAssigneeId() == null)) {
            throw conflict(candidate ? "Envoyez le document demandé" : "C'est au candidat de le faire");
        }
        close(item, done ? Status.DONE : Status.TODO, user.id());
        return ItemResponse.from(items.save(item));
    }

    /** The company accepts a document, or asks for another one: the file refused is deleted. */
    ItemResponse review(UUID recruiterId, UUID itemId, boolean accepted, String comment) {
        OnboardingItem item = item(itemId);
        Onboarding onboarding = onboarding(item);
        requireReader(recruiterId, onboarding);
        if (item.getStatus() != Status.SUBMITTED) {
            throw conflict("Aucun document n'attend de vérification ici");
        }
        close(item, accepted ? Status.DONE : Status.TODO, recruiterId);
        item.setComment(accepted ? null : comment.strip());
        if (!accepted) {
            item.setFileName(null);
            item.setFileSize(null);
        }
        transaction.executeWithoutResult(status -> {
            items.save(item);
            if (!accepted) {
                documents.delete(itemId);
            }
        });
        if (!accepted) {
            tellCandidate(onboarding, "Un document est à renvoyer pour votre arrivée : « " + item.getTitle() + " »");
        }
        return ItemResponse.from(item);
    }

    // ---- Documents ----

    /** Again as long as the company has not accepted it. */
    ItemResponse upload(UUID candidateId, UUID itemId, String name, byte[] content) {
        OnboardingItem item = item(itemId);
        Onboarding onboarding = onboarding(item);
        requireMine(candidateId, item, onboarding);
        if (item.getKind() != Kind.DOCUMENT || item.getStatus() == Status.DONE) {
            throw conflict(item.getKind() == Kind.DOCUMENT ? "Ce document est déjà accepté" : "Aucun document n'est demandé ici");
        }
        if (content.length > MAX_FILE) {
            throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "Le fichier dépasse la taille maximale de 5 Mo");
        }
        HiringDocuments.File file = HiringDocuments.accept(content);
        item.setStatus(Status.SUBMITTED);
        item.setComment(null);
        item.setFileName(fileName(name, item, file));
        item.setFileSize(content.length);
        transaction.executeWithoutResult(status -> {
            items.save(item);
            documents.store(itemId, candidateId, file);
        });
        tellTeam(onboarding.getResponsibleId(), "Un document est à vérifier pour une arrivée : « " + item.getTitle() + " »",
                onboarding.getApplicationId());
        return ItemResponse.from(item);
    }

    record Download(String name, HiringDocuments.File file) {
    }

    /** The candidate, the recruiter in charge and the owners; each reading by the company is audited. */
    Download download(AuthenticatedUser user, UUID itemId) {
        OnboardingItem item = item(itemId);
        Onboarding onboarding = onboarding(item);
        if ("CANDIDATE".equals(user.role())) {
            requireMine(user.id(), item, onboarding);
        } else {
            requireReader(user.id(), onboarding);
        }
        HiringDocuments.File file = documents.read(itemId);
        if (!"CANDIDATE".equals(user.role())) {
            audit.record(user.id(), "HIRING_DOCUMENT_VIEWED", "APPLICATION", onboarding.getApplicationId());
        }
        return new Download(item.getFileName(), file);
    }

    // ---- Rules ----

    private void close(OnboardingItem item, Status status, UUID by) {
        item.setStatus(status);
        item.setCompletedAt(status == Status.DONE ? clock.instant() : null);
        item.setCompletedBy(status == Status.DONE ? by : null);
    }

    /** A plain name, with the extension of the real content. */
    private static String fileName(String name, OnboardingItem item, HiringDocuments.File file) {
        String base = name == null ? "" : HtmlSanitizer.toPlainText(name).replaceAll("\\p{Cntrl}", "");
        base = base.substring(Math.max(base.lastIndexOf('/'), base.lastIndexOf('\\')) + 1);
        int dot = base.lastIndexOf('.');
        base = (dot < 0 ? base : base.substring(0, dot)).strip();
        String kept = base.isEmpty() ? item.getTitle() : base;
        return kept.substring(0, Math.min(kept.length(), 190)) + file.extension();
    }

    private Map<UUID, List<OnboardingItem>> itemsOf(List<Onboarding> found) {
        return items.findByOnboardingIdInOrderByDueOnAscTitleAsc(found.stream().map(Onboarding::getId).toList()).stream()
                .collect(Collectors.groupingBy(OnboardingItem::getOnboardingId));
    }

    private static OnboardingResponse response(Onboarding onboarding, List<OnboardingItem> checklist, boolean canRead) {
        return new OnboardingResponse(onboarding.getId(), onboarding.getApplicationId(), onboarding.getJobId(), onboarding.getCandidateId(),
                onboarding.getResponsibleId(), onboarding.getJobTitle(), onboarding.getStartDate(), canRead,
                checklist.stream().map(ItemResponse::from).toList());
    }

    private OnboardingItem item(UUID itemId) {
        return items.findById(itemId).orElseThrow(OnboardingService::unknownItem);
    }

    private Onboarding onboarding(OnboardingItem item) {
        return onboardings.findById(item.getOnboardingId()).orElseThrow(OnboardingService::unknownItem);
    }

    /** 404 as well for a task of the team: the candidate does not know it exists. */
    private static void requireMine(UUID candidateId, OnboardingItem item, Onboarding onboarding) {
        if (!onboarding.getCandidateId().equals(candidateId) || item.getAssigneeId() != null) {
            throw unknownItem();
        }
    }

    private CompanySummary requireMember(UUID recruiterId, Onboarding onboarding) {
        return companies.findByMember(recruiterId).filter(company -> company.id().equals(onboarding.getCompanyId()))
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Cette arrivée n'appartient pas à votre entreprise"));
    }

    private void requireReader(UUID recruiterId, Onboarding onboarding) {
        if (!mayRead(recruiterId, requireMember(recruiterId, onboarding), onboarding)) {
            throw notInCharge();
        }
    }

    private static boolean mayRead(UUID recruiterId, CompanySummary company, Onboarding onboarding) {
        return company.isOwner() || onboarding.getResponsibleId().equals(recruiterId);
    }

    private void tellCandidate(Onboarding onboarding, String news) {
        String link = "/candidate/offers/" + onboarding.getApplicationId();
        notifications.notify(onboarding.getCandidateId(), TYPE, news, link);
        mailer.offerNews(onboarding.getCandidateId(), "Préparation de votre arrivée", news, link);
    }

    private void tellTeam(UUID recruiterId, String news, UUID applicationId) {
        recruiterNotifier.notify(List.of(recruiterId), TYPE, news, "/recruiter/offers/" + applicationId);
    }

    private static ApiException notInCharge() {
        return new ApiException(HttpStatus.FORBIDDEN,
                "Seuls le responsable de l'arrivée et les propriétaires de l'entreprise ont accès aux documents");
    }

    private static ApiException unknownItem() {
        return new ApiException(HttpStatus.NOT_FOUND, "Élément introuvable");
    }

    private static ApiException conflict(String message) {
        return new ApiException(HttpStatus.CONFLICT, message);
    }
}
