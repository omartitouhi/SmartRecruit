package com.smartrecruit.user.exception;

import com.smartrecruit.user.dto.ApiError;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;

import static org.assertj.core.api.Assertions.assertThat;

/** Uploads refused by Tomcat before they reach a controller, which MockMvc does not reproduce. */
class GlobalExceptionHandlerTest {

    private static final String CV = "/api/v1/users/candidates/me/cv";
    private static final String CANDIDATE_PHOTO = "/api/v1/users/candidates/me/photo";
    private static final String COMPANY_PHOTOS = "/api/v1/users/companies/1/photos";

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    private static void check(ResponseEntity<ApiError> answer, int status, String message, String path) {
        assertThat(answer.getStatusCode().value()).isEqualTo(status);
        assertThat(answer.getBody().status()).isEqualTo(status);
        assertThat(answer.getBody().message()).isEqualTo(message);
        assertThat(answer.getBody().path()).isEqualTo(path);
    }

    @Test
    void anOversizedUploadGetsTheLimitOfItsKindOfFile() {
        var tooLarge = new MaxUploadSizeExceededException(1);
        check(handler.handleTooLarge(tooLarge, new MockHttpServletRequest("POST", CV)), 400,
                "Le CV dépasse la taille maximale de 5 Mo", CV);
        for (String path : new String[]{CANDIDATE_PHOTO, COMPANY_PHOTOS}) {
            check(handler.handleTooLarge(tooLarge, new MockHttpServletRequest("POST", path)), 413,
                    "La photo dépasse la taille maximale de 2 Mo", path);
        }
    }

    @Test
    void aBrokenMultipartBodyIsExplained() {
        var broken = new MultipartException("no boundary");
        check(handler.handleMultipart(broken, new MockHttpServletRequest("POST", CV)), 400,
                "Requête multipart invalide : envoyez le CV dans le champ 'file'", CV);
        for (String path : new String[]{CANDIDATE_PHOTO, COMPANY_PHOTOS}) {
            check(handler.handleMultipart(broken, new MockHttpServletRequest("POST", path)), 400,
                    "Requête multipart invalide : envoyez l'image dans le champ 'file'", path);
        }
    }
}
