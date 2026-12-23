package com.smartrecruit.user.service;

import com.smartrecruit.user.dto.CandidateSearchResult;
import com.smartrecruit.user.dto.PageResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.SkillLevel;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.CandidateSpecifications;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Talent search (BE-USER-06): only candidates who opted in, last updated first. */
@Service
@RequiredArgsConstructor
public class CandidateSearchService {

    static final int MAX_PAGE_SIZE = 50;
    static final int MAX_SKILLS = 10;
    static final int MAX_RECOMMENDABLE = 5000;

    private final CandidateProfileRepository profileRepository;

    /** Those of {@code ids} that the talent search may show (BE-COMP-07, BE-REC-02), in no particular order. */
    @Transactional(readOnly = true)
    public List<CandidateSearchResult> findable(Collection<UUID> ids, Set<UUID> hidden) {
        return profileRepository.findAllById(ids).stream()
                .filter(profile -> Boolean.TRUE.equals(profile.getSearchable()) && !hidden.contains(profile.getId()))
                .map(CandidateSearchResult::from).toList();
    }

    /** Every candidate the talent search may show, last updated first; at most the {@code MAX_RECOMMENDABLE} ai-service accepts. */
    @Transactional(readOnly = true)
    public List<UUID> findableIds(Set<UUID> hidden) {
        return profileRepository.findSearchableIds(PageRequest.of(0, MAX_RECOMMENDABLE)).stream()
                .filter(id -> !hidden.contains(id)).toList();
    }

    /** Filters add up: the candidate has every skill, each at {@code minLevel} or above when given. */
    @Transactional(readOnly = true)
    public PageResponse<CandidateSearchResult> search(List<String> skills, SkillLevel minLevel, String location,
                                                      Set<UUID> hidden, int page, int size) {
        List<String> names = skills.stream().filter(skill -> !skill.isBlank()).toList();
        if (names.size() > MAX_SKILLS) {
            throw new ApiException(HttpStatus.BAD_REQUEST, MAX_SKILLS + " compétences maximum par recherche");
        }
        Specification<CandidateProfile> filter = CandidateSpecifications.isSearchable();
        if (!hidden.isEmpty()) {
            // ponytail: ids in the query, a shared table if a company ever hides tens of thousands of candidates
            filter = filter.and((root, query, cb) -> cb.not(root.get("id").in(hidden)));
        }
        for (String name : names) {
            filter = filter.and(CandidateSpecifications.hasSkill(name, minLevel));
        }
        if (names.isEmpty() && minLevel != null) {
            filter = filter.and(CandidateSpecifications.hasSkill(null, minLevel));
        }
        if (!location.isBlank()) {
            filter = filter.and(CandidateSpecifications.locatedIn(location));
        }
        PageRequest pageable = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), MAX_PAGE_SIZE),
                Sort.by(Sort.Order.desc("updatedAt"), Sort.Order.asc("id")));
        return PageResponse.of(profileRepository.findAll(filter, pageable).map(CandidateSearchResult::from));
    }
}
