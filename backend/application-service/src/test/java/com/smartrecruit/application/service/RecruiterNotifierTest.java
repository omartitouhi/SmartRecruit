package com.smartrecruit.application.service;

import com.smartrecruit.application.client.AccountDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient.JobSummary;
import com.smartrecruit.application.client.RecruiterSettingsClient;
import com.smartrecruit.application.client.RecruiterSettingsClient.RecruiterSettings;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.mail.EmailSender;
import com.smartrecruit.application.mail.MailDeliveryProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** BE-COMP-10. */
class RecruiterNotifierTest {

    private static final String TYPE = "APPLICATION_RECEIVED";

    private final NotificationService notifications = mock(NotificationService.class);
    private final RecruiterSettingsClient settings = mock(RecruiterSettingsClient.class);
    private final AccountDirectoryClient accounts = mock(AccountDirectoryClient.class);
    private final CompanyDirectoryClient companies = mock(CompanyDirectoryClient.class);
    private final EmailSender emails = mock(EmailSender.class);
    private final RecruiterNotifier notifier = new RecruiterNotifier(notifications, settings, accounts, companies, emails,
            new MailDeliveryProperties(true, null, "http://app.test"));

    private final UUID lea = UUID.randomUUID();
    private final UUID tom = UUID.randomUUID();
    private final UUID company = UUID.randomUUID();

    @BeforeEach
    void everythingOn() {
        when(settings.of(any())).thenReturn(chosen(null, null, null));
        when(accounts.activeEmail(lea)).thenReturn(Optional.of("lea@acme.test"));
        when(accounts.activeEmail(tom)).thenReturn(Optional.of("tom@acme.test"));
        when(companies.members(company)).thenReturn(List.of(lea, tom));
    }

    private static RecruiterSettings chosen(Set<String> mutedInApp, Set<String> mutedEmail, String zone) {
        return new RecruiterSettings(null, List.of(), mutedInApp, mutedEmail, zone);
    }

    private JobSummary job(UUID contact) {
        return new JobSummary(UUID.randomUUID(), company, "Dev Java", "PUBLISHED", null, null, false, contact, null);
    }

    @Test
    void onlyTheContactOfTheOfferIsTold() {
        JobSummary job = job(tom);
        notifier.applicationReceived(job);

        verify(notifications).notify(tom, TYPE, "Nouvelle candidature pour « Dev Java »", "/recruiter/jobs/" + job.id() + "/candidates");
        verify(notifications, never()).notify(eq(lea), any(), any(), any());
        verify(emails).send(eq("tom@acme.test"), eq("Nouvelle candidature pour « Dev Java »"),
                argThat(body -> body.contains("http://app.test/recruiter/jobs/" + job.id() + "/candidates")));
    }

    @Test
    void withoutContactTheWholeCompanyIsTold() {
        notifier.applicationReceived(job(null));

        verify(notifications).notify(eq(lea), any(), any(), any());
        verify(notifications).notify(eq(tom), any(), any(), any());
    }

    @Test
    void anUnavailableUserServiceIsOnlyLogged() {
        when(companies.members(company)).thenThrow(new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "user-service indisponible"));

        notifier.applicationReceived(job(null));

        verifyNoInteractions(notifications, emails);
    }

    @Test
    void eachRecruiterKeepsTheirChannels() {
        when(settings.of(lea)).thenReturn(chosen(Set.of(TYPE), Set.of(), null));
        when(settings.of(tom)).thenReturn(chosen(Set.of(), Set.of(TYPE), null));

        notifier.notify(List.of(lea, tom), TYPE, "Bonjour", null);

        verify(notifications, never()).notify(eq(lea), any(), any(), any());
        verify(notifications).notify(tom, TYPE, "Bonjour", null);
        verify(emails).send(eq("lea@acme.test"), eq("Bonjour"), argThat(body -> body.contains("http://app.test/\n")));
        verify(emails, never()).send(eq("tom@acme.test"), any(), any());
    }

    @Test
    void anEmailThatCannotBeFoundDoesNotStopTheOthers() {
        when(accounts.activeEmail(lea)).thenThrow(new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "auth-service indisponible"));

        notifier.notify(List.of(lea, tom), TYPE, "Bonjour", "/x");

        verify(emails).send(eq("tom@acme.test"), any(), any());
    }

    @Test
    void anUnknownTimeZoneFallsBackToParis() {
        assertThat(chosen(null, null, "Africa/Tunis").zone()).isEqualTo(ZoneId.of("Africa/Tunis"));
        assertThat(chosen(null, null, "Mars/Base").zone()).isEqualTo(ZoneId.of("Europe/Paris"));
        assertThat(chosen(null, null, null).zone()).isEqualTo(ZoneId.of("Europe/Paris"));
    }
}
