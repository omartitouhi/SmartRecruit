package com.smartrecruit.job.service;

import java.util.UUID;

/** Code handed in, to grade once the attempt is committed (BE-CODE-03). */
public record CodeSubmitted(UUID attemptId) {
}
