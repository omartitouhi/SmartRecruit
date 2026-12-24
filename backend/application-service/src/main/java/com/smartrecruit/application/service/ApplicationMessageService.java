package com.smartrecruit.application.service;

import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.RecruiterSettingsClient;
import com.smartrecruit.application.dto.MessageDtos.MessageResponse;
import com.smartrecruit.application.dto.MessageDtos.ThreadResponse;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationMessage;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.repository.ApplicationMessageRepository;
import com.smartrecruit.application.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.UUID;

/** BE-MSG-01: the candidate and the members of the company write to each other about an application. */
@Slf4j
@Service
@RequiredArgsConstructor
public class ApplicationMessageService {

    private static final String TYPE = "MESSAGE_RECEIVED";
    private static final int CONTENT_MAX = 2000;

    private final ApplicationMessageRepository messages;
    private final ApplicationService applications;
    private final CompanyDirectoryClient companies;
    private final NotificationService notifications;
    private final RecruiterSettingsClient settings;
    private final Clock clock;

    public ThreadResponse thread(AuthenticatedUser user, UUID applicationId) {
        Application application = participantIn(user, applicationId);
        boolean candidate = isCandidate(user);
        return new ThreadResponse(isOpen(application), messages.findByApplicationIdOrderBySentAtAsc(applicationId).stream()
                .map(message -> MessageResponse.of(message, candidate)).toList());
    }

    /** 403 for anyone else, 409 once the application is withdrawn or rejected. */
    public MessageResponse send(AuthenticatedUser user, UUID applicationId, String content) {
        Application application = participantIn(user, applicationId);
        if (!isOpen(application)) {
            throw new ApiException(HttpStatus.CONFLICT, "Cette candidature est terminée : la conversation est en lecture seule");
        }
        boolean candidate = isCandidate(user);
        // BE-COMP-09: the signature of the recruiter ends their messages.
        String text = candidate ? content.strip() : applications.signed(user.id(), content.strip(), CONTENT_MAX);
        ApplicationMessage saved = messages.save(ApplicationMessage.builder().id(UUID.randomUUID()).applicationId(applicationId)
                .senderId(user.id()).fromCandidate(candidate).content(text).sentAt(clock.instant()).build());
        if (candidate) {
            notifyCompany(application);
        } else {
            notifications.notify(application.getCandidateId(), TYPE, "L'entreprise vous a écrit au sujet de votre candidature",
                    "/candidate/applications?id=" + applicationId);
        }
        return MessageResponse.of(saved, candidate);
    }

    private void notifyCompany(Application application) {
        try {
            // BE-COMP-10: a recruiter may turn it off. In the application only: no email for each line of a conversation.
            companies.members(application.getCompanyId()).stream().filter(member -> settings.of(member).inApp(TYPE))
                    .forEach(member -> notifications.notify(member, TYPE, "Un candidat vous a écrit",
                            "/recruiter/jobs/" + application.getJobId() + "/candidates?id=" + application.getId()));
        } catch (ApiException e) {
            log.warn("Message de la candidature {} non notifié : {}", application.getId(), e.getMessage());
        }
    }

    private Application participantIn(AuthenticatedUser user, UUID applicationId) {
        Application application = applications.findApplication(applicationId);
        if (!isCandidate(user)) {
            applications.requireMemberOf(user.id(), application.getCompanyId());
        } else if (!application.getCandidateId().equals(user.id())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette candidature ne vous appartient pas");
        }
        return application;
    }

    private static boolean isCandidate(AuthenticatedUser user) {
        return "CANDIDATE".equals(user.role());
    }

    private static boolean isOpen(Application application) {
        return application.getStatus() != ApplicationStatus.WITHDRAWN && application.getStatus() != ApplicationStatus.REJECTED;
    }
}
