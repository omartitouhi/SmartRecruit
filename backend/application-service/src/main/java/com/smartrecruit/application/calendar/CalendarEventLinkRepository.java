package com.smartrecruit.application.calendar;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CalendarEventLinkRepository extends JpaRepository<CalendarEventLink, UUID> {

    List<CalendarEventLink> findByApplicationId(UUID applicationId);

    Optional<CalendarEventLink> findByApplicationIdAndUserIdAndProvider(UUID applicationId, UUID userId,
                                                                        CalendarProvider provider);

    @Transactional
    void deleteByApplicationId(UUID applicationId);

    @Transactional
    void deleteByUserIdAndProvider(UUID userId, CalendarProvider provider);
}
