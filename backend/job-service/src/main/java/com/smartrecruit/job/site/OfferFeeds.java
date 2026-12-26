package com.smartrecruit.job.site;

import com.smartrecruit.job.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.job.dto.JobResponse;
import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.WorkMode;
import com.smartrecruit.job.repository.JobRepository;
import com.smartrecruit.job.repository.JobRepository.PublishedPage;
import com.smartrecruit.job.model.JobStatus;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Component;

import javax.xml.stream.XMLOutputFactory;
import javax.xml.stream.XMLStreamException;
import javax.xml.stream.XMLStreamWriter;
import java.io.StringWriter;
import java.time.Clock;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

/** BE-JOB-25: the sitemap of the public pages, and the offers in the XML format most job boards import (Indeed's). */
@Component
@RequiredArgsConstructor
public class OfferFeeds {

    /** Limit of the sitemap protocol; the newest offers are listed first. */
    private static final int SITEMAP_MAX = 50_000;
    private static final int COMPANIES_AT_ONCE = 100;
    private static final Map<ContractType, String> JOB_TYPES = Map.of(ContractType.CDI, "fulltime", ContractType.CDD, "temporary",
            ContractType.STAGE, "internship", ContractType.ALTERNANCE, "apprenticeship", ContractType.FREELANCE, "contract");

    private interface Content {
        void writeTo(XMLStreamWriter xml) throws XMLStreamException;
    }

    private final PublishedOffers offers;
    private final JobRepository jobs;
    private final SiteProperties site;
    private final Clock clock;

    public String robots() {
        return """
                User-agent: *
                Disallow: /candidate
                Disallow: /recruiter
                Disallow: /admin
                Disallow: /embed/
                Allow: /

                Sitemap: %s
                """.formatted(site.link("/sitemap.xml"));
    }

    public String sitemap() {
        List<PublishedPage> pages = jobs.findPublishedPages(JobStatus.PUBLISHED, Limit.of(SITEMAP_MAX));
        List<UUID> companyIds = pages.stream().map(PublishedPage::getCompanyId).distinct().toList();
        List<String> places = new ArrayList<>(List.of("/", "/jobs"));
        for (int from = 0; from < companyIds.size(); from += COMPANIES_AT_ONCE) {
            offers.companiesOf(companyIds.subList(from, Math.min(from + COMPANIES_AT_ONCE, companyIds.size()))).values().stream()
                    .filter(company -> company.slug() != null).forEach(company -> places.add("/careers/" + company.slug()));
        }
        return document(xml -> {
            xml.writeStartElement("urlset");
            xml.writeDefaultNamespace("http://www.sitemaps.org/schemas/sitemap/0.9");
            for (String place : places) {
                xml.writeStartElement("url");
                element(xml, "loc", site.link(place));
                xml.writeEndElement();
            }
            for (PublishedPage page : pages.subList(0, Math.min(pages.size(), SITEMAP_MAX - places.size()))) {
                xml.writeStartElement("url");
                element(xml, "loc", site.link("/jobs/" + page.getId()));
                element(xml, "lastmod", page.getUpdatedAt() == null ? null : page.getUpdatedAt().truncatedTo(ChronoUnit.SECONDS).toString());
                xml.writeEndElement();
            }
            xml.writeEndElement();
        });
    }

    /** @param companyId null for the offers of every company */
    public String jobs(UUID companyId) {
        return document(xml -> {
            xml.writeStartElement("source");
            element(xml, "publisher", "SmartRecruit");
            element(xml, "publisherurl", site.publicUrl());
            element(xml, "lastBuildDate", clock.instant().truncatedTo(ChronoUnit.SECONDS).toString());
            offers.forEach(companyId, offer -> {
                try {
                    job(xml, offer);
                } catch (XMLStreamException e) {
                    throw new IllegalStateException(e);
                }
            });
            xml.writeEndElement();
        });
    }

    private void job(XMLStreamWriter xml, PublishedOffer offer) throws XMLStreamException {
        JobResponse job = offer.job();
        CompanySummary company = offer.company();
        JobPlace place = JobPlace.of(job.getLocation(), site.defaultCountry());
        xml.writeStartElement("job");
        element(xml, "title", job.getTitle());
        element(xml, "date", job.getPublishedAt().truncatedTo(ChronoUnit.SECONDS).toString());
        element(xml, "referencenumber", job.getId().toString());
        element(xml, "requisitionid", job.getId().toString());
        element(xml, "url", site.link(offer.path() + "?src=feed"));
        element(xml, "company", company == null ? null : company.name());
        element(xml, "streetaddress", place.street());
        element(xml, "city", place.city());
        element(xml, "country", place.country());
        element(xml, "description", offer.descriptionHtml());
        element(xml, "salary", salary(job));
        element(xml, "jobtype", JOB_TYPES.get(job.getContractType()));
        element(xml, "category", job.getTags().stream().collect(Collectors.joining(", ")));
        element(xml, "expirationdate", job.getApplicationDeadline() == null ? null : job.getApplicationDeadline().toString());
        element(xml, "remotetype", job.getWorkMode() == WorkMode.REMOTE ? "Fully remote" : job.getWorkMode() == WorkMode.HYBRID ? "Hybrid remote" : null);
        xml.writeEndElement();
    }

    private static String salary(JobResponse job) {
        Integer min = job.getSalaryMin();
        Integer max = job.getSalaryMax();
        if (min == null && max == null) {
            return null;
        }
        return (min == null || max == null || min.equals(max) ? String.valueOf(min == null ? max : min) : min + " - " + max) + " TND per month";
    }

    /** Writes nothing for a value that is not known. */
    private static void element(XMLStreamWriter xml, String name, String value) throws XMLStreamException {
        if (value != null && !value.isBlank()) {
            xml.writeStartElement(name);
            xml.writeCharacters(allowed(value));
            xml.writeEndElement();
        }
    }

    /** XML 1.0 has no way to write the other control characters, which a text pasted in an offer may contain. */
    private static String allowed(String text) {
        return text.codePoints().filter(c -> c == '\t' || c == '\n' || c == '\r' || c >= 0x20 && c <= 0xD7FF
                        || c >= 0xE000 && c <= 0xFFFD || c >= 0x10000)
                .collect(StringBuilder::new, StringBuilder::appendCodePoint, StringBuilder::append).toString();
    }

    private static String document(Content content) {
        StringWriter text = new StringWriter();
        try {
            XMLStreamWriter xml = XMLOutputFactory.newFactory().createXMLStreamWriter(text);
            xml.writeStartDocument("UTF-8", "1.0");
            content.writeTo(xml);
            xml.writeEndDocument();
            xml.close();
        } catch (XMLStreamException e) {
            throw new IllegalStateException(e);
        }
        return text.toString();
    }
}
