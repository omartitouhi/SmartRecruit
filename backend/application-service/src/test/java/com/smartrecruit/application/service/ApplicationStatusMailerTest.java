package com.smartrecruit.application.service;

import com.smartrecruit.application.fairness.HumanReview.Outcome;
import com.smartrecruit.application.mail.MailDeliveryProperties;
import com.smartrecruit.application.model.ApplicationStatus;
import org.junit.jupiter.api.Test;

import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-NOTIF-02: French wording of the status-change email. */
class ApplicationStatusMailerTest {

    private final ApplicationStatusMailer mailer = new ApplicationStatusMailer(null, null, null,
            new MailDeliveryProperties(true, null, "https://app.test/"), null);

    @Test
    void everyStatusHasAFrenchLabel() {
        assertThat(Arrays.stream(ApplicationStatus.values()).map(ApplicationStatusMailer::label))
                .containsExactly("reçue", "en cours d'étude", "retenue pour un entretien", "acceptée", "non retenue", "retirée");
        assertThat(ApplicationStatusMailer.subject(ApplicationStatus.ACCEPTED)).isEqualTo("Votre candidature SmartRecruit : acceptée");
    }

    @Test
    void bodyNamesTheOfferQuotesTheMessageAndLinksToTheApplications() {
        String body = mailer.body("Data Engineer", ApplicationStatus.INTERVIEW, null, "  Entretien mardi à 10 h  ");

        assertThat(body).contains("l'offre « Data Engineer »", "retenue pour un entretien",
                "Message du recruteur :\nEntretien mardi à 10 h\n", "https://app.test/candidate/applications");
        assertThat(mailer.body(null, ApplicationStatus.REJECTED, null, " ")).contains("une offre").doesNotContain("Message du recruteur");
    }

    @Test
    void interviewConfirmedBodyGivesTheParisTimeAndLinksToTheRanking() {
        java.util.UUID jobId = java.util.UUID.randomUUID();
        java.time.Instant at = java.time.Instant.parse("2027-03-04T09:30:00Z");

        assertThat(mailer.interviewConfirmedBody("Data Engineer", jobId, at, java.time.ZoneId.of("Europe/Paris"))).contains("l'offre « Data Engineer »",
                "jeudi 4 mars 2027 à 10:30 (heure de Paris)", "https://app.test/recruiter/jobs/" + jobId + "/candidates");
        assertThat(mailer.interviewConfirmedBody(null, jobId, at, java.time.ZoneId.of("Europe/Paris"))).contains("une offre");
    }

    @Test
    void humanReviewBodySaysWhatChangesAndWhy() {
        assertThat(mailer.humanReviewBody("Data Engineer", Outcome.REOPENED, "Votre dossier mérite un entretien"))
                .contains("l'offre « Data Engineer » : elle est de nouveau à l'étude", "Votre dossier mérite un entretien",
                        "https://app.test/candidate/applications");
        assertThat(mailer.humanReviewBody(null, Outcome.CONFIRMED, "Vu")).contains("une offre : rien ne change");
        assertThat(mailer.humanReviewBody(null, Outcome.SCORE_SET_ASIDE, "Vu")).contains("votre score ne sera plus pris en compte");
    }
}
