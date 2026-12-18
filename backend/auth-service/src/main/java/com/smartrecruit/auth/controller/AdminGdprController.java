package com.smartrecruit.auth.controller;

import com.smartrecruit.auth.dto.GdprRetentionResponse;
import com.smartrecruit.auth.gdpr.GdprRetentionProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** GDPR settings shown to administrators, read-only: they come from the environment (BE-SEC-06). */
@RestController
@RequestMapping("/api/v1/auth/admin/gdpr")
@PreAuthorize("hasRole('ADMIN')")
@RequiredArgsConstructor
public class AdminGdprController {

    private final GdprRetentionProperties properties;

    @GetMapping("/retention")
    public GdprRetentionResponse retention() {
        return GdprRetentionResponse.from(properties);
    }
}
