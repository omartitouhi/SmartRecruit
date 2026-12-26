package com.smartrecruit.application.mentoring;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface MentoringSessionRepository extends JpaRepository<MentoringSession, UUID> {

    /** Average given by the candidates and number of sessions held, for one mentor. */
    record Reputation(UUID mentorId, Double rating, long sessions) {
    }

    /** Two candidates must not get the same slot. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from MentoringSession s where s.id = :id")
    Optional<MentoringSession> lock(UUID id);

    List<MentoringSession> findByMentorIdInAndCandidateIdIsNullAndStartsAtAfterOrderByStartsAtAsc(Collection<UUID> mentorIds, Instant now);

    List<MentoringSession> findByMentorIdAndStartsAtAfter(UUID mentorId, Instant since);

    /** Unused slots of the past are left out: they are of no interest to the mentor. */
    @Query("""
            select s from MentoringSession s where s.mentorId = :mentorId and (s.candidateId is not null or s.startsAt > :now)
            order by s.startsAt desc limit 200""")
    List<MentoringSession> ofMentor(UUID mentorId, Instant now);

    List<MentoringSession> findByCandidateIdOrderByStartsAtDesc(UUID candidateId);

    List<MentoringSession> findTop200ByCandidateIdIsNotNullAndCancelledAtIsNullAndRemindedFalseAndStartsAtBetween(Instant from, Instant to);

    /** @return 0 when another instance already sent the reminder */
    @Modifying
    @Query("update MentoringSession s set s.reminded = true where s.id = :id and s.reminded = false")
    int markReminded(UUID id);

    @Modifying
    @Query("delete from MentoringSession s where s.candidateId is null and s.startsAt < :before")
    int deleteUnusedBefore(Instant before);

    @Query("""
            select new com.smartrecruit.application.mentoring.MentoringSessionRepository$Reputation(s.mentorId, avg(s.rating), count(s))
            from MentoringSession s
            where s.mentorId in :mentorIds and s.candidateId is not null and s.cancelledAt is null and s.startsAt < :now
            group by s.mentorId""")
    List<Reputation> reputations(Collection<UUID> mentorIds, Instant now);
}
