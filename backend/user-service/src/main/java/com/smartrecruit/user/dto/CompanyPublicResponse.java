package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.model.CompanyTestimonial;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Company as seen by anybody, visitors included (BE-JOB-08): {@link CompanyResponse} without the member list.
 * Lists and social links are never null.
 */
public record CompanyPublicResponse(UUID id, String name, String sector, String description, String logoUrl,
                                    String bannerUrl, List<String> benefits, String tagline, String brandColor,
                                    String size, Integer foundedYear, String website, Map<String, String> socialLinks,
                                    List<CompanySiteResponse> sites, List<CompanyPhotoResponse> photos, String videoUrl,
                                    List<String> values, List<CompanyTestimonial> testimonials,
                                    List<String> technologies, String slug) {

    public static CompanyPublicResponse from(Company company) {
        return new CompanyPublicResponse(company.getId(), company.getName(), company.getSector(),
                company.getDescription(), company.getLogoUrl(), company.getBannerUrl(),
                List.copyOf(company.getBenefits()), company.getTagline(), company.getBrandColor(), company.getSize(),
                company.getFoundedYear(), company.getWebsite(), Map.copyOf(company.getSocialLinks()),
                company.getSites().stream().map(CompanySiteResponse::from).toList(), CompanyPhotoResponse.of(company),
                company.getVideoUrl(), List.copyOf(company.getCoreValues()), List.copyOf(company.getTestimonials()),
                List.copyOf(company.getTechnologies()), company.getSlug());
    }
}
