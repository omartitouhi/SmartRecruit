package com.smartrecruit.application.calendar;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CalendarConnectionRepository extends JpaRepository<CalendarConnection, UUID> {

    List<CalendarConnection> findByUserId(UUID userId);

    List<CalendarConnection> findByUserIdIn(Collection<UUID> userIds);

    Optional<CalendarConnection> findByUserIdAndProvider(UUID userId, CalendarProvider provider);
}
