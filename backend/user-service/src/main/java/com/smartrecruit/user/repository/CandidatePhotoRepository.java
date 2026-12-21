package com.smartrecruit.user.repository;

import com.smartrecruit.user.model.CandidatePhoto;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface CandidatePhotoRepository extends JpaRepository<CandidatePhoto, UUID> {
}
