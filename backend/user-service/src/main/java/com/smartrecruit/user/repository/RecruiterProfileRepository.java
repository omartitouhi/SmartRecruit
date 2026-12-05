package com.smartrecruit.user.repository;

import com.smartrecruit.user.model.RecruiterProfile;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface RecruiterProfileRepository extends JpaRepository<RecruiterProfile, UUID> {
}
