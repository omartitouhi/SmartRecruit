package com.smartrecruit.user.controller;

import com.smartrecruit.user.dto.CompanyPublicResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.mail.MailDeliveryProperties;
import com.smartrecruit.user.service.CompanyService;
import lombok.RequiredArgsConstructor;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.HtmlUtils;

/** Career site of a company, {@code /careers/<slug>} (BE-COMP-17); open to visitors, see SecurityConfig. */
@RestController
@RequestMapping("/api/v1/users/companies/by-slug/{slug}")
@RequiredArgsConstructor
public class CareerSiteController {

    private static final int DESCRIPTION_MAX = 200;

    private final CompanyService companies;
    private final MailDeliveryProperties site;

    @GetMapping
    public CompanyPublicResponse company(@PathVariable String slug) {
        return companies.getBySlug(slug);
    }

    /** What nginx puts in the {@code <head>} of the page, for the readers that do not run JavaScript; always 200. */
    @GetMapping(value = "/head", produces = "text/html;charset=UTF-8")
    public String head(@PathVariable String slug) {
        CompanyPublicResponse company;
        try {
            company = companies.getBySlug(slug);
        } catch (ApiException unknown) {
            return "<title>SmartRecruit</title>\n<meta name=\"robots\" content=\"noindex\">\n";
        }
        String title = "Offres d'emploi et recrutement · " + company.name();
        String about = StringUtils.hasText(company.tagline()) ? company.tagline()
                : StringUtils.hasText(company.description()) ? company.description() : "Toutes les offres de " + company.name();
        String image = StringUtils.hasText(company.bannerUrl()) ? company.bannerUrl() : company.logoUrl();
        return """
                <title>%1$s</title>
                <meta name="description" content="%2$s">
                <link rel="canonical" href="%3$s">
                <meta property="og:type" content="website">
                <meta property="og:site_name" content="%4$s">
                <meta property="og:title" content="%1$s">
                <meta property="og:description" content="%2$s">
                <meta property="og:url" content="%3$s">
                """.formatted(escape(title), escape(shortened(about)), escape(site.link("/careers/" + company.slug())), escape(company.name()))
                + (StringUtils.hasText(image) ? "<meta property=\"og:image\" content=\"" + escape(image) + "\">\n" : "");
    }

    private static String shortened(String text) {
        String line = text.strip().replaceAll("\\s+", " ");
        return line.length() <= DESCRIPTION_MAX ? line : line.substring(0, DESCRIPTION_MAX - 1).strip() + "…";
    }

    private static String escape(String text) {
        return HtmlUtils.htmlEscape(text, "UTF-8");
    }
}
