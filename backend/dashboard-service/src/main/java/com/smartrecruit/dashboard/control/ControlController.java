package com.smartrecruit.dashboard.control;

import com.smartrecruit.dashboard.control.ControlDtos.AnnouncementRequest;
import com.smartrecruit.dashboard.control.ControlDtos.FeatureState;
import com.smartrecruit.dashboard.control.ControlDtos.PublicAnnouncement;
import com.smartrecruit.dashboard.control.ControlDtos.SwitchRequest;
import com.smartrecruit.dashboard.security.AuthenticatedUser;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** BE-CTRL-01, 02: control centre of the admins, announcements for everybody, switches for the gateway. */
@RestController
@RequiredArgsConstructor
public class ControlController {

    private static final String ADMIN = "/api/v1/dashboard/admin/control";

    private final ControlService control;

    @GetMapping(ADMIN + "/features")
    @PreAuthorize("hasRole('ADMIN')")
    public List<FeatureState> features() {
        return control.features();
    }

    @PutMapping(ADMIN + "/features/{key}")
    @PreAuthorize("hasRole('ADMIN')")
    public FeatureState change(@AuthenticationPrincipal AuthenticatedUser admin, @PathVariable String key, @Valid @RequestBody SwitchRequest request) {
        return control.change(admin.id(), key, request.enabled());
    }

    @GetMapping(ADMIN + "/announcements")
    @PreAuthorize("hasRole('ADMIN')")
    public List<Announcement> announcements() {
        return control.announcements();
    }

    @PostMapping(ADMIN + "/announcements")
    @PreAuthorize("hasRole('ADMIN')")
    @ResponseStatus(HttpStatus.CREATED)
    public Announcement announce(@AuthenticationPrincipal AuthenticatedUser admin, @Valid @RequestBody AnnouncementRequest request) {
        return control.announce(admin.id(), request);
    }

    @DeleteMapping(ADMIN + "/announcements/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@AuthenticationPrincipal AuthenticatedUser admin, @PathVariable UUID id) {
        control.remove(admin.id(), id);
    }

    /** Public: a visitor reads the announcements made to everybody. */
    @GetMapping("/api/v1/dashboard/announcements")
    public List<PublicAnnouncement> current(@AuthenticationPrincipal AuthenticatedUser user) {
        return control.current(user == null ? null : user.role());
    }

    /** Backend-to-backend, read by the gateway every few seconds. */
    @GetMapping("/internal/v1/features")
    @PreAuthorize("hasRole('SERVICE')")
    public Map<String, Boolean> switched() {
        return control.switched();
    }
}
