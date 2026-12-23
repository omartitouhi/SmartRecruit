package com.smartrecruit.user.service;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Optional;

/** Accepted CV formats (BE-USER-02, BE-CV-03), told from the bytes: a renamed file is refused. */
public enum CvFormat {

    PDF("application/pdf", "pdf"),
    DOCX("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx");

    private static final byte[] PDF_SIGNATURE = "%PDF-".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] ZIP_SIGNATURE = {'P', 'K', 3, 4};
    /** Entry names are never compressed in a zip, and every Word document has this one. */
    private static final byte[] WORD_ENTRY = "word/document.xml".getBytes(StandardCharsets.US_ASCII);

    public final String mediaType;
    public final String extension;

    CvFormat(String mediaType, String extension) {
        this.mediaType = mediaType;
        this.extension = extension;
    }

    public static Optional<CvFormat> of(byte[] content) {
        if (matches(content, 0, PDF_SIGNATURE)) {
            return Optional.of(PDF);
        }
        if (matches(content, 0, ZIP_SIGNATURE)) {
            for (int i = ZIP_SIGNATURE.length; i <= content.length - WORD_ENTRY.length; i++) {
                if (matches(content, i, WORD_ENTRY)) {
                    return Optional.of(DOCX);
                }
            }
        }
        return Optional.empty();
    }

    private static boolean matches(byte[] content, int offset, byte[] expected) {
        return content.length - offset >= expected.length
                && Arrays.equals(content, offset, offset + expected.length, expected, 0, expected.length);
    }
}
