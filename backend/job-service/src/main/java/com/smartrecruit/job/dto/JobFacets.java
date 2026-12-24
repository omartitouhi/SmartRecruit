package com.smartrecruit.job.dto;

import java.util.List;

/**
 * BE-OPS-15: how many offers of a search have each city, contract and level, most frequent first. The filter on a field is
 * left out of its own counts, so that they tell what choosing another value would give.
 */
public record JobFacets(List<Facet> locations, List<Facet> contractTypes, List<Facet> experienceLevels) {

    public record Facet(String value, long count) {
    }
}
