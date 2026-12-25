package com.smartrecruit.user.service;

import com.smartrecruit.user.dto.CandidateGroup;
import com.smartrecruit.user.dto.CandidateGroup.Period;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** BE-FAIR-02: groups of many candidates in three queries; a deleted account is simply absent. */
@Service
@RequiredArgsConstructor
public class CandidateGroupService {

    private final CandidateProfileRepository profiles;
    private final Clock clock;

    @Transactional(readOnly = true)
    public Map<UUID, CandidateGroup> of(Set<UUID> ids) {
        if (ids.isEmpty()) {
            return Map.of();
        }
        Map<UUID, List<String>> degrees = new HashMap<>();
        profiles.degreesOf(ids).forEach(row -> degrees.computeIfAbsent((UUID) row[0], id -> new ArrayList<>()).add((String) row[1]));
        Map<UUID, List<Period>> jobs = new HashMap<>();
        profiles.jobPeriodsOf(ids).forEach(row -> jobs.computeIfAbsent((UUID) row[0], id -> new ArrayList<>())
                .add(new Period((YearMonth) row[1], (YearMonth) row[2])));
        LocalDate today = LocalDate.now(clock);
        Map<UUID, CandidateGroup> groups = new HashMap<>();
        profiles.locationsOf(ids).forEach(row -> groups.put((UUID) row[0], CandidateGroup.of(
                degrees.getOrDefault((UUID) row[0], List.of()), (String) row[1], jobs.getOrDefault((UUID) row[0], List.of()), today)));
        return groups;
    }
}
