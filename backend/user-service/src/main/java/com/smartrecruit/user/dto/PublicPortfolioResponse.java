package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.CandidateLanguage;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.CandidateSkill;
import com.smartrecruit.user.model.Education;
import com.smartrecruit.user.model.Experience;
import com.smartrecruit.user.model.Portfolio;
import com.smartrecruit.user.model.Portfolio.Section;

import java.util.List;
import java.util.function.Supplier;

/** What a visitor reads on {@code /p/{slug}} (BE-USER-07): a section that is not shared is null. No id, email nor phone. */
public record PublicPortfolioResponse(String slug, String firstName, String lastName, String headline, String location, String about,
                                      List<String> skills, List<Experience> experiences, List<Education> education,
                                      List<CandidateLanguage> languages, List<CertificationResponse> certifications,
                                      String githubUrl, String linkedinUrl, String websiteUrl,
                                      List<PortfolioDto.ProjectDto> projects) {

    public static PublicPortfolioResponse of(Portfolio portfolio, CandidateProfile profile) {
        PortfolioDto dto = PortfolioDto.from(portfolio);
        return new PublicPortfolioResponse(dto.slug(), profile.getFirstName(), profile.getLastName(), profile.getHeadline(),
                shared(dto, Section.LOCATION, profile::getLocation),
                shared(dto, Section.ABOUT, profile::getAbout),
                shared(dto, Section.SKILLS, () -> profile.getSkills().stream().map(CandidateSkill::getName).toList()),
                shared(dto, Section.EXPERIENCES, () -> List.copyOf(profile.getExperiences())),
                shared(dto, Section.EDUCATION, () -> List.copyOf(profile.getEducation())),
                shared(dto, Section.LANGUAGES, () -> List.copyOf(profile.getLanguages())),
                shared(dto, Section.CERTIFICATIONS, () -> profile.getCertifications().stream().map(CertificationResponse::from).toList()),
                dto.githubUrl(), dto.linkedinUrl(), dto.websiteUrl(), dto.projects());
    }

    private static <T> T shared(PortfolioDto portfolio, Section section, Supplier<T> value) {
        return portfolio.sections().contains(section) ? value.get() : null;
    }
}
