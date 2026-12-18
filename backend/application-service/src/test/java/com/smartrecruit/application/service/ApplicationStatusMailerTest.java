package com.smartrecruit.application.service;

import com.smartrecruit.application.mail.MailDeliveryProperties;
import com.smartrecruit.application.model.ApplicationStatus;
import org.junit.jupiter.api.Test;

import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-NOTIF-02: French wording of the status-change email. */
class ApplicationStatusMailerTest {

    private final ApplicationStatusMailer mailer = new ApplicationStatusMailer(null, null, null,
            new MailDeliveryProperties(true, null, "https://app.test/"));

    @Test
    void everyStatusHasAFrenchLabel() {
        assertThat(Arrays.stream(ApplicationStatus.values()).map(ApplicationStatusMailer::label))
                .containsExactly("reçue", "en cours d'étude", "retenue pour un entretien", "acceptée", "non retenue", "retirée");
        assertThat(ApplicationStatusMailer.subject(ApplicationStatus.ACCEPTED)).isEqualTo("Votre candidature SmartRecruit : acceptée");
    }

    @Test
    void bodyNamesTheOfferQuotesTheMessageAndLinksToTheApplications() {
        String body = mailer.body("Data Engineer", ApplicationStatus.INTERVIEW, "  Entretien mardi à 10 h  ");

        assertThat(body).contains("l'offre « Data Engineer »", "retenue pour un entretien",
                "Message du recruteur :\nEntretien mardi à 10 h\n", "https://app.test/candidate/applications");
        assertThat(mailer.body(null, ApplicationStatus.REJECTED, " ")).contains("une offre").doesNotContain("Message du recruteur");
    }
}
