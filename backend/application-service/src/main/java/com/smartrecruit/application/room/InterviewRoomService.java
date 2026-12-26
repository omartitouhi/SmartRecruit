package com.smartrecruit.application.room;

import com.smartrecruit.application.client.CandidateNamesClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient.JobSummary;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.room.RoomDtos.JoinResponse;
import com.smartrecruit.application.room.RoomDtos.MediaState;
import com.smartrecruit.application.room.RoomDtos.RoomInfo;
import com.smartrecruit.application.room.RoomDtos.SyncRequest;
import com.smartrecruit.application.room.RoomDtos.SyncResponse;
import com.smartrecruit.application.room.VideoRoomService.Guest;
import com.smartrecruit.application.room.VideoRoomService.Meeting;
import com.smartrecruit.application.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

/** BE-INT-05: who may enter the video room of an interview, and when. */
@Service
@RequiredArgsConstructor
public class InterviewRoomService {

    private final ApplicationRepository applications;
    private final CompanyDirectoryClient companies;
    private final CandidateNamesClient candidateNames;
    private final JobDirectoryClient jobs;
    private final VideoRoomService rooms;

    /** 403 for anyone but the candidate and the company's recruiters, 409 without a confirmed interview held in the app. */
    public RoomInfo info(AuthenticatedUser user, UUID applicationId) {
        Application application = find(applicationId);
        requireParticipant(user, application);
        Meeting meeting = meeting(application);
        Interview interview = application.getInterview();
        return new RoomInfo(application.getId(), application.getJobId(), application.getCandidateId(),
                orNull(() -> jobs.find(application.getJobId()).map(JobSummary::title).orElse(null)),
                candidateName(application.getCandidateId()), interview.getType(), interview.getScheduledAt(),
                interview.minutes(), rooms.opensAt(meeting), rooms.closesAt(meeting), rooms.isOpen(meeting));
    }

    public JoinResponse join(AuthenticatedUser user, UUID applicationId, MediaState media) {
        Application application = find(applicationId);
        CompanySummary company = requireParticipant(user, application);
        Meeting meeting = meeting(application);
        boolean candidate = company == null;
        // As in the message thread, the candidate deals with the company: recruiters appear under its name.
        String name = candidate ? candidateName(user.id()) : company.name();
        Guest guest = new Guest(candidate, name == null ? candidate ? "Candidat" : "Recruteur" : name);
        return rooms.join(user, meeting, guest, media, candidate ? "Le candidat vous attend dans la salle d'entretien"
                : "Le recruteur vous attend dans la salle d'entretien", () -> otherSide(application, candidate));
    }

    public SyncResponse sync(AuthenticatedUser user, UUID applicationId, UUID peerId, SyncRequest request) {
        return rooms.sync(user, applicationId, peerId, request, () -> meeting(find(applicationId)));
    }

    /** For what goes with the room (BE-NOTES-01): 404 or 403 for anyone who may not enter it. */
    public Application participant(AuthenticatedUser user, UUID applicationId) {
        Application application = find(applicationId);
        requireParticipant(user, application);
        return application;
    }

    /** 409 without a confirmed interview held in the app. */
    public boolean isOpen(Application application) {
        return rooms.isOpen(meeting(application));
    }

    private Application find(UUID applicationId) {
        return applications.findById(applicationId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Candidature introuvable"));
    }

    /** @return the company of the recruiter, null for the candidate */
    private CompanySummary requireParticipant(AuthenticatedUser user, Application application) {
        if ("CANDIDATE".equals(user.role())) {
            if (!application.getCandidateId().equals(user.id())) {
                throw new ApiException(HttpStatus.FORBIDDEN, "Cette candidature ne vous appartient pas");
            }
            return null;
        }
        return companies.findByMember(user.id()).filter(company -> company.id().equals(application.getCompanyId()))
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Cette offre n'appartient pas à votre entreprise"));
    }

    private static Meeting meeting(Application application) {
        Interview interview = application.getInterview();
        if (application.getStatus() != ApplicationStatus.INTERVIEW || interview == null || !interview.confirmed()) {
            throw new ApiException(HttpStatus.CONFLICT, "Aucun entretien confirmé pour cette candidature");
        }
        if (!interview.heldInApp()) {
            throw new ApiException(HttpStatus.CONFLICT, "Cet entretien ne se déroule pas dans SmartRecruit");
        }
        return new Meeting(application.getId(), interview.getScheduledAt(), interview.minutes(), "/interviews/" + application.getId());
    }

    private String candidateName(UUID candidateId) {
        return orNull(() -> candidateNames.find(candidateId).map(name -> (name.firstName() + " " + name.lastName()).strip())
                .orElse(null));
    }

    /** Titles and names are a comfort: the call goes on without them when their service is down. */
    private static String orNull(Supplier<String> lookup) {
        try {
            return lookup.get();
        } catch (ApiException e) {
            return null;
        }
    }

    private List<UUID> otherSide(Application application, boolean candidateArrived) {
        if (!candidateArrived) {
            return List.of(application.getCandidateId());
        }
        if (application.getInterview().getProposedBy() != null) {
            return List.of(application.getInterview().getProposedBy());
        }
        try {
            return companies.members(application.getCompanyId());
        } catch (ApiException e) {
            return List.of();
        }
    }
}
