package com.smartrecruit.user.service;

import com.smartrecruit.user.dto.CandidateSearchResult;
import com.smartrecruit.user.dto.TalentPoolDtos.MembershipExport;
import com.smartrecruit.user.dto.TalentPoolDtos.TalentListResponse;
import com.smartrecruit.user.dto.TalentPoolDtos.TalentResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.model.TalentEntry;
import com.smartrecruit.user.model.TalentList;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.repository.TalentEntryRepository;
import com.smartrecruit.user.repository.TalentListRepository;
import com.smartrecruit.user.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Talent pool (BE-COMP-07): lists shared by the members of a company. Only candidates the company may find in
 * the talent search are added or shown (BE-USER-06, BE-APP-09).
 */
@Service
@RequiredArgsConstructor
public class TalentPoolService {

    static final int MAX_LISTS = 50;
    static final int MAX_CANDIDATES = 500;

    private final TalentListRepository lists;
    private final TalentEntryRepository entries;
    private final CompanyRepository companies;
    private final CandidateSearchService search;
    private final AnonymousHiringGuard anonymousHiring;
    private final Clock clock;

    @Transactional(readOnly = true)
    public List<TalentListResponse> lists(AuthenticatedUser user) {
        List<TalentList> mine = lists.findByCompanyIdOrderByName(companyOf(user));
        List<TalentEntry> all = entries.findByListIdInOrderByAddedAtDesc(mine.stream().map(TalentList::getId).toList());
        Set<UUID> visible = visible(user, all).keySet();
        Map<UUID, List<TalentEntry>> byList = all.stream().filter(entry -> visible.contains(entry.getCandidateId()))
                .collect(Collectors.groupingBy(TalentEntry::getListId));
        return mine.stream().map(list -> response(list, byList.getOrDefault(list.getId(), List.of()))).toList();
    }

    @Transactional
    public TalentListResponse create(AuthenticatedUser user, String name) {
        UUID companyId = companyOf(user);
        if (lists.countByCompanyId(companyId) >= MAX_LISTS) {
            throw new ApiException(HttpStatus.CONFLICT, MAX_LISTS + " listes au plus : supprimez-en une");
        }
        return response(lists.save(TalentList.builder().id(UUID.randomUUID()).companyId(companyId)
                .name(name.strip()).createdAt(clock.instant()).build()), List.of());
    }

    @Transactional
    public void rename(AuthenticatedUser user, UUID listId, String name) {
        require(user, listId).setName(name.strip());
    }

    @Transactional
    public void delete(AuthenticatedUser user, UUID listId) {
        TalentList list = require(user, listId);
        entries.deleteByListId(listId);
        lists.delete(list);
    }

    @Transactional(readOnly = true)
    public List<TalentResponse> candidates(AuthenticatedUser user, UUID listId) {
        require(user, listId);
        List<TalentEntry> all = entries.findByListIdInOrderByAddedAtDesc(List.of(listId));
        Map<UUID, CandidateSearchResult> visible = visible(user, all);
        return all.stream().filter(entry -> visible.containsKey(entry.getCandidateId()))
                .map(entry -> new TalentResponse(visible.get(entry.getCandidateId()), entry.getTags(), entry.getAddedAt()))
                .toList();
    }

    /** Adds the candidate, or replaces their tags; 404 for a candidate the company cannot find. */
    @Transactional
    public void put(AuthenticatedUser user, UUID listId, UUID candidateId, List<String> tags) {
        require(user, listId);
        if (search.findable(List.of(candidateId), anonymousHiring.hiddenFrom(user)).isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Ce candidat n'est pas dans la CVthèque");
        }
        TalentEntry entry = entries.findByListIdAndCandidateId(listId, candidateId).orElseGet(() -> {
            if (entries.countByListId(listId) >= MAX_CANDIDATES) {
                throw new ApiException(HttpStatus.CONFLICT, MAX_CANDIDATES + " candidats au plus par liste");
            }
            return TalentEntry.builder().id(UUID.randomUUID()).listId(listId).candidateId(candidateId)
                    .addedAt(clock.instant()).build();
        });
        // One tag per name, whatever its case.
        entry.setTags(List.copyOf(tags.stream().map(String::strip)
                .collect(Collectors.toMap(String::toLowerCase, Function.identity(), (first, second) -> first,
                        LinkedHashMap::new)).values()));
        entries.save(entry);
    }

    @Transactional
    public void remove(AuthenticatedUser user, UUID listId, UUID candidateId) {
        require(user, listId);
        entries.findByListIdAndCandidateId(listId, candidateId).ifPresent(entries::delete);
    }

    /** The candidate opted out or deleted their account. */
    @Transactional
    public void forget(UUID candidateId) {
        entries.deleteByCandidateId(candidateId);
    }

    @Transactional(readOnly = true)
    public List<MembershipExport> export(UUID candidateId) {
        List<TalentEntry> mine = entries.findByCandidateIdOrderByAddedAtDesc(candidateId);
        Map<UUID, UUID> companyByList = lists.findAllById(mine.stream().map(TalentEntry::getListId).toList()).stream()
                .collect(Collectors.toMap(TalentList::getId, TalentList::getCompanyId));
        Map<UUID, String> names = companies.findAllById(Set.copyOf(companyByList.values())).stream()
                .collect(Collectors.toMap(Company::getId, Company::getName));
        return mine.stream().map(entry -> new MembershipExport(names.get(companyByList.get(entry.getListId())), entry.getAddedAt()))
                .toList();
    }

    private Map<UUID, CandidateSearchResult> visible(AuthenticatedUser user, List<TalentEntry> all) {
        if (all.isEmpty()) {
            return Map.of();
        }
        Set<UUID> ids = all.stream().map(TalentEntry::getCandidateId).collect(Collectors.toSet());
        return search.findable(ids, anonymousHiring.hiddenFrom(user)).stream()
                .collect(Collectors.toMap(CandidateSearchResult::id, Function.identity()));
    }

    private static TalentListResponse response(TalentList list, List<TalentEntry> content) {
        return new TalentListResponse(list.getId(), list.getName(), content.size(), content.stream()
                .flatMap(entry -> entry.getTags().stream()).distinct().sorted(String.CASE_INSENSITIVE_ORDER).toList());
    }

    private UUID companyOf(AuthenticatedUser user) {
        return companies.findByMember(user.id()).map(Company::getId)
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Rattachez-vous d'abord à une entreprise"));
    }

    /** 404 for the list of another company, so that its existence is not revealed. */
    private TalentList require(AuthenticatedUser user, UUID listId) {
        return lists.findByIdAndCompanyId(listId, companyOf(user))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Liste introuvable"));
    }
}
