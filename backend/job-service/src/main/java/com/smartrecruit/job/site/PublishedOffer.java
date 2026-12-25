package com.smartrecruit.job.site;

import com.smartrecruit.job.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.job.dto.JobLanguageResponse;
import com.smartrecruit.job.dto.JobResponse;
import com.smartrecruit.job.dto.JobSkillResponse;
import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.JobSections;
import com.smartrecruit.job.model.WorkMode;
import org.springframework.web.util.HtmlUtils;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * An offer online with its company, as described outside the application.
 *
 * @param company null when user-service does not answer
 */
record PublishedOffer(JobResponse job, CompanySummary company) {

    private static final Map<ContractType, String> CONTRACTS = Map.of(ContractType.CDI, "CDI", ContractType.CDD, "CDD",
            ContractType.STAGE, "Stage", ContractType.ALTERNANCE, "Alternance", ContractType.FREELANCE, "Freelance");
    private static final Map<WorkMode, String> WORK_MODES = Map.of(WorkMode.ON_SITE, "Sur site", WorkMode.HYBRID, "Hybride",
            WorkMode.REMOTE, "Télétravail complet");

    String path() {
        return "/jobs/" + job.getId();
    }

    String contract() {
        return CONTRACTS.get(job.getContractType());
    }

    /** The whole offer in simple HTML: the sections, then what the page shows beside them. */
    String descriptionHtml() {
        StringBuilder html = new StringBuilder();
        section(html, JobSections.MISSIONS_TITLE, job.getMissions());
        section(html, JobSections.PROFILE_TITLE, job.getProfile());
        section(html, JobSections.OFFER_TITLE, job.getOffer());
        list(html, "Compétences", job.getRequiredSkills().stream().map(JobSkillResponse::name).toList());
        list(html, "Langues", job.getRequiredLanguages().stream().map(JobLanguageResponse::language).toList());
        list(html, "Avantages", job.getBenefits());
        html.append("<p>Contrat : ").append(contract()).append("<br>Mode de travail : ").append(WORK_MODES.get(job.getWorkMode())).append("</p>");
        return html.toString();
    }

    private static void section(StringBuilder html, String title, String text) {
        if (text == null || text.isBlank()) {
            return;
        }
        html.append("<h2>").append(title).append("</h2>");
        for (String paragraph : text.strip().split("\\R\\s*\\R")) {
            html.append("<p>").append(escape(paragraph.strip()).replaceAll("\\R", "<br>")).append("</p>");
        }
    }

    private static void list(StringBuilder html, String title, List<String> items) {
        if (!items.isEmpty()) {
            html.append("<h2>").append(title).append("</h2>").append(items.stream()
                    .map(item -> "<li>" + escape(item) + "</li>").collect(Collectors.joining("", "<ul>", "</ul>")));
        }
    }

    static String escape(String text) {
        return HtmlUtils.htmlEscape(text, "UTF-8");
    }
}
