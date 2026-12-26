package com.smartrecruit.application.model;

/** Where the candidate found the offer (BE-DASH-06); null on the applications made before it was recorded. */
public enum ApplicationSource {
    /** Search, recommendations or saved offers of SmartRecruit. */
    PLATFORM,
    CAREER_SITE,
    /** List of offers embedded in the company's own site. */
    WIDGET,
    /** Job board reading the XML feed. */
    JOB_FEED,
    JOB_ALERT,
    INVITATION,
    /** Address copied with the share button. */
    SHARED_LINK,
    /** Set by the service alone, from the referred email address (BE-APP-10). */
    REFERRAL
}
