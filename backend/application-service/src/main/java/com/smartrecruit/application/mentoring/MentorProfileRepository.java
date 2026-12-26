package com.smartrecruit.application.mentoring;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface MentorProfileRepository extends JpaRepository<MentorProfile, UUID> {

    List<MentorProfile> findTop200ByActiveTrueOrderByCreatedAtDesc();
}
