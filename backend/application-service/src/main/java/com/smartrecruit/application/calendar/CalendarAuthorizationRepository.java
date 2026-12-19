package com.smartrecruit.application.calendar;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

public interface CalendarAuthorizationRepository extends JpaRepository<CalendarAuthorization, String> {

    @Modifying
    @Transactional
    @Query("delete from CalendarAuthorization a where a.expiresAt < :now")
    int deleteExpired(Instant now);
}
