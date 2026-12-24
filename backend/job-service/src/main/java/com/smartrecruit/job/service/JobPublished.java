package com.smartrecruit.job.service;

import java.util.UUID;

/** Published inside the transaction that puts an offer online for the first time; handled after the commit. */
public record JobPublished(UUID jobId) {
}
