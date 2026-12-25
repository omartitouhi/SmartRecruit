package com.smartrecruit.job.site;

import com.smartrecruit.job.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.job.dto.JobResponse;
import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.WorkMode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import static com.smartrecruit.job.site.PublishedOffer.escape;

/**
 * BE-JOB-25: the parts of an offer page that nginx writes in the HTML itself (frontend/nginx.conf), for the readers that do
 * not run JavaScript, and the {@code JobPosting} markup of Google's job search
 * (https://developers.google.com/search/docs/appearance/structured-data/job-posting).
 */
@Component
@RequiredArgsConstructor
public class OfferPage {

    private static final String OFFLINE = "<title>Offre introuvable · SmartRecruit</title>\n<meta name=\"robots\" content=\"noindex\">\n";
    private static final int DESCRIPTION_MAX = 200;
    /** No value for an apprenticeship, partly at school: OTHER. */
    private static final Map<ContractType, String> EMPLOYMENT_TYPES = Map.of(ContractType.CDI, "FULL_TIME", ContractType.CDD, "TEMPORARY",
            ContractType.STAGE, "INTERN", ContractType.ALTERNANCE, "OTHER", ContractType.FREELANCE, "CONTRACTOR");

    private final PublishedOffers offers;
    private final SiteProperties site;
    private final ObjectMapper mapper;

    /** An offer that is not online is kept out of the search engines and has no markup: Google then removes it. */
    public String head(UUID id) {
        return offers.find(id).map(this::head).orElse(OFFLINE);
    }

    private String head(PublishedOffer offer) {
        JobResponse job = offer.job();
        String employer = offer.company() == null ? "" : " · " + offer.company().name();
        String title = escape(job.getTitle() + employer + " · " + job.getLocation());
        String text = job.getMissions().strip().replaceAll("\\s+", " ");
        String description = escape(offer.contract() + " · " + (text.length() <= DESCRIPTION_MAX ? text
                : text.substring(0, DESCRIPTION_MAX - 1).strip() + "…"));
        String url = escape(site.link(offer.path()));
        String image = job.getCoverUrl() != null ? site.link(job.getCoverUrl()) : offer.company() == null ? null : offer.company().logoUrl();
        return """
                <title>%1$s</title>
                <meta name="description" content="%2$s">
                <link rel="canonical" href="%3$s">
                <meta property="og:type" content="website">
                <meta property="og:site_name" content="SmartRecruit">
                <meta property="og:title" content="%1$s">
                <meta property="og:description" content="%2$s">
                <meta property="og:url" content="%3$s">
                """.formatted(title, description, url)
                + (image == null ? "" : "<meta property=\"og:image\" content=\"" + escape(image) + "\">\n")
                // Without the name of the employer the markup would be invalid: better none until user-service answers.
                + (offer.company() == null ? "" : "<script type=\"application/ld+json\">" + json(jobPosting(offer)) + "</script>\n");
    }

    /** Text of the offer, shown while or when the application cannot run. */
    public String content(UUID id) {
        return offers.find(id).map(offer -> "<h1>" + escape(offer.job().getTitle()) + "</h1><p>"
                + (offer.company() == null ? "" : escape(offer.company().name()) + " · ") + escape(offer.job().getLocation()) + "</p>"
                + offer.descriptionHtml()).orElse("");
    }

    private Map<String, Object> jobPosting(PublishedOffer offer) {
        JobResponse job = offer.job();
        CompanySummary company = offer.company();
        JobPlace place = JobPlace.of(job.getLocation(), site.defaultCountry());
        Map<String, Object> posting = typed("JobPosting");
        posting.put("@context", "https://schema.org");
        posting.put("title", job.getTitle());
        posting.put("description", offer.descriptionHtml());
        posting.put("identifier", with(typed("PropertyValue"), "name", company.name(), "value", job.getId().toString()));
        posting.put("datePosted", job.getPublishedAt().toString());
        if (job.getApplicationDeadline() != null) {
            posting.put("validThrough", job.getApplicationDeadline() + "T23:59:59Z");
        }
        posting.put("employmentType", EMPLOYMENT_TYPES.get(job.getContractType()));
        posting.put("hiringOrganization", with(typed("Organization"), "name", company.name(), "sameAs", company.website(), "logo", company.logoUrl()));
        posting.put("jobLocation", with(typed("Place"), "address", with(typed("PostalAddress"), "streetAddress", place.street(),
                "addressLocality", place.city(), "addressCountry", place.country())));
        if (job.getWorkMode() == WorkMode.REMOTE) {
            posting.put("jobLocationType", "TELECOMMUTE");
            posting.put("applicantLocationRequirements", with(typed("Country"), "name", place.country()));
        }
        if (job.getSalaryMin() != null || job.getSalaryMax() != null) {
            Map<String, Object> value = with(typed("QuantitativeValue"), "minValue", job.getSalaryMin(), "maxValue", job.getSalaryMax());
            posting.put("baseSalary", with(typed("MonetaryAmount"), "currency", "TND", "value", with(value, "unitText", "MONTH")));
        }
        posting.put("totalJobOpenings", job.getPositions());
        posting.put("directApply", true);
        posting.put("url", site.link(offer.path()));
        return posting;
    }

    private static Map<String, Object> typed(String type) {
        Map<String, Object> node = new LinkedHashMap<>();
        node.put("@type", type);
        return node;
    }

    /** Adds the given names and values, without the null ones. */
    private static Map<String, Object> with(Map<String, Object> node, Object... namesAndValues) {
        for (int i = 0; i + 1 < namesAndValues.length; i += 2) {
            if (namesAndValues[i + 1] != null) {
                node.put((String) namesAndValues[i], namesAndValues[i + 1]);
            }
        }
        return node;
    }

    /** No {@code <} left: the text of an offer cannot close the script element. */
    private String json(Object value) {
        return mapper.writeValueAsString(value).replace("<", "\\u003c");
    }
}
