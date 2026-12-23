package com.smartrecruit.user.repository;

import com.smartrecruit.user.model.RecruiterSettings;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface RecruiterSettingsRepository extends JpaRepository<RecruiterSettings, UUID> {
}
