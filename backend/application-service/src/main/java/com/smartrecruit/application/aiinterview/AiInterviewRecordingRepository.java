package com.smartrecruit.application.aiinterview;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.UUID;

public interface AiInterviewRecordingRepository extends JpaRepository<AiInterviewRecording, UUID> {

    @Modifying
    @Query("delete from AiInterviewRecording r where r.applicationId in :applicationIds")
    int deleteByApplicationIds(Collection<UUID> applicationIds);
}
