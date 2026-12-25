package com.smartrecruit.application.aiinterview;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface AiInterviewSetupRepository extends JpaRepository<AiInterviewSetup, UUID> {
}
