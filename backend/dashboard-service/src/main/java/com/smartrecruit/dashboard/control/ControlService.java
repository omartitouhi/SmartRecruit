package com.smartrecruit.dashboard.control;

import com.smartrecruit.dashboard.control.Announcement.Audience;
import com.smartrecruit.dashboard.control.ControlDtos.AnnouncementRequest;
import com.smartrecruit.dashboard.control.ControlDtos.FeatureState;
import com.smartrecruit.dashboard.control.ControlDtos.PublicAnnouncement;
import com.smartrecruit.dashboard.dto.AuditEventRequest;
import com.smartrecruit.dashboard.exception.ApiException;
import com.smartrecruit.dashboard.service.AuditLogService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** BE-CTRL-01, 02: features switched on screen, read by the gateway, and announcements shown on every page. */
@Service
@RequiredArgsConstructor
public class ControlService {

    private static final int MAX_ANNOUNCEMENTS = 20;

    private final FeatureSwitchRepository switches;
    private final AnnouncementRepository announcements;
    private final AuditLogService audit;
    private final Clock clock;

    /** Only what an admin decided, for the gateway. */
    public Map<String, Boolean> switched() {
        return switches.findAll().stream().collect(Collectors.toMap(FeatureSwitch::getFeature, FeatureSwitch::isEnabled));
    }

    public List<FeatureState> features() {
        Map<String, FeatureSwitch> known = switches.findAll().stream().collect(Collectors.toMap(FeatureSwitch::getFeature, Function.identity()));
        return Stream.of(Feature.values()).map(feature -> {
            FeatureSwitch s = known.get(feature.key());
            return new FeatureState(feature, s == null ? null : s.isEnabled(), s == null ? null : s.getUpdatedAt());
        }).toList();
    }

    public FeatureState change(UUID adminId, String key, boolean enabled) {
        Feature feature = Feature.of(key).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Fonctionnalité inconnue"));
        FeatureSwitch saved = switches.save(new FeatureSwitch(feature.key(), enabled, clock.instant()));
        audit.record(new AuditEventRequest(adminId, enabled ? "FEATURE_ENABLED" : "FEATURE_DISABLED", "FEATURE_" + feature.name(), null));
        return new FeatureState(feature, enabled, saved.getUpdatedAt());
    }

    /** @param role null for a visitor; an admin reads everything */
    public List<PublicAnnouncement> current(String role) {
        return announcements.current(clock.instant()).stream()
                .filter(a -> a.getAudience() == Audience.ALL || a.getAudience().name().equals(role) || "ADMIN".equals(role))
                .map(a -> new PublicAnnouncement(a.getId(), a.getMessage(), a.getTone())).toList();
    }

    public List<Announcement> announcements() {
        return announcements.findAll(Sort.by("startsAt").descending());
    }

    public Announcement announce(UUID adminId, AnnouncementRequest request) {
        Instant now = clock.instant();
        Instant start = request.startsAt() == null || request.startsAt().isBefore(now) ? now : request.startsAt();
        if (request.endsAt() != null && !request.endsAt().isAfter(start)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "La fin doit venir après le début");
        }
        if (announcements.count() >= MAX_ANNOUNCEMENTS) {
            throw new ApiException(HttpStatus.CONFLICT, "%d annonces au plus : supprimez les anciennes".formatted(MAX_ANNOUNCEMENTS));
        }
        Announcement saved = announcements.save(Announcement.builder().id(UUID.randomUUID()).message(request.message().strip())
                .tone(request.tone()).audience(request.audience()).startsAt(start).endsAt(request.endsAt()).build());
        audit.record(new AuditEventRequest(adminId, "ANNOUNCEMENT_PUBLISHED", "ANNOUNCEMENT", saved.getId()));
        return saved;
    }

    public void remove(UUID adminId, UUID id) {
        if (!announcements.existsById(id)) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Annonce introuvable");
        }
        announcements.deleteById(id);
        audit.record(new AuditEventRequest(adminId, "ANNOUNCEMENT_REMOVED", "ANNOUNCEMENT", id));
    }
}
