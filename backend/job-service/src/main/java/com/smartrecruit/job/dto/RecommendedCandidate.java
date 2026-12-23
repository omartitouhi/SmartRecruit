package com.smartrecruit.job.dto;

import java.util.List;
import java.util.Map;

/**
 * A candidate of the talent search ranked for an offer (BE-REC-02). {@code candidate}: what the search of user-service
 * shows, forwarded as is; {@code invited}: already asked to apply to this offer.
 */
public record RecommendedCandidate(Map<String, Object> candidate, double score, List<String> matchedSkills,
                                   String explanation, boolean invited) {
}
