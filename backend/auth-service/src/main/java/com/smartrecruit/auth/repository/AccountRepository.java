package com.smartrecruit.auth.repository;

import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.model.AccountStatus;
import com.smartrecruit.auth.model.Role;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AccountRepository extends JpaRepository<Account, UUID> {

    long countByRole(Role role);

    long countByStatus(AccountStatus status);

    boolean existsByEmail(String email);

    Optional<Account> findByEmail(String email);

    /** Admin listing; a {@code null} filter matches everything. */
    @Query("select a from Account a where (:role is null or a.role = :role) "
            + "and (:status is null or a.status = :status)")
    Page<Account> search(@Param("role") Role role, @Param("status") AccountStatus status, Pageable pageable);

    /** BE-SEC-06: accounts created before activity tracking start their inactivity cycle now. */
    @Modifying
    @Query("update Account a set a.lastActivityAt = :now where a.lastActivityAt is null")
    int initializeMissingActivity(@Param("now") Instant now);

    /** BE-SEC-06: active candidates inactive since {@code before} and not warned yet. */
    @Query("select a.id from Account a where a.role = :role and a.status = :status "
            + "and a.lastActivityAt <= :before and a.inactivityWarnedAt is null")
    List<UUID> findIdsToWarn(@Param("role") Role role, @Param("status") AccountStatus status,
                             @Param("before") Instant before);

    /**
     * BE-SEC-06: records the warning only if it was not recorded meanwhile (another replica, a sign-in), so the
     * email goes out once. @return 1 if this caller claimed the warning
     */
    @Modifying
    @Query("update Account a set a.inactivityWarnedAt = :now where a.id = :id and a.role = :role "
            + "and a.status = :status and a.lastActivityAt <= :before and a.inactivityWarnedAt is null")
    int claimWarning(@Param("id") UUID id, @Param("role") Role role, @Param("status") AccountStatus status,
                     @Param("before") Instant before, @Param("now") Instant now);

    /** BE-SEC-06: active candidates inactive since {@code inactiveBefore} and warned before {@code warnedBefore}. */
    @Query("select a.id from Account a where a.role = :role and a.status = :status "
            + "and a.lastActivityAt <= :inactiveBefore and a.inactivityWarnedAt <= :warnedBefore")
    List<UUID> findIdsToPurge(@Param("role") Role role, @Param("status") AccountStatus status,
                              @Param("inactiveBefore") Instant inactiveBefore,
                              @Param("warnedBefore") Instant warnedBefore);

    /**
     * BE-SEC-06: records a sign-in or a refresh and restarts the inactivity cycle. A targeted update rather than a
     * dirty entity, so a sign-in racing with the right to be forgotten never writes the old email or status back.
     */
    @Modifying
    @Query("update Account a set a.lastActivityAt = :now, a.inactivityWarnedAt = null "
            + "where a.id = :id and a.status = :status")
    int recordActivity(@Param("id") UUID id, @Param("status") AccountStatus status, @Param("now") Instant now);
}
