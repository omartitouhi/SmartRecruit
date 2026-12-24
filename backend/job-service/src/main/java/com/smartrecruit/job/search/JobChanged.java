package com.smartrecruit.job.search;

import java.util.UUID;

/** An offer was created, changed or deleted, whatever the reason (recruiter, moderation, deadline). */
public record JobChanged(UUID jobId) {
}
