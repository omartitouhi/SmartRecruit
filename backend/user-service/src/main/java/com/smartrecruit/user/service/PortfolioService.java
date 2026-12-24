package com.smartrecruit.user.service;

import com.smartrecruit.user.dto.Labels;
import com.smartrecruit.user.dto.PortfolioDto;
import com.smartrecruit.user.dto.PublicPortfolioResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.Portfolio;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.PortfolioRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.text.Normalizer;
import java.time.Clock;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/** BE-USER-07: projects, links and public page of a candidate. */
@Service
@RequiredArgsConstructor
public class PortfolioService {

    private final PortfolioRepository portfolios;
    private final CandidateProfileRepository profiles;
    private final Clock clock;

    /** An unpublished draft with a suggested address until the first save. */
    @Transactional(readOnly = true)
    public PortfolioDto get(UUID candidateId) {
        return portfolios.findById(candidateId).map(PortfolioDto::from)
                .orElseGet(() -> new PortfolioDto(suggestedSlug(profile(candidateId)), false, null, null, null, List.of(),
                        List.of(Portfolio.Section.ABOUT, Portfolio.Section.SKILLS)));
    }

    /** 409 when another candidate already uses the address. */
    @Transactional
    public PortfolioDto save(UUID candidateId, PortfolioDto body) {
        profile(candidateId);
        portfolios.findBySlug(body.slug()).filter(other -> !other.getId().equals(candidateId)).ifPresent(other -> {
            throw taken();
        });
        Portfolio portfolio = portfolios.findById(candidateId).orElseGet(() -> Portfolio.builder().id(candidateId).build());
        portfolio.setSlug(body.slug());
        portfolio.setPublished(body.published());
        portfolio.setGithubUrl(blankToNull(body.githubUrl()));
        portfolio.setLinkedinUrl(blankToNull(body.linkedinUrl()));
        portfolio.setWebsiteUrl(blankToNull(body.websiteUrl()));
        portfolio.setProjects(body.projects() == null ? List.of() : body.projects().stream()
                .map(p -> new Portfolio.Project(p.title().strip(), blankToNull(p.description()), blankToNull(p.url()),
                        p.technologies() == null ? List.of() : Labels.clean(p.technologies()))).toList());
        portfolio.setSections(body.sections() == null ? List.of() : body.sections().stream().distinct().toList());
        portfolio.setUpdatedAt(clock.instant());
        try {
            return PortfolioDto.from(portfolios.saveAndFlush(portfolio));
        } catch (DataIntegrityViolationException e) {
            throw taken();
        }
    }

    /** 404 for an unknown address and for an unpublished portfolio alike. */
    @Transactional(readOnly = true)
    public PublicPortfolioResponse publicPage(String slug) {
        return portfolios.findBySlugAndPublishedTrue(slug)
                .flatMap(portfolio -> profiles.findById(portfolio.getId()).map(profile -> PublicPortfolioResponse.of(portfolio, profile)))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Portfolio introuvable"));
    }

    private CandidateProfile profile(UUID candidateId) {
        return profiles.findById(candidateId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Créez d'abord votre profil"));
    }

    private static String suggestedSlug(CandidateProfile profile) {
        String name = Normalizer.normalize(profile.getFirstName() + "-" + profile.getLastName(), Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-");
        String slug = (name.length() > 30 ? name.substring(0, 30) : name) + "-" + profile.getId().toString().substring(0, 4);
        return slug.replaceAll("-+", "-").replaceAll("^-", "");
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private static ApiException taken() {
        return new ApiException(HttpStatus.CONFLICT, "Cette adresse est déjà prise, choisissez-en une autre");
    }
}
