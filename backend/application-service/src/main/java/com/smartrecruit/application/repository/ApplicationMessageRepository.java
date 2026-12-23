package com.smartrecruit.application.repository;

import com.smartrecruit.application.model.ApplicationMessage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

/** Messages of the applications (BE-MSG-01). */
public interface ApplicationMessageRepository extends JpaRepository<ApplicationMessage, UUID> {

    List<ApplicationMessage> findByApplicationIdOrderBySentAtAsc(UUID applicationId);

    List<ApplicationMessage> findByApplicationIdInOrderBySentAtAsc(Collection<UUID> applicationIds);

    @Modifying
    @Query("delete from ApplicationMessage m where m.applicationId in :applicationIds")
    int deleteByApplicationIds(Collection<UUID> applicationIds);
}
