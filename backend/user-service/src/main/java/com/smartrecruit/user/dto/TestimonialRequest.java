package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.CompanyTestimonial;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Testimonial of an employee (BE-COMP-15). */
public record TestimonialRequest(
        @NotBlank(message = "Le nom est obligatoire")
        @Size(max = 100, message = "Le nom ne doit pas dépasser 100 caractères")
        String name,

        @NotBlank(message = "Le poste est obligatoire")
        @Size(max = 100, message = "Le poste ne doit pas dépasser 100 caractères")
        String jobTitle,

        @NotBlank(message = "Le témoignage est obligatoire")
        @Size(max = 600, message = "Le témoignage ne doit pas dépasser 600 caractères")
        String text) {

    public CompanyTestimonial toModel() {
        return new CompanyTestimonial(name.strip(), jobTitle.strip(), text.strip());
    }
}
