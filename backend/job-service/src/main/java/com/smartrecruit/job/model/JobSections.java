package com.smartrecruit.job.model;

import java.util.ArrayList;
import java.util.List;

/**
 * The three parts of an offer's text (BE-JOB-17): the missions, the profile sought ("profil
 * recherché") and what the company offers ("ce que nous offrons"). Only the missions are mandatory;
 * a blank profile or offer is kept as {@code null}.
 *
 * @param missions never blank once validated
 * @param profile  null when not given
 * @param offer    null when not given
 */
public record JobSections(String missions, String profile, String offer) {

    public static final String MISSIONS_TITLE = "Missions";
    public static final String PROFILE_TITLE = "Profil recherché";
    public static final String OFFER_TITLE = "Ce que nous offrons";

    public JobSections {
        profile = blankToNull(profile);
        offer = blankToNull(offer);
    }

    /**
     * Sections of a stored offer. Offers written before BE-JOB-17 only have a description: it is
     * read as the missions, so nothing is lost and nothing has to be migrated.
     */
    public static JobSections of(Job job) {
        if (job.getMissions() == null && job.getProfile() == null && job.getOffer() == null) {
            return new JobSections(job.getDescription(), null, null);
        }
        return new JobSections(job.getMissions(), job.getProfile(), job.getOffer());
    }

    /**
     * The single text kept in {@code description} for older clients, the keyword search and the AI:
     * the missions alone when they are the only section, otherwise every section under its title.
     */
    public String description() {
        if (profile == null && offer == null) {
            return missions;
        }
        List<String> parts = new ArrayList<>();
        parts.add(MISSIONS_TITLE + "\n" + missions);
        if (profile != null) {
            parts.add(PROFILE_TITLE + "\n" + profile);
        }
        if (offer != null) {
            parts.add(OFFER_TITLE + "\n" + offer);
        }
        return String.join("\n\n", parts);
    }

    /** Writes the sections and their concatenation on the offer. */
    public void applyTo(Job job) {
        job.setMissions(missions);
        job.setProfile(profile);
        job.setOffer(offer);
        job.setDescription(description());
    }

    private static String blankToNull(String text) {
        return text == null || text.isBlank() ? null : text;
    }
}
