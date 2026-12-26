package com.smartrecruit.dashboard.control;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface AnnouncementRepository extends JpaRepository<Announcement, UUID> {

    @Query("select a from Announcement a where a.startsAt <= :now and (a.endsAt is null or a.endsAt > :now) order by a.startsAt desc")
    List<Announcement> current(Instant now);
}
