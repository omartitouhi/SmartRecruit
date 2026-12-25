package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.Availability;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.CandidateSkill;

import java.util.List;
import java.util.UUID;

/**
 * A candidate in the talent search (BE-USER-06). No contact details: they are read on the profile itself,
 * whose view is audited.
 *
 * @param match why a free-text search found the candidate (AI-SEARCH-01); null otherwise
 */
public record CandidateSearchResult(UUID id, String firstName, String lastName, String headline, String location,
                                    String photoUrl, List<CandidateSkill> skills, List<String> targetTitles,
                                    Availability availability, Match match) {

    /** @param score 0 to 100, only comparable within one search: not a match with an offer */
    public record Match(double score, String reason) {
    }

    public static CandidateSearchResult from(CandidateProfile profile) {
        return new CandidateSearchResult(profile.getId(), profile.getFirstName(), profile.getLastName(),
                profile.getHeadline(), ProfileVisibility.from(profile).location() ? profile.getLocation() : null,
                CandidateProfileResponse.photoUrl(profile), List.copyOf(profile.getSkills()),
                List.copyOf(profile.getTargetTitles()), profile.getAvailability(), null);
    }

    public CandidateSearchResult withMatch(Match found) {
        return new CandidateSearchResult(id, firstName, lastName, headline, location, photoUrl, skills, targetTitles, availability, found);
    }
}
