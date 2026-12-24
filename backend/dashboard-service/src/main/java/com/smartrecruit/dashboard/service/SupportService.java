package com.smartrecruit.dashboard.service;

import com.smartrecruit.dashboard.client.NotificationClient;
import com.smartrecruit.dashboard.dto.AuditEventRequest;
import com.smartrecruit.dashboard.dto.PageResponse;
import com.smartrecruit.dashboard.dto.SupportDtos.Article;
import com.smartrecruit.dashboard.dto.SupportDtos.ArticleRequest;
import com.smartrecruit.dashboard.dto.SupportDtos.Handling;
import com.smartrecruit.dashboard.dto.SupportDtos.NewRequest;
import com.smartrecruit.dashboard.dto.SupportDtos.Request;
import com.smartrecruit.dashboard.dto.SupportDtos.Status;
import com.smartrecruit.dashboard.exception.ApiException;
import com.smartrecruit.dashboard.model.FaqArticle;
import com.smartrecruit.dashboard.model.SupportRequest;
import com.smartrecruit.dashboard.repository.FaqArticleRepository;
import com.smartrecruit.dashboard.repository.SupportRequestRepository;
import com.smartrecruit.dashboard.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.text.Normalizer;
import java.time.Clock;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.stream.Stream;

/** BE-SUP-01: FAQ managed by the admins and requests sent to the support. */
@Service
@RequiredArgsConstructor
public class SupportService {

    /** Requests of one account not resolved yet. */
    private static final int MAX_PENDING = 10;
    private static final int MAX_PAGE_SIZE = 100;

    private final FaqArticleRepository articles;
    private final SupportRequestRepository requests;
    private final NotificationClient notifications;
    private final AuditLogService audit;
    private final Clock clock;

    /** Articles holding every word of {@code query}, whatever case and accents. */
    @Transactional(readOnly = true)
    public List<Article> faq(String query) {
        List<String> words = Stream.of(fold(query == null ? "" : query).split("\\s+")).filter(word -> !word.isEmpty()).toList();
        // ponytail: whole table in memory, a full-text index if the FAQ ever holds thousands of articles
        return articles.findAll(Sort.by("question")).stream()
                .filter(article -> {
                    String text = fold(article.getQuestion() + " " + article.getAnswer());
                    return words.stream().allMatch(text::contains);
                })
                .map(Article::from).toList();
    }

    private static String fold(String text) {
        return Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT);
    }

    /** @param id null to create */
    @Transactional
    public Article saveArticle(UUID id, ArticleRequest body) {
        FaqArticle article = id == null ? FaqArticle.builder().id(UUID.randomUUID()).build()
                : articles.findById(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Article introuvable"));
        article.setQuestion(body.question().strip());
        article.setAnswer(body.answer().strip());
        article.setUpdatedAt(clock.instant());
        return Article.from(articles.save(article));
    }

    @Transactional
    public void deleteArticle(UUID id) {
        articles.deleteById(id);
    }

    @Transactional
    public Request send(AuthenticatedUser author, NewRequest body) {
        if (requests.countByAuthorIdAndStatusNot(author.id(), Status.RESOLVED.name()) >= MAX_PENDING) {
            throw new ApiException(HttpStatus.CONFLICT, "Vous avez déjà %d demandes en cours : attendez notre réponse".formatted(MAX_PENDING));
        }
        return Request.from(requests.save(SupportRequest.builder().id(UUID.randomUUID()).authorId(author.id()).authorRole(author.role())
                .subject(body.subject().strip()).message(body.message().strip()).status(Status.OPEN.name())
                .createdAt(clock.instant()).build()));
    }

    @Transactional(readOnly = true)
    public List<Request> ofAuthor(UUID authorId) {
        return requests.findByAuthorIdOrderByCreatedAtDesc(authorId).stream().map(Request::from).toList();
    }

    /** Newest first. */
    @Transactional(readOnly = true)
    public PageResponse<Request> list(Status status, int page, int size) {
        PageRequest pageable = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), MAX_PAGE_SIZE),
                Sort.by("createdAt").descending().and(Sort.by("id")));
        return PageResponse.of((status == null ? requests.findAll(pageable) : requests.findByStatus(status.name(), pageable)).map(Request::from));
    }

    public Request handle(UUID adminId, UUID id, Handling body) {
        SupportRequest request = requests.findById(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Demande introuvable"));
        boolean answered = body.reply() != null && !body.reply().isBlank();
        request.setStatus(body.status().name());
        if (answered) {
            request.setReply(body.reply().strip());
            request.setRepliedAt(clock.instant());
        }
        request = requests.save(request);
        audit.record(new AuditEventRequest(adminId, "SUPPORT_REQUEST_HANDLED", "SUPPORT_REQUEST", id));
        if (answered) {
            notifications.notify(request.getAuthorId(), "SUPPORT_REPLY", "Le support a répondu à votre demande « " + request.getSubject() + " »", "/help");
        }
        return Request.from(request);
    }

    @Transactional
    public void eraseAuthor(UUID authorId) {
        requests.deleteByAuthorId(authorId);
    }
}
