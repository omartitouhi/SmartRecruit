package com.smartrecruit.user.repository;

import com.smartrecruit.user.model.Company;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CompanyRepository extends JpaRepository<Company, UUID> {

    /** The company a recruiter belongs to (at most one in the MVP). */
    @Query("select c from Company c join c.members m where m = :accountId")
    Optional<Company> findByMember(@Param("accountId") UUID accountId);

    Optional<Company> findBySlug(String slug);

    boolean existsBySlug(String slug);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from Company c where c.id = :id")
    Optional<Company> findLockedById(@Param("id") UUID id);

    /** Companies offering a benefit (BE-COMP-14); {@code benefit} must be in lower case. */
    @Query("select distinct c.id from Company c join c.benefits b where lower(b) = :benefit")
    List<UUID> findIdsOffering(@Param("benefit") String benefit);
}
