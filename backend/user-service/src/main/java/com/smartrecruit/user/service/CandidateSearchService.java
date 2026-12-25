package com.smartrecruit.user.service;

import com.smartrecruit.user.ai.TalentRankingClient;
import com.smartrecruit.user.dto.CandidateSearchResult;
import com.smartrecruit.user.dto.PageResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.SkillLevel;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.CandidateSpecifications;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestClientException;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/** Talent search (BE-USER-06): only candidates who opted in, last updated first. */
@Slf4j
@Service
@RequiredArgsConstructor
public class CandidateSearchService {

    static final int MAX_PAGE_SIZE = 50;
    static final int MAX_SKILLS = 10;
    static final int MAX_RECOMMENDABLE = 5000;

    static final int MIN_QUERY = 2;
    static final int MAX_QUERY = 300;

    private final CandidateProfileRepository profileRepository;
    private final TalentRankingClient ranking;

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
        return PageResponse.of(profileRepository.findAll(filter(skills, minLevel, location, hidden),
                pageable(page, size, MAX_PAGE_SIZE)).map(CandidateSearchResult::from));
    }

    /**
     * Same candidates and filters, ranked by how close their CV is to a free description (AI-SEARCH-01): « someone who ran the
     * payroll of a small company ». At most 100; no transaction, so that no connection waits for ai-service.
     */
    public PageResponse<CandidateSearchResult> searchByMeaning(String query, List<String> skills, SkillLevel minLevel, String location,
                                                               Set<UUID> hidden, int page, int size) {
        String text = query.strip();
        if (text.length() < MIN_QUERY || text.length() > MAX_QUERY) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "La description recherchée doit contenir de " + MIN_QUERY + " à " + MAX_QUERY + " caractères");
        }
        Map<UUID, CandidateSearchResult> found = profileRepository
                .findAll(filter(skills, minLevel, location, hidden), pageable(0, MAX_RECOMMENDABLE, MAX_RECOMMENDABLE)).stream()
                .collect(Collectors.toMap(CandidateProfile::getId, CandidateSearchResult::from));
        List<CandidateSearchResult> ranked;
        try {
            ranked = ranking.rank(text, found.keySet()).stream().filter(match -> found.containsKey(match.candidateId()))
                    .map(match -> found.get(match.candidateId()).withMatch(new CandidateSearchResult.Match(match.score(), match.reason())))
                    .toList();
        } catch (RestClientException e) {
            log.warn("Recherche par description indisponible : {}", e.getMessage());
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                    "La recherche par description est momentanément indisponible, utilisez les filtres");
        }
        Pageable asked = pageable(page, size, MAX_PAGE_SIZE);
        int start = (int) Math.min(asked.getOffset(), ranked.size());
        return PageResponse.of(new PageImpl<>(ranked.subList(start, Math.min(start + asked.getPageSize(), ranked.size())), asked, ranked.size()));
    }

    private static Pageable pageable(int page, int size, int maxSize) {
        return PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), maxSize), Sort.by(Sort.Order.desc("updatedAt"), Sort.Order.asc("id")));
    }

    private static Specification<CandidateProfile> filter(List<String> skills, SkillLevel minLevel, String location, Set<UUID> hidden) {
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
        return filter;
    }
}
