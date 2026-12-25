package com.smartrecruit.application.room;

import com.smartrecruit.application.client.CodeRunnerClient;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.room.RoomDtos.RunRequest;
import com.smartrecruit.application.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClientException;

import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** Runs the shared editor of a call (BE-CODE-04), for someone in the room, one run at a time per room. */
@Slf4j
@Service
@RequiredArgsConstructor
public class RoomCodeService {

    private final InterviewRoomService rooms;
    private final CodeRunnerClient runner;

    private final Set<UUID> running = ConcurrentHashMap.newKeySet();

    /** No transaction: a run may take several seconds. */
    public CodeRunnerClient.Result run(AuthenticatedUser user, UUID applicationId, UUID peerId, RunRequest request) {
        rooms.requirePeer(user, applicationId, peerId);
        if (!running.add(applicationId)) {
            throw new ApiException(HttpStatus.CONFLICT, "Attendez la fin de l'exécution en cours");
        }
        try {
            return runner.run(request.language(), request.code(), request.input() == null ? "" : request.input());
        } catch (RestClientException e) {
            log.warn("code-runner unavailable: {}", e.getMessage());
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "L'exécution du code est momentanément indisponible. Réessayez dans un instant.");
        } finally {
            running.remove(applicationId);
        }
    }
}
