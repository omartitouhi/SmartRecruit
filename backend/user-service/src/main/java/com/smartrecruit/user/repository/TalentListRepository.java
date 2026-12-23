package com.smartrecruit.user.repository;

import com.smartrecruit.user.model.TalentList;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TalentListRepository extends JpaRepository<TalentList, UUID> {

    List<TalentList> findByCompanyIdOrderByName(UUID companyId);

    Optional<TalentList> findByIdAndCompanyId(UUID id, UUID companyId);

    long countByCompanyId(UUID companyId);
}
