package com.smartrecruit.application.aiinterview;

import com.smartrecruit.application.calendar.TokenCipher;
import com.smartrecruit.application.exception.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.List;
import java.util.UUID;

/** Encrypted storage of the voice of the candidates (BE-AIINT-03), with the key of the hiring documents. */
@Component
class AiInterviewRecordings {

    /** Two minutes and a half of compressed speech take about 600 kB. */
    static final int MAX_BYTES = 3 * 1024 * 1024;

    record Sound(String contentType, byte[] content) {
    }

    private final AiInterviewRecordingRepository recordings;
    private final TokenCipher cipher;
    private final Clock clock;

    AiInterviewRecordings(AiInterviewRecordingRepository recordings, Clock clock, @Value("${hiring-documents.encryption-key}") String key) {
        this.recordings = recordings;
        this.clock = clock;
        this.cipher = new TokenCipher(key);
    }

    void store(UUID id, UUID applicationId, Sound sound) {
        recordings.save(new AiInterviewRecording(id, applicationId, sound.contentType(), cipher.encryptBytes(sound.content()), clock.instant()));
    }

    Sound read(UUID id) {
        return recordings.findById(id).map(found -> new Sound(found.getContentType(), cipher.decryptBytes(found.getContent())))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Enregistrement introuvable"));
    }

    void delete(UUID applicationId) {
        recordings.deleteByApplicationIds(List.of(applicationId));
    }

    /** WebM, Ogg or MP4, what the browsers record, found from the content itself; 400 otherwise, 413 when too large. */
    static Sound accept(byte[] content) {
        if (content.length > MAX_BYTES) {
            throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "L'enregistrement dépasse 3 Mo");
        }
        String head = new String(content, 0, Math.min(content.length, 12), StandardCharsets.ISO_8859_1);
        String type = head.startsWith("\u001aE\u00df\u00a3") ? "audio/webm" : head.startsWith("OggS") ? "audio/ogg"
                : head.startsWith("ftyp", 4) ? "audio/mp4" : null;
        if (type == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Enregistrement illisible");
        }
        return new Sound(type, content);
    }
}
