package com.smartrecruit.application.offer;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface OnboardingTemplateRepository extends JpaRepository<OnboardingTemplate, UUID> {
}
