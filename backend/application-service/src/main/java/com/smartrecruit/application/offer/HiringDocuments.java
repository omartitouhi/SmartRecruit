package com.smartrecruit.application.offer;

import com.smartrecruit.application.calendar.TokenCipher;
import com.smartrecruit.application.exception.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.util.HexFormat;
import java.util.UUID;

/** Encrypted storage of the signed letters and of the documents of the new hires (BE-OFFER-03), and of what a candidate sent to other sites (BE-TRACK-09). */
@Component
public class HiringDocuments {

    public record File(String contentType, byte[] content) {

        public String extension() {
            return switch (contentType) {
                case "image/png" -> ".png";
                case "image/jpeg" -> ".jpg";
                default -> ".pdf";
            };
        }
    }

    private final HiringDocumentRepository documents;
    private final TokenCipher cipher;
    private final Clock clock;

    HiringDocuments(HiringDocumentRepository documents, Clock clock, @Value("${hiring-documents.encryption-key}") String key) {
        this.documents = documents;
        this.clock = clock;
        this.cipher = new TokenCipher(key);
    }

    /** Replaces the previous one. */
    public void store(UUID ownerId, UUID candidateId, File file) {
        documents.save(new HiringDocument(ownerId, candidateId, file.contentType(), cipher.encryptBytes(file.content()), clock.instant()));
    }

    public File read(UUID ownerId) {
        return documents.findById(ownerId).map(found -> new File(found.getContentType(), cipher.decryptBytes(found.getContent())))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Document introuvable"));
    }

    public long count(UUID candidateId) {
        return documents.countByCandidateId(candidateId);
    }

    public void delete(UUID ownerId) {
        documents.deleteById(ownerId);
    }

    /** PDF, JPEG or PNG, found from the content itself and never from the announced type; 400 otherwise. */
    public static File accept(byte[] content) {
        String head = new String(content, 0, Math.min(content.length, 8), StandardCharsets.ISO_8859_1);
        String type = head.startsWith("%PDF-") ? "application/pdf" : head.startsWith("\u0089PNG\r\n\u001a\n") ? "image/png"
                : head.startsWith("\u00ff\u00d8\u00ff") ? "image/jpeg" : null;
        if (type == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Envoyez un fichier PDF, JPG ou PNG");
        }
        return new File(type, content);
    }

    static String sha256(byte[] content) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
