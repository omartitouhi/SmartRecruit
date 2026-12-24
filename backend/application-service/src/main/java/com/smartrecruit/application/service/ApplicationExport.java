package com.smartrecruit.application.service;

import com.smartrecruit.application.client.AuditClient;
import com.smartrecruit.application.client.CandidateNamesClient;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Pipeline;
import com.smartrecruit.application.model.PipelineStage;
import com.smartrecruit.application.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** BE-DASH-04: applications of an offer as CSV, best score first, for Excel in French (« ; », UTF-8 with BOM). */
@Service
@RequiredArgsConstructor
public class ApplicationExport {

    private static final Map<ApplicationStatus, String> STATUS = Map.of(
            ApplicationStatus.RECEIVED, "Reçue", ApplicationStatus.IN_REVIEW, "En revue",
            ApplicationStatus.INTERVIEW, "Entretien", ApplicationStatus.ACCEPTED, "Acceptée",
            ApplicationStatus.REJECTED, "Non retenue", ApplicationStatus.WITHDRAWN, "Retirée");

    private final ApplicationService applications;
    private final CandidateNamesClient names;
    private final PipelineService pipelines;
    private final AuditClient audit;

    /** Same access rule as the list: 403 for another company, 404 for an unknown offer. */
    public String csv(AuthenticatedUser user, UUID jobId) {
        List<Application> received = applications.receivedFor(user, jobId);
        StringBuilder csv = new StringBuilder("\uFEFF").append(line("Nom", "Statut", "Score", "Date de candidature", "Étape"));
        if (!received.isEmpty()) {
            appendRows(csv, received, pipelines.of(received.getFirst().getCompanyId(), jobId));
        }
        audit.record(user.id(), "APPLICATIONS_EXPORTED", "JOB", jobId);
        return csv.toString();
    }

    private void appendRows(StringBuilder csv, List<Application> received, Pipeline pipeline) {
        for (int i = 0; i < received.size(); i++) {
            Application application = received.get(i);
            csv.append(line(name(application, i + 1), STATUS.get(application.getStatus()),
                    application.getMatchScore() == null ? "" : String.format(Locale.FRENCH, "%.1f", application.getMatchScore().getScore()),
                    application.getAppliedAt() == null ? "" : LocalDate.ofInstant(application.getAppliedAt(), ZoneOffset.UTC).toString(),
                    pipeline.stageOf(application).map(PipelineStage::name).orElse("")));
        }
    }

    /** Neither the name of a deleted account nor the one anonymous hiring still hides (BE-APP-09). */
    private String name(Application application, int rank) {
        if (application.identityHidden()) {
            return "Candidat n°" + rank;
        }
        return names.find(application.getCandidateId()).map(name -> name.firstName() + " " + name.lastName())
                .orElse("Compte supprimé");
    }

    private static String line(String... cells) {
        return Stream.of(cells).map(ApplicationExport::cell).collect(Collectors.joining(";", "", "\r\n"));
    }

    /** Quotes what CSV requires, and neutralizes a text a spreadsheet would run as a formula. */
    static String cell(String value) {
        String safe = value.isEmpty() || "=+-@\t\r".indexOf(value.charAt(0)) < 0 ? value : "'" + value;
        return safe.matches("(?s).*[\";\r\n].*") ? '"' + safe.replace("\"", "\"\"") + '"' : safe;
    }
}
