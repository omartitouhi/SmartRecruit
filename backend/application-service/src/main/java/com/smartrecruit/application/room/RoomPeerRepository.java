package com.smartrecruit.application.room;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface RoomPeerRepository extends JpaRepository<RoomPeer, UUID> {

    List<RoomPeer> findByApplicationIdAndLastSeenAtAfterOrderByJoinedAtAsc(UUID applicationId, Instant since);

    /** One connection per account: joining again (reload, other window) replaces the previous one. */
    @Modifying
    @Query("delete from RoomPeer p where p.applicationId = :applicationId and p.userId = :userId")
    int deleteByUser(UUID applicationId, UUID userId);

    @Modifying
    @Query("delete from RoomPeer p where p.lastSeenAt < :before")
    int deleteUnseenSince(Instant before);

    @Modifying
    @Query("delete from RoomPeer p where p.applicationId in :applicationIds")
    int deleteByApplicationIds(Collection<UUID> applicationIds);
}
