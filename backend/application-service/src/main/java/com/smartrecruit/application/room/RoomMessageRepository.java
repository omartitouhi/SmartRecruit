package com.smartrecruit.application.room;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface RoomMessageRepository extends JpaRepository<RoomMessage, Long> {

    List<RoomMessage> findByToPeerOrderByIdAsc(UUID toPeer);

    List<RoomMessage> findByApplicationIdAndToPeerIsNullOrderByIdAsc(UUID applicationId);

    long countByApplicationIdAndToPeerIsNull(UUID applicationId);

    @Modifying
    @Query("delete from RoomMessage m where m.toPeer = :peerId and m.id in :ids")
    int deleteReceived(UUID peerId, Collection<Long> ids);

    @Modifying
    @Query("delete from RoomMessage m where m.sentAt < :before")
    int deleteSentBefore(Instant before);

    @Modifying
    @Query("delete from RoomMessage m where m.applicationId in :applicationIds")
    int deleteByApplicationIds(Collection<UUID> applicationIds);
}
