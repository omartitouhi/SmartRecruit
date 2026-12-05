package com.smartrecruit.user.model;

/**
 * Job search status of a candidate, shown to recruiters (BE-USER-13, {@code DATA_MODEL.md} §2).
 */
public enum Availability {
    /** Actively looking, can start soon. */
    ACTIVE,
    /** Open to opportunities without actively looking. */
    OPEN,
    /** Not looking for now. */
    NOT_AVAILABLE
}
